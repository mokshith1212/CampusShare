import express from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { notifyUser } from '../services/notifications.js';

const router = express.Router();

function timesOverlap(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

function findConflictingBooking(userIds, scheduledDate, startTime, endTime, excludeId = null) {
  for (const uid of userIds) {
    const rows = db
      .prepare(
        `SELECT id, title, start_time, end_time FROM appointments
         WHERE (organizer_id = ? OR participant_id = ?)
           AND scheduled_date = ?
           AND status = 'CONFIRMED'
           AND (? IS NULL OR id != ?)`
      )
      .all(uid, uid, scheduledDate, excludeId, excludeId);

    for (const r of rows) {
      if (timesOverlap(startTime, endTime, r.start_time, r.end_time)) {
        return r;
      }
    }
  }
  return null;
}

// Manage user's own weekly availability slots
router.get('/api/availability/me', requireAuth, (req, res) => {
  const slots = db
    .prepare('SELECT * FROM availability_slots WHERE user_id = ? ORDER BY id ASC')
    .all(req.user.id);
  res.json({ slots });
});

router.get('/api/availability/user/:id', (req, res) => {
  const slots = db
    .prepare('SELECT * FROM availability_slots WHERE user_id = ? AND is_active = 1 ORDER BY id ASC')
    .all(Number(req.params.id));
  res.json({ slots });
});

router.post('/api/availability', requireAuth, (req, res) => {
  const { day_of_week, start_time, end_time, campus_spot } = req.body || {};
  if (!day_of_week || !start_time || !end_time || !campus_spot?.trim()) {
    return res.status(400).json({ error: 'Day, start time, end time, and campus spot are required.' });
  }
  if (start_time >= end_time) {
    return res.status(400).json({ error: 'End time must be after start time.' });
  }

  const info = db
    .prepare(
      'INSERT INTO availability_slots (user_id, day_of_week, start_time, end_time, campus_spot) VALUES (?, ?, ?, ?, ?)'
    )
    .run(req.user.id, day_of_week, start_time, end_time, campus_spot.trim());

  // Notify pending requesters if owner updated availability
  const pendingPeers = db
    .prepare("SELECT DISTINCT requester_id FROM requests WHERE owner_id = ? AND status = 'pending'")
    .all(req.user.id);
  for (const p of pendingPeers) {
    notifyUser({
      userId: p.requester_id,
      category: 'schedule',
      title: `${req.user.name} updated availability`,
      body: `New slot added: ${day_of_week} ${start_time}–${end_time} at ${campus_spot.trim()}.`,
      link: '/calendar',
    });
  }

  res.status(201).json({ slot: db.prepare('SELECT * FROM availability_slots WHERE id = ?').get(info.lastInsertRowid) });
});

router.patch('/api/availability/:id', requireAuth, (req, res) => {
  const slot = db.prepare('SELECT * FROM availability_slots WHERE id = ?').get(Number(req.params.id));
  if (!slot) return res.status(404).json({ error: 'Slot not found.' });
  if (slot.user_id !== req.user.id) return res.status(403).json({ error: 'Not authorized.' });

  const { is_active, day_of_week, start_time, end_time, campus_spot } = req.body || {};
  db.prepare(
    `UPDATE availability_slots
     SET is_active = COALESCE(?, is_active),
         day_of_week = COALESCE(?, day_of_week),
         start_time = COALESCE(?, start_time),
         end_time = COALESCE(?, end_time),
         campus_spot = COALESCE(?, campus_spot)
     WHERE id = ?`
  ).run(
    typeof is_active === 'boolean' ? (is_active ? 1 : 0) : null,
    day_of_week ?? null,
    start_time ?? null,
    end_time ?? null,
    campus_spot ?? null,
    slot.id
  );

  res.json({ slot: db.prepare('SELECT * FROM availability_slots WHERE id = ?').get(slot.id) });
});

router.delete('/api/availability/:id', requireAuth, (req, res) => {
  const slot = db.prepare('SELECT * FROM availability_slots WHERE id = ?').get(Number(req.params.id));
  if (!slot) return res.status(404).json({ error: 'Slot not found.' });
  if (slot.user_id !== req.user.id) return res.status(403).json({ error: 'Not authorized.' });
  db.prepare('DELETE FROM availability_slots WHERE id = ?').run(slot.id);
  res.json({ ok: true });
});

// Appointments (conflict-checked scheduling for pickups, returns, skills, SOS)
router.get('/api/appointments', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT a.*,
              org.name AS organizer_name, org.initials AS organizer_initials,
              part.name AS participant_name, part.initials AS participant_initials
       FROM appointments a
       JOIN users org ON org.id = a.organizer_id
       JOIN users part ON part.id = a.participant_id
       WHERE a.organizer_id = ? OR a.participant_id = ?
       ORDER BY a.scheduled_date ASC, a.start_time ASC`
    )
    .all(req.user.id, req.user.id);

  // Also return peer list for booking dropdown
  const peers = db
    .prepare("SELECT id, name, initials, major, campus_zone FROM users WHERE id != ? AND status = 'active' AND role = 'student'")
    .all(req.user.id);

  res.json({ appointments: rows, peers });
});

router.post('/api/appointments', requireAuth, (req, res) => {
  const { request_id = null, participant_id, kind = 'skill', title, scheduled_date, start_time, end_time, location, notes = '' } =
    req.body || {};

  const pid = Number(participant_id);
  if (!pid || !title?.trim() || !scheduled_date || !start_time || !end_time || !location?.trim()) {
    return res.status(400).json({ error: 'Participant, title, date, start/end times, and location are required.' });
  }
  if (pid === req.user.id) {
    return res.status(400).json({ error: 'Choose another SIT classmate as participant.' });
  }
  if (start_time >= end_time) {
    return res.status(400).json({ error: 'End time must be after start time.' });
  }

  const conflict = findConflictingBooking([req.user.id, pid], scheduled_date, start_time, end_time);
  if (conflict) {
    return res.status(409).json({
      error: `Time conflict with confirmed booking "${conflict.title}" (${conflict.start_time}–${conflict.end_time}).`,
    });
  }

  const info = db
    .prepare(
      `INSERT INTO appointments
       (request_id, organizer_id, participant_id, kind, title, scheduled_date, start_time, end_time, location, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?)`
    )
    .run(request_id, req.user.id, pid, kind, title.trim(), scheduled_date, start_time, end_time, location.trim(), notes.trim());

  notifyUser({
    userId: pid,
    category: 'schedule',
    title: 'New campus meetup scheduled',
    body: `${req.user.name} scheduled "${title.trim()}" on ${scheduled_date} (${start_time}–${end_time}) at ${location.trim()}.`,
    link: '/calendar',
  });

  const created = db
    .prepare(
      `SELECT a.*, org.name AS organizer_name, org.initials AS organizer_initials,
              part.name AS participant_name, part.initials AS participant_initials
       FROM appointments a
       JOIN users org ON org.id = a.organizer_id
       JOIN users part ON part.id = a.participant_id
       WHERE a.id = ?`
    )
    .get(info.lastInsertRowid);

  res.status(201).json({ appointment: created });
});

router.patch('/api/appointments/:id', requireAuth, (req, res) => {
  const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(Number(req.params.id));
  if (!appt) return res.status(404).json({ error: 'Appointment not found.' });
  if (appt.organizer_id !== req.user.id && appt.participant_id !== req.user.id) {
    return res.status(403).json({ error: 'Not authorized to modify this appointment.' });
  }

  const { status, scheduled_date, start_time, end_time, location } = req.body || {};
  const nextDate = scheduled_date || appt.scheduled_date;
  const nextStart = start_time || appt.start_time;
  const nextEnd = end_time || appt.end_time;
  const nextLoc = location ? location.trim() : appt.location;
  const nextStatus = status || appt.status;

  if (nextStart >= nextEnd) {
    return res.status(400).json({ error: 'End time must be after start time.' });
  }

  if (nextStatus === 'CONFIRMED') {
    const conflict = findConflictingBooking(
      [appt.organizer_id, appt.participant_id],
      nextDate,
      nextStart,
      nextEnd,
      appt.id
    );
    if (conflict) {
      return res.status(409).json({
        error: `Time conflict with "${conflict.title}" (${conflict.start_time}–${conflict.end_time}).`,
      });
    }
  }

  db.prepare(
    `UPDATE appointments
     SET status = ?, scheduled_date = ?, start_time = ?, end_time = ?, location = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(nextStatus, nextDate, nextStart, nextEnd, nextLoc, appt.id);

  const otherId = appt.organizer_id === req.user.id ? appt.participant_id : appt.organizer_id;
  notifyUser({
    userId: otherId,
    category: 'schedule',
    title:
      nextStatus === 'CANCELLED'
        ? 'Campus meetup cancelled'
        : scheduled_date || start_time
        ? 'Campus meetup rescheduled'
        : 'Campus meetup updated',
    body: `${appt.title} · ${nextDate} (${nextStart}–${nextEnd}) at ${nextLoc} [${nextStatus}]`,
    link: '/calendar',
  });

  res.json({ appointment: db.prepare('SELECT * FROM appointments WHERE id = ?').get(appt.id) });
});

export default router;
