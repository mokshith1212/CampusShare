import express from 'express';
import { db } from '../db.js';
import { CREDIT_RULES } from '../config/credits.js';
import { requireAuth } from '../middleware/auth.js';
import { withTransaction, awardCredits, spendCredits } from '../services/ledger.js';
import { syncTopicBadge } from '../services/trust.js';
import { notifyUser } from '../services/notifications.js';

const router = express.Router();

function serializeTicket(row) {
  let topics = [];
  try {
    topics = JSON.parse(row.topics || '[]');
  } catch {
    topics = [];
  }
  return { ...row, topics };
}

// Feed of SOS Doubt Sprints
router.get('/api/sos', (req, res) => {
  const { subject, status, q } = req.query;
  const clauses = [];
  const params = [];

  if (subject && subject !== 'All') {
    clauses.push('t.subject = ?');
    params.push(subject);
  }
  if (status && status !== 'ALL') {
    clauses.push('t.status = ?');
    params.push(status);
  }
  if (q && String(q).trim()) {
    const term = `%${String(q).trim()}%`;
    clauses.push('(t.title LIKE ? OR t.description LIKE ? OR t.subject LIKE ? OR t.topics LIKE ?)');
    params.push(term, term, term, term);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT t.*,
              req_u.name AS requester_name, req_u.initials AS requester_initials, req_u.major AS requester_major,
              tut_u.name AS tutor_name, tut_u.initials AS tutor_initials, tut_u.major AS tutor_major
       FROM sos_tickets t
       JOIN users req_u ON req_u.id = t.requester_id
       LEFT JOIN users tut_u ON tut_u.id = t.tutor_id
       ${where}
       ORDER BY
         CASE t.status WHEN 'OPEN' THEN 0 WHEN 'CLAIMED' THEN 1 WHEN 'IN_PROGRESS' THEN 2 ELSE 3 END,
         t.is_priority DESC,
         t.id DESC`
    )
    .all(...params);

  res.json({ tickets: rows.map(serializeTicket), serverNow: new Date().toISOString() });
});

// Create an SOS doubt ticket
router.post('/api/sos', requireAuth, (req, res) => {
  const { title, description, subject, topics = [], is_priority = false, credit_reward } = req.body || {};
  if (!title?.trim() || !description?.trim() || !subject?.trim()) {
    return res.status(400).json({ error: 'Title, subject, and question description are required.' });
  }

  const reward = Math.max(10, Math.min(Number(credit_reward) || CREDIT_RULES.SOS_DEFAULT_REWARD, 40));

  try {
    const created = withTransaction(() => {
      const priorityFlag = is_priority ? 1 : 0;
      const info = db
        .prepare(
          `INSERT INTO sos_tickets
           (requester_id, title, description, subject, topics, duration_minutes, credit_reward, is_priority, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')`
        )
        .run(
          req.user.id,
          title.trim(),
          description.trim(),
          subject.trim(),
          JSON.stringify(Array.isArray(topics) && topics.length ? topics : [subject.trim()]),
          CREDIT_RULES.SOS_SPRINT_MINUTES,
          reward,
          priorityFlag
        );

      if (priorityFlag) {
        spendCredits({
          userId: req.user.id,
          amount: CREDIT_RULES.SOS_PRIORITY_FEE,
          relatedType: 'SOS',
          relatedId: info.lastInsertRowid,
          description: `Priority SOS listing fee for "${title.trim()}"`,
          idempotencyKey: `sos_priority_${info.lastInsertRowid}`,
        });
      }

      db.prepare('INSERT INTO sos_scratchpads (ticket_id, content, updated_by) VALUES (?, ?, ?)').run(
        info.lastInsertRowid,
        `# ${title.trim()}\n\n// Share code snippets, formulas, or step-by-step notes here`,
        req.user.id
      );

      return db.prepare('SELECT * FROM sos_tickets WHERE id = ?').get(info.lastInsertRowid);
    });

    res.status(201).json({ ticket: serializeTicket(created) });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Could not create SOS ticket.' });
  }
});

// Get single SOS sprint room details (serverNow included for countdown sync)
router.get('/api/sos/:id', (req, res) => {
  const ticketRow = db
    .prepare(
      `SELECT t.*,
              req_u.name AS requester_name, req_u.initials AS requester_initials, req_u.major AS requester_major,
              tut_u.name AS tutor_name, tut_u.initials AS tutor_initials, tut_u.major AS tutor_major
       FROM sos_tickets t
       JOIN users req_u ON req_u.id = t.requester_id
       LEFT JOIN users tut_u ON tut_u.id = t.tutor_id
       WHERE t.id = ?`
    )
    .get(Number(req.params.id));

  if (!ticketRow) return res.status(404).json({ error: 'SOS ticket not found.' });

  const messages = db
    .prepare(
      `SELECT m.*, u.name AS sender_name, u.initials AS sender_initials
       FROM sos_messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.ticket_id = ?
       ORDER BY m.id ASC`
    )
    .all(ticketRow.id);

  const scratchpad = db.prepare('SELECT * FROM sos_scratchpads WHERE ticket_id = ?').get(ticketRow.id);

  let tutorBadges = [];
  if (ticketRow.tutor_id) {
    tutorBadges = db
      .prepare('SELECT badge_name, topic FROM subject_badges WHERE user_id = ? AND earned_at IS NOT NULL')
      .all(ticketRow.tutor_id);
  }

  res.json({
    ticket: serializeTicket(ticketRow),
    messages,
    scratchpad: scratchpad || { ticket_id: ticketRow.id, content: '' },
    tutorBadges,
    serverNow: new Date().toISOString(),
  });
});

// Atomic Claim (prevents simultaneous claims and self-claiming)
router.post('/api/sos/:id/claim', requireAuth, (req, res) => {
  const ticketId = Number(req.params.id);
  try {
    const claimed = withTransaction(() => {
      const ticket = db.prepare('SELECT * FROM sos_tickets WHERE id = ?').get(ticketId);
      if (!ticket) throw Object.assign(new Error('SOS ticket not found.'), { statusCode: 404 });
      if (ticket.requester_id === req.user.id) {
        throw Object.assign(new Error('You cannot claim your own SOS request.'), { statusCode: 400 });
      }
      if (ticket.status !== 'OPEN') {
        throw Object.assign(new Error('This SOS ticket has already been claimed or closed.'), { statusCode: 409 });
      }

      const upd = db
        .prepare(
          "UPDATE sos_tickets SET tutor_id = ?, status = 'CLAIMED', updated_at = datetime('now') WHERE id = ? AND status = 'OPEN'"
        )
        .run(req.user.id, ticketId);

      if (upd.changes === 0) {
        throw Object.assign(new Error('Another tutor claimed this ticket just moments ago.'), { statusCode: 409 });
      }

      notifyUser({
        userId: ticket.requester_id,
        category: 'sos',
        title: `SOS claimed by ${req.user.name}`,
        body: `Your doubt "${ticket.title}" is claimed. Open the sprint room to start the 15-minute session.`,
        link: `/sos/${ticketId}`,
      });

      return db.prepare('SELECT * FROM sos_tickets WHERE id = ?').get(ticketId);
    });

    res.json({ ticket: serializeTicket(claimed) });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

// Start 15-minute server-recorded countdown
router.post('/api/sos/:id/start', requireAuth, (req, res) => {
  const ticketId = Number(req.params.id);
  try {
    const started = withTransaction(() => {
      const ticket = db.prepare('SELECT * FROM sos_tickets WHERE id = ?').get(ticketId);
      if (!ticket) throw Object.assign(new Error('SOS ticket not found.'), { statusCode: 404 });
      if (ticket.requester_id !== req.user.id && ticket.tutor_id !== req.user.id) {
        throw Object.assign(new Error('Only the requester or claimed tutor can start the sprint.'), { statusCode: 403 });
      }
      if (ticket.status !== 'CLAIMED') {
        throw Object.assign(new Error(`Sprint cannot start from status ${ticket.status}.`), { statusCode: 409 });
      }

      const startIso = new Date().toISOString();
      const endIso = new Date(Date.now() + (ticket.duration_minutes || 15) * 60000).toISOString();

      db.prepare(
        "UPDATE sos_tickets SET status = 'IN_PROGRESS', sprint_started_at = ?, sprint_ends_at = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(startIso, endIso, ticketId);

      const otherId = req.user.id === ticket.requester_id ? ticket.tutor_id : ticket.requester_id;
      if (otherId) {
        notifyUser({
          userId: otherId,
          category: 'sos',
          title: '15-minute SOS sprint started',
          body: `${req.user.name} started the timer for "${ticket.title}".`,
          link: `/sos/${ticketId}`,
        });
      }

      return db.prepare('SELECT * FROM sos_tickets WHERE id = ?').get(ticketId);
    });

    res.json({ ticket: serializeTicket(started), serverNow: new Date().toISOString() });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

// Send live message in SOS room
router.post('/api/sos/:id/messages', requireAuth, (req, res) => {
  const ticket = db.prepare('SELECT * FROM sos_tickets WHERE id = ?').get(Number(req.params.id));
  if (!ticket) return res.status(404).json({ error: 'SOS ticket not found.' });
  if (ticket.requester_id !== req.user.id && ticket.tutor_id !== req.user.id) {
    return res.status(403).json({ error: 'Only session participants can message in this sprint.' });
  }
  const body = req.body?.body?.trim();
  if (!body) return res.status(400).json({ error: 'Message cannot be empty.' });

  const info = db
    .prepare('INSERT INTO sos_messages (ticket_id, sender_id, body) VALUES (?, ?, ?)')
    .run(ticket.id, req.user.id, body);
  db.prepare("UPDATE sos_tickets SET updated_at = datetime('now') WHERE id = ?").run(ticket.id);

  const created = db
    .prepare(
      `SELECT m.*, u.name AS sender_name, u.initials AS sender_initials
       FROM sos_messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ?`
    )
    .get(info.lastInsertRowid);

  res.status(201).json({ message: created });
});

// Sync shared scratchpad
router.put('/api/sos/:id/scratchpad', requireAuth, (req, res) => {
  const ticket = db.prepare('SELECT * FROM sos_tickets WHERE id = ?').get(Number(req.params.id));
  if (!ticket) return res.status(404).json({ error: 'SOS ticket not found.' });
  if (ticket.requester_id !== req.user.id && ticket.tutor_id !== req.user.id) {
    return res.status(403).json({ error: 'Only session participants can edit the scratchpad.' });
  }
  const content = String(req.body?.content ?? '');
  db.prepare(
    `INSERT INTO sos_scratchpads (ticket_id, content, updated_by, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(ticket_id) DO UPDATE SET content = excluded.content, updated_by = excluded.updated_by, updated_at = datetime('now')`
  ).run(ticket.id, content, req.user.id);

  res.json({ scratchpad: db.prepare('SELECT * FROM sos_scratchpads WHERE ticket_id = ?').get(ticket.id) });
});

// Complete / Confirm SOS resolution -> awards credits & syncs topic badge
router.post('/api/sos/:id/complete', requireAuth, (req, res) => {
  const ticketId = Number(req.params.id);
  const { feedback_note = '' } = req.body || {};

  try {
    const out = withTransaction(() => {
      const ticket = db.prepare('SELECT * FROM sos_tickets WHERE id = ?').get(ticketId);
      if (!ticket) throw Object.assign(new Error('SOS ticket not found.'), { statusCode: 404 });
      if (ticket.requester_id !== req.user.id && ticket.tutor_id !== req.user.id) {
        throw Object.assign(new Error('Not authorized to complete this sprint.'), { statusCode: 403 });
      }
      if (!['CLAIMED', 'IN_PROGRESS'].includes(ticket.status)) {
        throw Object.assign(new Error(`Cannot resolve ticket in status ${ticket.status}.`), { statusCode: 409 });
      }

      const isRequester = req.user.id === ticket.requester_id;
      const reqConfirmed = isRequester ? 1 : ticket.requester_confirmed;
      const tutCompleted = !isRequester ? 1 : ticket.tutor_completed;
      const nextFeedback = feedback_note.trim() || ticket.feedback_note;

      // Requester confirmation finalizes the resolution cleanly so tutor earns reward immediately once requester confirms
      const resolved = reqConfirmed === 1;
      const nextStatus = resolved ? 'RESOLVED' : ticket.status;
      const resolvedAt = resolved ? new Date().toISOString() : null;

      db.prepare(
        `UPDATE sos_tickets
         SET requester_confirmed = ?, tutor_completed = ?, status = ?, resolved_at = COALESCE(?, resolved_at),
             feedback_note = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(reqConfirmed, tutCompleted, nextStatus, resolvedAt, nextFeedback, ticketId);

      let badge = null;
      if (resolved && ticket.tutor_id) {
        awardCredits({
          userId: ticket.tutor_id,
          amount: Number(ticket.credit_reward) || CREDIT_RULES.SOS_DEFAULT_REWARD,
          relatedType: 'SOS',
          relatedId: ticket.id,
          description: `Resolved SOS sprint: "${ticket.title}"`,
          idempotencyKey: `sos_reward_${ticket.id}`,
        });
        badge = syncTopicBadge(ticket.tutor_id, ticket.subject);

        notifyUser({
          userId: ticket.requester_id,
          category: 'sos',
          title: 'SOS session resolved',
          body: `"${ticket.title}" has been marked resolved.`,
          link: `/sos/${ticket.id}`,
          dedupeKey: `sos_res_req_${ticket.id}`,
        });
      } else if (!resolved && isRequester === false) {
        notifyUser({
          userId: ticket.requester_id,
          category: 'sos',
          title: 'Tutor marked SOS complete',
          body: `${req.user.name} marked "${ticket.title}" done—please confirm help was received to award credits.`,
          link: `/sos/${ticket.id}`,
        });
      }

      return {
        ticket: serializeTicket(db.prepare('SELECT * FROM sos_tickets WHERE id = ?').get(ticketId)),
        badge,
      };
    });

    res.json(out);
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

// Cancel SOS ticket (requester only, before IN_PROGRESS resolution)
router.post('/api/sos/:id/cancel', requireAuth, (req, res) => {
  const ticketId = Number(req.params.id);
  try {
    const cancelled = withTransaction(() => {
      const ticket = db.prepare('SELECT * FROM sos_tickets WHERE id = ?').get(ticketId);
      if (!ticket) throw Object.assign(new Error('SOS ticket not found.'), { statusCode: 404 });
      if (ticket.requester_id !== req.user.id) {
        throw Object.assign(new Error('Only the requester can cancel this ticket.'), { statusCode: 403 });
      }
      if (!['OPEN', 'CLAIMED', 'IN_PROGRESS'].includes(ticket.status)) {
        throw Object.assign(new Error('Ticket is already closed.'), { statusCode: 409 });
      }
      db.prepare("UPDATE sos_tickets SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ?").run(ticketId);
      if (ticket.tutor_id) {
        notifyUser({
          userId: ticket.tutor_id,
          category: 'sos',
          title: 'SOS ticket cancelled',
          body: `"${ticket.title}" was cancelled by the requester.`,
          link: '/sos',
        });
      }
      return serializeTicket(db.prepare('SELECT * FROM sos_tickets WHERE id = ?').get(ticketId));
    });
    res.json({ ticket: cancelled });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

export default router;
