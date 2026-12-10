import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import {
  withTransaction,
  releaseEscrowOnReturn,
  refundEscrowToBorrower,
  adminAdjustCredits,
} from '../services/ledger.js';
import { notifyUser } from '../services/notifications.js';

const router = express.Router();

const DISPUTE_CATEGORIES = [
  'Resource not returned',
  'Resource returned in a different condition',
  'Missing components',
  'Incorrect listing information',
  'Handover disagreement',
  'Session-related problem',
  'Inappropriate behaviour',
  'Other',
];

function logAdminAction(adminId, action, targetType, targetId, reason, details = '') {
  db.prepare(
    `INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, reason, details)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(adminId, action, targetType, targetId, reason, details);
}

// FEATURE 10: Dispute & Resolution Centre
router.get('/api/disputes', requireAuth, (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const rows = isAdmin
    ? db
        .prepare(
          `SELECT d.*,
                  rep.name AS reporter_name, ag.name AS against_name, mod_u.name AS moderator_name
           FROM disputes d
           JOIN users rep ON rep.id = d.reporter_id
           JOIN users ag ON ag.id = d.against_user_id
           LEFT JOIN users mod_u ON mod_u.id = d.moderator_id
           ORDER BY d.id DESC`
        )
        .all()
    : db
        .prepare(
          `SELECT d.*,
                  rep.name AS reporter_name, ag.name AS against_name, mod_u.name AS moderator_name
           FROM disputes d
           JOIN users rep ON rep.id = d.reporter_id
           JOIN users ag ON ag.id = d.against_user_id
           LEFT JOIN users mod_u ON mod_u.id = d.moderator_id
           WHERE d.reporter_id = ? OR d.against_user_id = ?
           ORDER BY d.id DESC`
        )
        .all(req.user.id, req.user.id);

  const enriched = rows.map((d) => {
    const evidence = db
      .prepare(
        `SELECT e.*, u.name AS submitter_name
         FROM dispute_evidence e
         JOIN users u ON u.id = e.submitted_by
         WHERE e.dispute_id = ?
         ORDER BY e.id ASC`
      )
      .all(d.id);
    const conditions =
      d.reference_type === 'exchange'
        ? db
            .prepare(
              `SELECT c.*, u.name AS submitter_name
               FROM condition_records c JOIN users u ON u.id = c.submitted_by
               WHERE c.request_id = ? ORDER BY c.id ASC`
            )
            .all(d.reference_id)
        : [];
    return { ...d, evidence, conditions };
  });

  res.json({ disputes: enriched, categories: DISPUTE_CATEGORIES });
});

router.post('/api/disputes', requireAuth, (req, res) => {
  const { reference_type, reference_id, category, description, evidence_note = '', evidence_url = '' } = req.body || {};
  if (!['exchange', 'sos'].includes(reference_type)) {
    return res.status(400).json({ error: 'reference_type must be exchange or sos.' });
  }
  if (!DISPUTE_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: 'Please select a valid dispute category.' });
  }
  if (!description?.trim()) {
    return res.status(400).json({ error: 'Please describe the issue clearly.' });
  }

  try {
    const created = withTransaction(() => {
      let againstUserId = null;
      const refId = Number(reference_id);

      if (reference_type === 'exchange') {
        const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(refId);
        if (!reqRow) throw Object.assign(new Error('Exchange not found.'), { statusCode: 404 });
        if (reqRow.owner_id !== req.user.id && reqRow.requester_id !== req.user.id) {
          throw Object.assign(new Error('Only exchange participants can open a dispute.'), { statusCode: 403 });
        }
        againstUserId = reqRow.owner_id === req.user.id ? reqRow.requester_id : reqRow.owner_id;
        // Keep held escrow frozen while disputed
        db.prepare("UPDATE requests SET gear_state = 'DISPUTED', updated_at = datetime('now') WHERE id = ?").run(refId);
      } else {
        const ticket = db.prepare('SELECT * FROM sos_tickets WHERE id = ?').get(refId);
        if (!ticket) throw Object.assign(new Error('SOS ticket not found.'), { statusCode: 404 });
        if (ticket.requester_id !== req.user.id && ticket.tutor_id !== req.user.id) {
          throw Object.assign(new Error('Only session participants can open a dispute.'), { statusCode: 403 });
        }
        againstUserId = ticket.requester_id === req.user.id ? ticket.tutor_id || ticket.requester_id : ticket.requester_id;
      }

      const info = db
        .prepare(
          `INSERT INTO disputes (reference_type, reference_id, reporter_id, against_user_id, category, description, status)
           VALUES (?, ?, ?, ?, ?, ?, 'OPEN')`
        )
        .run(reference_type, refId, req.user.id, againstUserId, category, description.trim());

      if (evidence_note.trim() || evidence_url.trim()) {
        db.prepare(
          'INSERT INTO dispute_evidence (dispute_id, submitted_by, note, evidence_url) VALUES (?, ?, ?, ?)'
        ).run(info.lastInsertRowid, req.user.id, evidence_note.trim() || 'Initial evidence note', evidence_url.trim());
      }

      notifyUser({
        userId: againstUserId,
        category: 'exchange',
        title: `Dispute opened (${category})`,
        body: `A dispute was submitted on ${reference_type} #${refId}. You can add context or evidence for review.`,
        link: '/disputes',
      });

      return db.prepare('SELECT * FROM disputes WHERE id = ?').get(info.lastInsertRowid);
    });

    res.status(201).json({ dispute: created });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

router.post('/api/disputes/:id/evidence', requireAuth, (req, res) => {
  const dispute = db.prepare('SELECT * FROM disputes WHERE id = ?').get(Number(req.params.id));
  if (!dispute) return res.status(404).json({ error: 'Dispute not found.' });
  if (
    dispute.reporter_id !== req.user.id &&
    dispute.against_user_id !== req.user.id &&
    req.user.role !== 'admin'
  ) {
    return res.status(403).json({ error: 'Not authorized to add evidence.' });
  }

  const note = String(req.body?.note || '').trim();
  const evidenceUrl = String(req.body?.evidence_url || '').trim();
  if (!note) return res.status(400).json({ error: 'Evidence note is required.' });

  const info = db
    .prepare('INSERT INTO dispute_evidence (dispute_id, submitted_by, note, evidence_url) VALUES (?, ?, ?, ?)')
    .run(dispute.id, req.user.id, note, evidenceUrl);
  db.prepare("UPDATE disputes SET updated_at = datetime('now') WHERE id = ?").run(dispute.id);

  res.status(201).json({
    evidence: db
      .prepare('SELECT e.*, u.name AS submitter_name FROM dispute_evidence e JOIN users u ON u.id = e.submitted_by WHERE e.id = ?')
      .get(info.lastInsertRowid),
  });
});

// FEATURE 12: Admin & Moderation Dashboard (Strictly RBAC protected by requireAdmin)
router.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const users = db
    .prepare(
      'SELECT id, name, email, initials, major, grad_year, campus_zone, role, status, created_at FROM users ORDER BY id ASC'
    )
    .all();

  const listings = db
    .prepare(
      `SELECT l.id, l.type, l.title, l.category, l.status, l.pickup_zone, l.credit_cost, l.min_reliability, l.created_at,
              u.name AS owner_name, u.email AS owner_email
       FROM listings l JOIN users u ON u.id = l.owner_id
       ORDER BY l.id DESC`
    )
    .all();

  const overdueExchanges = db
    .prepare(
      `SELECT r.*, l.title AS listing_title, req_u.name AS requester_name, own_u.name AS owner_name
       FROM requests r
       JOIN listings l ON l.id = r.listing_id
       JOIN users req_u ON req_u.id = r.requester_id
       JOIN users own_u ON own_u.id = r.owner_id
       WHERE r.gear_state = 'OVERDUE'`
    )
    .all();

  const disputes = db
    .prepare(
      `SELECT d.*, rep.name AS reporter_name, ag.name AS against_name
       FROM disputes d
       JOIN users rep ON rep.id = d.reporter_id
       JOIN users ag ON ag.id = d.against_user_id
       ORDER BY d.id DESC`
    )
    .all();

  const recentLedger = db
    .prepare(
      `SELECT lt.*, u.name AS user_name, u.email AS user_email
       FROM ledger_transactions lt
       JOIN users u ON u.id = lt.user_id
       ORDER BY lt.id DESC LIMIT 40`
    )
    .all();

  const sosTickets = db
    .prepare(
      `SELECT t.*, req_u.name AS requester_name, tut_u.name AS tutor_name
       FROM sos_tickets t
       JOIN users req_u ON req_u.id = t.requester_id
       LEFT JOIN users tut_u ON tut_u.id = t.tutor_id
       ORDER BY t.id DESC LIMIT 25`
    )
    .all();

  const auditLogs = db
    .prepare(
      `SELECT a.*, u.name AS admin_name
       FROM admin_audit_logs a
       JOIN users u ON u.id = a.admin_id
       ORDER BY a.id DESC LIMIT 40`
    )
    .all();

  res.json({ users, listings, overdueExchanges, disputes, recentLedger, sosTickets, auditLogs });
});

router.patch('/api/admin/users/:id/status', requireAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  const { status, reason = 'Moderation review' } = req.body || {};
  if (!['active', 'suspended'].includes(status)) {
    return res.status(400).json({ error: 'status must be active or suspended.' });
  }
  if (targetId === req.user.id) {
    return res.status(400).json({ error: 'Cannot suspend your own administrator account.' });
  }
  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, targetId);
  logAdminAction(req.user.id, `USER_${status.toUpperCase()}`, 'user', targetId, reason);
  res.json({ ok: true });
});

router.patch('/api/admin/listings/:id/status', requireAdmin, (req, res) => {
  const listingId = Number(req.params.id);
  const { status, reason = 'Catalog moderation' } = req.body || {};
  if (!['available', 'paused'].includes(status)) {
    return res.status(400).json({ error: 'status must be available or paused.' });
  }
  db.prepare('UPDATE listings SET status = ? WHERE id = ?').run(status, listingId);
  logAdminAction(req.user.id, `LISTING_${status.toUpperCase()}`, 'listing', listingId, reason);
  res.json({ ok: true });
});

router.delete('/api/admin/listings/:id', requireAdmin, (req, res) => {
  const listingId = Number(req.params.id);
  const reason = String(req.body?.reason || 'Removed by SIT moderator').trim();
  const row = db.prepare('SELECT title FROM listings WHERE id = ?').get(listingId);
  if (!row) return res.status(404).json({ error: 'Listing not found.' });
  db.prepare('DELETE FROM listings WHERE id = ?').run(listingId);
  logAdminAction(req.user.id, 'LISTING_DELETED', 'listing', listingId, reason, row.title);
  res.json({ ok: true });
});

router.patch('/api/admin/disputes/:id', requireAdmin, (req, res) => {
  const disputeId = Number(req.params.id);
  const { status, resolution_notes = '', escrow_decision = 'none' } = req.body || {};
  const valid = ['UNDER_REVIEW', 'AWAITING_INFORMATION', 'RESOLVED', 'REJECTED', 'CLOSED'];
  if (!valid.includes(status)) {
    return res.status(400).json({ error: 'Invalid dispute status.' });
  }
  if (!['none', 'refund_borrower', 'release_to_owner'].includes(escrow_decision)) {
    return res.status(400).json({ error: 'Invalid escrow_decision.' });
  }

  try {
    const updated = withTransaction(() => {
      const dispute = db.prepare('SELECT * FROM disputes WHERE id = ?').get(disputeId);
      if (!dispute) throw Object.assign(new Error('Dispute not found.'), { statusCode: 404 });

      db.prepare(
        `UPDATE disputes
         SET status = ?, moderator_id = ?, resolution_notes = ?, escrow_decision = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(status, req.user.id, resolution_notes.trim(), escrow_decision, disputeId);

      if (dispute.reference_type === 'exchange') {
        const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(dispute.reference_id);
        const listing = reqRow ? db.prepare('SELECT * FROM listings WHERE id = ?').get(reqRow.listing_id) : null;

        if (reqRow && escrow_decision === 'refund_borrower' && reqRow.escrow_amount > 0) {
          refundEscrowToBorrower({
            borrowerId: reqRow.requester_id,
            amount: reqRow.escrow_amount,
            relatedId: reqRow.id,
            description: `Dispute #${dispute.id} resolution refund`,
            idempotencyKey: `dispute_refund_${dispute.id}`,
          });
          db.prepare("UPDATE requests SET status = 'cancelled', gear_state = 'CANCELLED', updated_at = datetime('now') WHERE id = ?").run(reqRow.id);
          if (listing) db.prepare("UPDATE listings SET status = 'available' WHERE id = ?").run(listing.id);
        } else if (reqRow && escrow_decision === 'release_to_owner' && reqRow.escrow_amount > 0) {
          releaseEscrowOnReturn({
            borrowerId: reqRow.requester_id,
            ownerId: reqRow.owner_id,
            amount: reqRow.escrow_amount,
            lendBonus: 0,
            relatedId: reqRow.id,
            listingTitle: listing?.title || 'Resource',
            idempotencyKey: `dispute_release_${dispute.id}`,
          });
          db.prepare("UPDATE requests SET status = 'completed', gear_state = 'RETURNED', returned_at = COALESCE(returned_at, datetime('now')), updated_at = datetime('now') WHERE id = ?").run(reqRow.id);
          if (listing) db.prepare("UPDATE listings SET status = 'available' WHERE id = ?").run(listing.id);
        }
      }

      logAdminAction(
        req.user.id,
        `DISPUTE_${status}`,
        'dispute',
        disputeId,
        resolution_notes.trim() || `Status changed to ${status}`,
        `escrow=${escrow_decision}`
      );

      for (const uid of [dispute.reporter_id, dispute.against_user_id]) {
        notifyUser({
          userId: uid,
          category: 'exchange',
          title: `Dispute #${dispute.id} updated: ${status}`,
          body: resolution_notes.trim() || 'A CampusShare moderator updated this dispute.',
          link: '/disputes',
        });
      }

      return db.prepare('SELECT * FROM disputes WHERE id = ?').get(disputeId);
    });

    res.json({ dispute: updated });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

router.post('/api/admin/credits/adjust', requireAdmin, (req, res) => {
  const { user_id, delta_amount, reason } = req.body || {};
  const targetId = Number(user_id);
  const delta = Number(delta_amount);
  if (!targetId || !Number.isFinite(delta) || delta === 0 || !reason?.trim()) {
    return res.status(400).json({ error: 'user_id, non-zero delta_amount, and reason are required.' });
  }

  try {
    withTransaction(() => {
      adminAdjustCredits({
        userId: targetId,
        deltaAmount: delta,
        description: `Admin adjustment: ${reason.trim()}`,
        adminId: req.user.id,
      });
      logAdminAction(req.user.id, 'CREDITS_ADJUSTED', 'user', targetId, reason.trim(), `delta=${delta}`);
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
