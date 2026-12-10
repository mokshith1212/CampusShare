import express from 'express';
import crypto from 'node:crypto';
import { db } from '../db.js';
import { CREDIT_RULES } from '../config/credits.js';
import { requireAuth } from '../middleware/auth.js';
import {
  withTransaction,
  ensureWallet,
  holdEscrow,
  releaseEscrowOnReturn,
  refundEscrowToBorrower,
} from '../services/ledger.js';
import { getUserReliability } from '../services/trust.js';
import { notifyUser } from '../services/notifications.js';

const router = express.Router();

const VALID_TRANSITIONS = {
  REQUESTED: ['ESCROWED', 'DECLINED', 'CANCELLED'],
  ESCROWED: ['CHECKED_OUT', 'CANCELLED', 'DISPUTED'],
  CHECKED_OUT: ['OVERDUE', 'RETURNED', 'DISPUTED'],
  OVERDUE: ['CHECKED_OUT', 'RETURNED', 'DISPUTED'],
  RETURNED: ['DISPUTED'],
  DISPUTED: ['RETURNED', 'CANCELLED'],
  DECLINED: [],
  CANCELLED: [],
};

function generatePin() {
  return String(crypto.randomInt(100000, 999999));
}

// Get all requests/exchanges for current user (preserving existing shape + new fields)
router.get('/api/requests', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT r.*,
              l.title AS listing_title, l.type AS listing_type, l.category AS listing_category,
              l.zone_code AS listing_zone_code, l.image_url AS listing_image_url,
              l.session_minutes AS listing_session_minutes, l.loan_days AS listing_loan_days,
              l.credit_cost AS listing_credit_cost, l.min_reliability AS listing_min_reliability,
              req_u.name AS requester_name, req_u.initials AS requester_initials, req_u.major AS requester_major,
              own_u.name AS owner_name, own_u.initials AS owner_initials, own_u.major AS owner_major
       FROM requests r
       JOIN listings l ON l.id = r.listing_id
       JOIN users req_u ON req_u.id = r.requester_id
       JOIN users own_u ON own_u.id = r.owner_id
       WHERE r.requester_id = ? OR r.owner_id = ?
       ORDER BY
         CASE r.status
           WHEN 'pending' THEN 0
           WHEN 'confirmed' THEN 1
           WHEN 'completed' THEN 2
           ELSE 3
         END,
         r.updated_at DESC, r.id DESC`
    )
    .all(req.user.id, req.user.id);

  const enriched = rows.map((r) => {
    const lastMessage = db
      .prepare(
        `SELECT m.*, u.name AS sender_name
         FROM messages m JOIN users u ON u.id = m.sender_id
         WHERE m.request_id = ?
         ORDER BY m.id DESC LIMIT 1`
      )
      .get(r.id);
    const messageCount = db
      .prepare('SELECT COUNT(*) AS count FROM messages WHERE request_id = ?')
      .get(r.id).count;
    const reviewed = db
      .prepare('SELECT 1 FROM reviews WHERE request_id = ? AND reviewer_id = ?')
      .get(r.id, req.user.id);
    const condCount = db
      .prepare('SELECT COUNT(*) AS count FROM condition_records WHERE request_id = ?')
      .get(r.id).count;

    return {
      ...r,
      role: r.owner_id === req.user.id ? 'owner' : 'requester',
      last_message: lastMessage || null,
      message_count: messageCount,
      has_reviewed: Boolean(reviewed),
      condition_count: condCount,
    };
  });

  res.json({ requests: enriched });
});

// Create borrowing or skill session request (concurrency-safe, checks reliability & balance)
router.post('/api/requests', requireAuth, (req, res) => {
  const { listing_id, proposed_window, handoff_spot, note } = req.body || {};
  if (!proposed_window?.trim()) {
    return res.status(400).json({ error: 'Please propose a pickup or session window.' });
  }

  try {
    const created = withTransaction(() => {
      const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(Number(listing_id));
      if (!listing) throw Object.assign(new Error('Listing not found.'), { statusCode: 404 });
      if (listing.owner_id === req.user.id) {
        throw Object.assign(new Error('You cannot request your own listing.'), { statusCode: 400 });
      }
      if (listing.status !== 'available') {
        throw Object.assign(new Error('This resource is not currently available for booking.'), { statusCode: 409 });
      }

      if (listing.type === 'resource') {
        // Prevent double booking: check if another confirmed/checked-out request exists
        const activeConflict = db
          .prepare(
            `SELECT id FROM requests
             WHERE listing_id = ? AND gear_state IN ('ESCROWED', 'CHECKED_OUT', 'OVERDUE', 'DISPUTED')`
          )
          .get(listing.id);
        if (activeConflict) {
          throw Object.assign(new Error('This resource already has an active approved booking.'), { statusCode: 409 });
        }

        const dupPending = db
          .prepare(
            `SELECT id FROM requests
             WHERE listing_id = ? AND requester_id = ? AND status IN ('pending', 'confirmed')`
          )
          .get(listing.id, req.user.id);
        if (dupPending) {
          throw Object.assign(new Error('You already have an open request for this item.'), { statusCode: 409 });
        }

        // Reliability threshold check
        const minRel = Number(listing.min_reliability) || 0;
        if (minRel > 0) {
          const rel = getUserReliability(req.user.id);
          if (rel.scorePercent < minRel) {
            throw Object.assign(
              new Error(
                `Borrowing this item requires a ${minRel}% Return Reliability score (yours is ${rel.scorePercent}%). Complete on-time returns to improve.`
              ),
              { statusCode: 403 }
            );
          }
        }

        const creditCost = Number(listing.credit_cost) || CREDIT_RULES.DEFAULT_BORROW_DEPOSIT;
        const wallet = ensureWallet(req.user.id);
        if (wallet.available_balance < creditCost) {
          throw Object.assign(
            new Error(`You need ${creditCost} available Campus Credits to request this item (${wallet.available_balance} available).`),
            { statusCode: 400 }
          );
        }
      }

      const code = `CS-${Math.floor(100 + Math.random() * 899)}`;
      const spot = (handoff_spot || listing.pickup_zone).trim();
      const escrowAmt = listing.type === 'resource' ? Number(listing.credit_cost) || CREDIT_RULES.DEFAULT_BORROW_DEPOSIT : 0;

      const info = db
        .prepare(
          `INSERT INTO requests
           (listing_id, requester_id, owner_id, status, gear_state, proposed_window, handoff_spot, handoff_code, escrow_amount, note)
           VALUES (?, ?, ?, 'pending', 'REQUESTED', ?, ?, ?, ?, ?)`
        )
        .run(listing.id, req.user.id, listing.owner_id, proposed_window.trim(), spot, code, escrowAmt, (note || '').trim());

      if (note?.trim()) {
        db.prepare('INSERT INTO messages (request_id, sender_id, body) VALUES (?, ?, ?)').run(
          info.lastInsertRowid,
          req.user.id,
          note.trim()
        );
      }

      notifyUser({
        userId: listing.owner_id,
        category: 'exchange',
        title: `New request for ${listing.title} (${code})`,
        body: `${req.user.name} proposed ${proposed_window.trim()} at ${spot}.`,
        link: '/exchanges',
      });

      return db.prepare('SELECT * FROM requests WHERE id = ?').get(info.lastInsertRowid);
    });

    res.status(201).json({ request: created });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message || 'Could not submit request.' });
  }
});

// State transitions (Accept -> ESCROWED, Decline, Cancel, Complete/Return)
router.patch('/api/requests/:id', requireAuth, (req, res) => {
  const { status } = req.body || {};
  const validStatuses = ['confirmed', 'declined', 'completed', 'cancelled'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid status transition.' });
  }

  try {
    const updated = withTransaction(() => {
      const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(Number(req.params.id));
      if (!reqRow) throw Object.assign(new Error('Request not found.'), { statusCode: 404 });
      if (reqRow.owner_id !== req.user.id && reqRow.requester_id !== req.user.id) {
        throw Object.assign(new Error('Not authorized to update this request.'), { statusCode: 403 });
      }

      const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(reqRow.listing_id);
      if (!listing) throw Object.assign(new Error('Listing not found.'), { statusCode: 404 });

      const currentGear = reqRow.gear_state || 'REQUESTED';

      if ((status === 'confirmed' || status === 'declined') && reqRow.owner_id !== req.user.id) {
        throw Object.assign(new Error('Only the listing owner can confirm or decline.'), { statusCode: 403 });
      }

      if (status === 'cancelled') {
        if (['CHECKED_OUT', 'OVERDUE', 'RETURNED', 'DISPUTED'].includes(currentGear) && listing.type === 'resource') {
          throw Object.assign(new Error('Cannot cancel after pickup has been confirmed.'), { statusCode: 400 });
        }
      }

      let nextGearState = currentGear;
      if (status === 'confirmed') {
        if (!VALID_TRANSITIONS[currentGear]?.includes('ESCROWED')) {
          throw Object.assign(new Error(`Cannot approve request from state ${currentGear}.`), { statusCode: 409 });
        }
        nextGearState = 'ESCROWED';

        if (listing.type === 'resource') {
          // Ensure no other active booking slipped in
          const conflict = db
            .prepare(
              `SELECT id FROM requests
               WHERE listing_id = ? AND id != ? AND gear_state IN ('ESCROWED', 'CHECKED_OUT', 'OVERDUE', 'DISPUTED')`
            )
            .get(listing.id, reqRow.id);
          if (conflict || listing.status !== 'available') {
            throw Object.assign(new Error('This resource is already booked by another student.'), { statusCode: 409 });
          }

          const escrowAmt = Number(reqRow.escrow_amount) || Number(listing.credit_cost) || CREDIT_RULES.DEFAULT_BORROW_DEPOSIT;
          holdEscrow({
            userId: reqRow.requester_id,
            amount: escrowAmt,
            relatedId: reqRow.id,
            description: `Escrow hold for ${listing.title} (#${reqRow.handoff_code})`,
            idempotencyKey: `escrow_hold_req_${reqRow.id}`,
          });

          db.prepare("UPDATE listings SET status = 'borrowed' WHERE id = ?").run(listing.id);
          // Automatically decline competing pending requests for the same physical item
          const competing = db
            .prepare("SELECT id, requester_id FROM requests WHERE listing_id = ? AND id != ? AND status = 'pending'")
            .all(listing.id, reqRow.id);
          for (const c of competing) {
            db.prepare("UPDATE requests SET status = 'declined', gear_state = 'DECLINED', updated_at = datetime('now') WHERE id = ?").run(c.id);
            notifyUser({
              userId: c.requester_id,
              category: 'exchange',
              title: `${listing.title} booked by another peer`,
              body: 'Your pending request was closed because the owner confirmed an earlier pickup.',
              link: '/exchanges',
            });
          }
        }

        notifyUser({
          userId: reqRow.requester_id,
          category: 'exchange',
          title: `Request approved (${reqRow.handoff_code})`,
          body: listing.type === 'resource'
            ? `Escrow placed on hold for ${listing.title}. Generate or verify pickup QR/PIN when you meet.`
            : `${listing.title} session confirmed at ${reqRow.handoff_spot}.`,
          link: '/exchanges',
        });
      } else if (status === 'declined') {
        if (currentGear !== 'REQUESTED') {
          throw Object.assign(new Error('Only pending requests can be declined.'), { statusCode: 409 });
        }
        nextGearState = 'DECLINED';
        notifyUser({
          userId: reqRow.requester_id,
          category: 'exchange',
          title: `Request declined (${reqRow.handoff_code})`,
          body: `${listing.title} was not available for the requested window.`,
          link: '/exchanges',
        });
      } else if (status === 'cancelled') {
        nextGearState = 'CANCELLED';
        if (listing.type === 'resource' && currentGear === 'ESCROWED') {
          refundEscrowToBorrower({
            borrowerId: reqRow.requester_id,
            amount: Number(reqRow.escrow_amount) || 0,
            relatedId: reqRow.id,
            description: `Escrow refunded on cancellation of ${listing.title} (#${reqRow.handoff_code})`,
            idempotencyKey: `escrow_refund_cancel_${reqRow.id}`,
          });
          db.prepare("UPDATE listings SET status = 'available' WHERE id = ?").run(listing.id);
        }
        const otherId = reqRow.owner_id === req.user.id ? reqRow.requester_id : reqRow.owner_id;
        notifyUser({
          userId: otherId,
          category: 'exchange',
          title: `Exchange cancelled (${reqRow.handoff_code})`,
          body: `${req.user.name} cancelled the request for ${listing.title}.`,
          link: '/exchanges',
        });
      } else if (status === 'completed') {
        if (listing.type === 'resource') {
          if (!['ESCROWED', 'CHECKED_OUT', 'OVERDUE'].includes(currentGear)) {
            throw Object.assign(new Error(`Cannot complete return from state ${currentGear}.`), { statusCode: 409 });
          }
          if (reqRow.owner_id !== req.user.id) {
            throw Object.assign(
              new Error('Only the resource owner can confirm final return receipt (or verify return via QR/PIN).'),
              { statusCode: 403 }
            );
          }
          nextGearState = 'RETURNED';
          db.prepare("UPDATE requests SET returned_at = datetime('now') WHERE id = ?").run(reqRow.id);
          db.prepare("UPDATE listings SET status = 'available' WHERE id = ?").run(listing.id);

          releaseEscrowOnReturn({
            borrowerId: reqRow.requester_id,
            ownerId: reqRow.owner_id,
            amount: Number(reqRow.escrow_amount) || 0,
            relatedId: reqRow.id,
            listingTitle: listing.title,
            idempotencyKey: `escrow_release_req_${reqRow.id}`,
          });
        } else {
          nextGearState = 'RETURNED';
        }
      }

      db.prepare("UPDATE requests SET status = ?, gear_state = ?, updated_at = datetime('now') WHERE id = ?").run(
        status,
        nextGearState,
        reqRow.id
      );

      return db.prepare('SELECT * FROM requests WHERE id = ?').get(reqRow.id);
    });

    res.json({ request: updated });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message || 'Status update failed.' });
  }
});

// Approve due-date extension (lender only)
router.post('/api/requests/:id/extend', requireAuth, (req, res) => {
  const extraDays = Math.min(Math.max(Number(req.body?.days) || 2, 1), 7);
  try {
    const updated = withTransaction(() => {
      const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(Number(req.params.id));
      if (!reqRow) throw Object.assign(new Error('Request not found.'), { statusCode: 404 });
      if (reqRow.owner_id !== req.user.id) {
        throw Object.assign(new Error('Only the resource owner can approve a due-date extension.'), { statusCode: 403 });
      }
      if (!['CHECKED_OUT', 'OVERDUE'].includes(reqRow.gear_state)) {
        throw Object.assign(new Error('Extensions are only available for checked-out items.'), { statusCode: 400 });
      }
      const baseDue = reqRow.due_at ? new Date(reqRow.due_at) : new Date();
      const nextDue = new Date(Math.max(baseDue.getTime(), Date.now()) + extraDays * 86400000).toISOString();
      db.prepare(
        "UPDATE requests SET due_at = ?, gear_state = 'CHECKED_OUT', extension_approved = 1, updated_at = datetime('now') WHERE id = ?"
      ).run(nextDue, reqRow.id);

      notifyUser({
        userId: reqRow.requester_id,
        category: 'exchange',
        title: `Return extended (+${extraDays} days)`,
        body: `Your due date for ${reqRow.handoff_code} was extended cleanly.`,
        link: '/exchanges',
      });
      return db.prepare('SELECT * FROM requests WHERE id = ?').get(reqRow.id);
    });
    res.json({ request: updated });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

// FEATURE 2: QR & 6-Digit PIN Handover Generation
router.post('/api/handover/:requestId/generate', requireAuth, (req, res) => {
  const requestId = Number(req.params.requestId);
  const { action_type } = req.body || {};
  if (!['pickup', 'return'].includes(action_type)) {
    return res.status(400).json({ error: 'action_type must be pickup or return.' });
  }

  try {
    const record = withTransaction(() => {
      const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);
      if (!reqRow) throw Object.assign(new Error('Exchange not found.'), { statusCode: 404 });
      if (reqRow.owner_id !== req.user.id && reqRow.requester_id !== req.user.id) {
        throw Object.assign(new Error('Not authorized for this exchange.'), { statusCode: 403 });
      }
      if (action_type === 'pickup' && reqRow.gear_state !== 'ESCROWED') {
        throw Object.assign(new Error('Pickup verification is only available after the request is approved (ESCROWED).'), { statusCode: 409 });
      }
      if (action_type === 'return' && !['CHECKED_OUT', 'OVERDUE'].includes(reqRow.gear_state)) {
        throw Object.assign(new Error('Return verification is only available when the item is checked out.'), { statusCode: 409 });
      }

      // Reuse an active unused token for the same action if still valid, or create a fresh one
      const existing = db
        .prepare(
          `SELECT * FROM handover_tokens
           WHERE request_id = ? AND action_type = ? AND used_at IS NULL AND datetime(expires_at) > datetime('now')
           ORDER BY id DESC LIMIT 1`
        )
        .get(requestId, action_type);

      if (existing) return existing;

      const token = crypto.randomBytes(20).toString('hex');
      const pinCode = generatePin();
      const targetUserId = action_type === 'pickup' ? reqRow.requester_id : reqRow.owner_id;
      const expiresAt = new Date(Date.now() + CREDIT_RULES.HANDOVER_TOKEN_TTL_HOURS * 3600 * 1000).toISOString();

      const info = db
        .prepare(
          `INSERT INTO handover_tokens
           (request_id, action_type, token, pin_code, created_by, target_user_id, expires_at, max_attempts)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          requestId,
          action_type,
          token,
          pinCode,
          req.user.id,
          targetUserId,
          expiresAt,
          CREDIT_RULES.HANDOVER_PIN_MAX_ATTEMPTS
        );

      notifyUser({
        userId: targetUserId,
        category: 'exchange',
        title: `${action_type === 'pickup' ? 'Pickup' : 'Return'} code ready (${reqRow.handoff_code})`,
        body: `Use the QR code or 6-digit PIN in Handover Verification to complete ${action_type}.`,
        link: `/handover/${requestId}`,
      });

      return db.prepare('SELECT * FROM handover_tokens WHERE id = ?').get(info.lastInsertRowid);
    });

    res.json({ handover: record });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

// Lookup Handover page details (authorized participant only)
router.get('/api/handover/lookup', requireAuth, (req, res) => {
  const tokenParam = req.query.token ? String(req.query.token) : null;
  const reqIdParam = req.query.requestId ? Number(req.query.requestId) : null;

  let tokenRow = null;
  let requestId = reqIdParam;

  if (tokenParam) {
    tokenRow = db.prepare('SELECT * FROM handover_tokens WHERE token = ?').get(tokenParam);
    if (!tokenRow) return res.status(404).json({ error: 'Verification token not found.' });
    requestId = tokenRow.request_id;
  }

  if (!requestId) {
    return res.status(400).json({ error: 'Provide token or requestId.' });
  }

  const reqRow = db
    .prepare(
      `SELECT r.*, l.title AS listing_title, l.category AS listing_category, l.loan_days, l.image_url,
              req_u.name AS requester_name, req_u.initials AS requester_initials,
              own_u.name AS owner_name, own_u.initials AS owner_initials
       FROM requests r
       JOIN listings l ON l.id = r.listing_id
       JOIN users req_u ON req_u.id = r.requester_id
       JOIN users own_u ON own_u.id = r.owner_id
       WHERE r.id = ?`
    )
    .get(requestId);

  if (!reqRow) return res.status(404).json({ error: 'Exchange not found.' });
  if (reqRow.owner_id !== req.user.id && reqRow.requester_id !== req.user.id) {
    return res.status(403).json({ error: 'Only participants of this exchange can view handover credentials.' });
  }

  const activeTokens = db
    .prepare(
      `SELECT id, request_id, action_type, token, pin_code, created_by, target_user_id, expires_at, attempts, max_attempts, used_at, created_at
       FROM handover_tokens
       WHERE request_id = ?
       ORDER BY id DESC LIMIT 4`
    )
    .all(requestId);

  const conditions = db
    .prepare(
      `SELECT c.*, u.name AS submitter_name
       FROM condition_records c
       JOIN users u ON u.id = c.submitted_by
       WHERE c.request_id = ?
       ORDER BY c.id ASC`
    )
    .all(requestId);

  res.json({
    exchange: reqRow,
    matchedToken: tokenRow,
    activeTokens,
    conditions,
  });
});

// Verify QR token OR 6-digit PIN + save Item Condition Checklist atomically
router.post('/api/handover/verify', requireAuth, (req, res) => {
  const {
    request_id,
    action_type,
    token,
    pin_code,
    condition_grade = 'Good',
    scratches_notes = '',
    missing_components = '',
    component_count = 1,
    accessories = '',
    notes = '',
    photo_note = '',
  } = req.body || {};

  if (!['pickup', 'return'].includes(action_type)) {
    return res.status(400).json({ error: 'action_type must be pickup or return.' });
  }
  if (!['Excellent', 'Good', 'Fair', 'Damaged'].includes(condition_grade)) {
    return res.status(400).json({ error: 'Invalid condition grade.' });
  }

  try {
    const result = withTransaction(() => {
      let tokenRow = null;
      if (token) {
        tokenRow = db.prepare('SELECT * FROM handover_tokens WHERE token = ?').get(String(token).trim());
      } else if (request_id && pin_code) {
        tokenRow = db
          .prepare(
            `SELECT * FROM handover_tokens
             WHERE request_id = ? AND action_type = ? AND used_at IS NULL
             ORDER BY id DESC LIMIT 1`
          )
          .get(Number(request_id), action_type);
      } else {
        throw Object.assign(new Error('Provide a QR token or a 6-digit PIN.'), { statusCode: 400 });
      }

      if (!tokenRow) {
        throw Object.assign(new Error('No active handover verification credential found.'), { statusCode: 404 });
      }
      if (tokenRow.action_type !== action_type) {
        throw Object.assign(new Error(`This credential is only valid for ${tokenRow.action_type} confirmation.`), { statusCode: 400 });
      }
      if (tokenRow.used_at) {
        throw Object.assign(new Error('This handover credential has already been used.'), { statusCode: 409 });
      }
      if (new Date(tokenRow.expires_at).getTime() < Date.now()) {
        throw Object.assign(new Error('This handover credential has expired. Generate a fresh one.'), { statusCode: 410 });
      }

      const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(tokenRow.request_id);
      if (!reqRow) throw Object.assign(new Error('Exchange not found.'), { statusCode: 404 });
      const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(reqRow.listing_id);

      // Authorization check: pickup confirmed by borrower (or owner with PIN), return confirmed by owner (or participant)
      const isParticipant = reqRow.owner_id === req.user.id || reqRow.requester_id === req.user.id;
      if (!isParticipant) {
        throw Object.assign(new Error('Only exchange participants can verify handover.'), { statusCode: 403 });
      }
      if (action_type === 'pickup' && req.user.id !== reqRow.requester_id) {
        throw Object.assign(new Error('The borrower must confirm pickup with the checklist.'), { statusCode: 403 });
      }
      if (action_type === 'return' && req.user.id !== reqRow.owner_id) {
        throw Object.assign(new Error('The resource owner must confirm return receipt.'), { statusCode: 403 });
      }

      // Validate PIN if verifying via PIN
      if (!token) {
        if (tokenRow.attempts >= tokenRow.max_attempts) {
          throw Object.assign(new Error('Maximum PIN verification attempts exceeded. Generate a new code.'), { statusCode: 429 });
        }
        if (String(pin_code).trim() !== String(tokenRow.pin_code)) {
          db.prepare('UPDATE handover_tokens SET attempts = attempts + 1 WHERE id = ?').run(tokenRow.id);
          const remaining = tokenRow.max_attempts - (tokenRow.attempts + 1);
          throw Object.assign(new Error(`Incorrect 6-digit PIN (${remaining} attempt${remaining === 1 ? '' : 's'} left).`), {
            statusCode: 400,
          });
        }
      }

      // Consume token atomically (single-use)
      const consume = db
        .prepare("UPDATE handover_tokens SET used_at = datetime('now') WHERE id = ? AND used_at IS NULL")
        .run(tokenRow.id);
      if (consume.changes === 0) {
        throw Object.assign(new Error('Credential already consumed.'), { statusCode: 409 });
      }

      // Persist immutable condition checklist record
      db.prepare(
        `INSERT INTO condition_records
         (request_id, stage, condition_grade, scratches_notes, missing_components, component_count, accessories, notes, photo_note, submitted_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        reqRow.id,
        action_type,
        condition_grade,
        String(scratches_notes).trim(),
        String(missing_components).trim(),
        Number(component_count) || 1,
        String(accessories).trim(),
        String(notes).trim(),
        String(photo_note).trim(),
        req.user.id
      );

      if (action_type === 'pickup') {
        if (reqRow.gear_state !== 'ESCROWED') {
          throw Object.assign(new Error(`Cannot confirm pickup from state ${reqRow.gear_state}.`), { statusCode: 409 });
        }
        const loanDays = Number(listing?.loan_days) || 4;
        const dueAt = new Date(Date.now() + loanDays * 86400000).toISOString();
        db.prepare(
          "UPDATE requests SET gear_state = 'CHECKED_OUT', checked_out_at = datetime('now'), due_at = ?, updated_at = datetime('now') WHERE id = ?"
        ).run(dueAt, reqRow.id);

        notifyUser({
          userId: reqRow.owner_id,
          category: 'exchange',
          title: `Pickup verified (${reqRow.handoff_code})`,
          body: `${reqRow.listing_id ? listing.title : 'Item'} checked out with ${condition_grade} condition logged.`,
          link: '/exchanges',
        });
      } else {
        if (!['CHECKED_OUT', 'OVERDUE'].includes(reqRow.gear_state)) {
          throw Object.assign(new Error(`Cannot confirm return from state ${reqRow.gear_state}.`), { statusCode: 409 });
        }
        db.prepare(
          "UPDATE requests SET status = 'completed', gear_state = 'RETURNED', returned_at = datetime('now'), updated_at = datetime('now') WHERE id = ?"
        ).run(reqRow.id);
        db.prepare("UPDATE listings SET status = 'available' WHERE id = ?").run(reqRow.listing_id);

        releaseEscrowOnReturn({
          borrowerId: reqRow.requester_id,
          ownerId: reqRow.owner_id,
          amount: Number(reqRow.escrow_amount) || 0,
          relatedId: reqRow.id,
          listingTitle: listing?.title || 'Resource',
          idempotencyKey: `escrow_release_req_${reqRow.id}`,
        });

        notifyUser({
          userId: reqRow.requester_id,
          category: 'exchange',
          title: `Return verified (${reqRow.handoff_code})`,
          body: `${listing?.title || 'Item'} return confirmed (${condition_grade}). Escrow settled.`,
          link: '/exchanges',
        });
      }

      return {
        exchange: db.prepare('SELECT * FROM requests WHERE id = ?').get(reqRow.id),
        conditions: db.prepare('SELECT * FROM condition_records WHERE request_id = ? ORDER BY id ASC').all(reqRow.id),
      };
    });

    res.json(result);
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message || 'Verification failed.' });
  }
});

// Get condition checklist history for an exchange
router.get('/api/requests/:id/conditions', requireAuth, (req, res) => {
  const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(Number(req.params.id));
  if (!reqRow) return res.status(404).json({ error: 'Exchange not found.' });
  if (reqRow.owner_id !== req.user.id && reqRow.requester_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Not authorized.' });
  }
  const records = db
    .prepare(
      `SELECT c.*, u.name AS submitter_name
       FROM condition_records c
       JOIN users u ON u.id = c.submitted_by
       WHERE c.request_id = ?
       ORDER BY c.id ASC`
    )
    .all(reqRow.id);

  const pickup = records.find((r) => r.stage === 'pickup');
  const ret = records.find((r) => r.stage === 'return');
  const rank = { Excellent: 4, Good: 3, Fair: 2, Damaged: 1 };
  const conditionChanged = Boolean(pickup && ret && rank[ret.condition_grade] < rank[pickup.condition_grade]);

  res.json({ records, conditionChanged });
});

export default router;
