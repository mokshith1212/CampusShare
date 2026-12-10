import { db } from '../db.js';

/**
 * Inserts a persistent in-app notification, silently deduplicating if dedupeKey already exists.
 */
export function notifyUser({ userId, category, title, body, link = '/dashboard', dedupeKey = null }) {
  if (!userId || !title || !body) return null;
  if (dedupeKey) {
    const res = db
      .prepare(
        `INSERT OR IGNORE INTO notifications (user_id, category, title, body, link, dedupe_key)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(userId, category, title, body, link, dedupeKey);
    return res.changes > 0 ? res.lastInsertRowid : null;
  }
  const res = db
    .prepare(
      `INSERT INTO notifications (user_id, category, title, body, link)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(userId, category, title, body, link);
  return res.lastInsertRowid;
}

/**
 * Backend scheduled job: transitions overdue gear, issues due-soon reminders,
 * expires timed-out SOS sprints, and sends upcoming appointment reminders.
 */
export function runScheduledChecks() {
  const nowIso = new Date().toISOString();

  // 1. Mark CHECKED_OUT gear past due_at as OVERDUE (without auto-penalizing or assuming damage)
  const overdueRows = db
    .prepare(
      `SELECT r.id, r.requester_id, r.owner_id, r.handoff_code, l.title AS listing_title
       FROM requests r
       JOIN listings l ON l.id = r.listing_id
       WHERE r.gear_state = 'CHECKED_OUT' AND r.due_at IS NOT NULL AND datetime(r.due_at) < datetime('now')`
    )
    .all();

  for (const row of overdueRows) {
    db.prepare("UPDATE requests SET gear_state = 'OVERDUE', updated_at = datetime('now') WHERE id = ?").run(row.id);
    notifyUser({
      userId: row.requester_id,
      category: 'exchange',
      title: `Return overdue (${row.handoff_code})`,
      body: `${row.listing_title} is past its scheduled return time. Please coordinate return or request an extension.`,
      link: '/exchanges',
      dedupeKey: `overdue_req_${row.id}_borrower`,
    });
    notifyUser({
      userId: row.owner_id,
      category: 'exchange',
      title: `Item overdue (${row.handoff_code})`,
      body: `${row.listing_title} has passed its due date. You can message the borrower or approve an extension.`,
      link: '/exchanges',
      dedupeKey: `overdue_req_${row.id}_owner`,
    });
  }

  // 2. Due-soon reminders (within 24 hours of due_at)
  const dueSoonRows = db
    .prepare(
      `SELECT r.id, r.requester_id, r.handoff_code, r.handoff_spot, l.title AS listing_title
       FROM requests r
       JOIN listings l ON l.id = r.listing_id
       WHERE r.gear_state = 'CHECKED_OUT'
         AND r.due_at IS NOT NULL
         AND datetime(r.due_at) > datetime('now')
         AND datetime(r.due_at) <= datetime('now', '+24 hours')`
    )
    .all();

  for (const row of dueSoonRows) {
    notifyUser({
      userId: row.requester_id,
      category: 'exchange',
      title: `Return due within 24h (${row.handoff_code})`,
      body: `Reminder: ${row.listing_title} is due back at ${row.handoff_spot}.`,
      link: '/exchanges',
      dedupeKey: `duesoon_req_${row.id}`,
    });
  }

  // 3. Expire IN_PROGRESS SOS sprints past sprint_ends_at + 10 min grace without mutual resolution
  const expiredSprints = db
    .prepare(
      `SELECT id, requester_id, tutor_id, title
       FROM sos_tickets
       WHERE status = 'IN_PROGRESS'
         AND sprint_ends_at IS NOT NULL
         AND datetime(sprint_ends_at, '+10 minutes') < datetime(?)`
    )
    .all(nowIso);

  for (const s of expiredSprints) {
    db.prepare("UPDATE sos_tickets SET status = 'EXPIRED', updated_at = datetime('now') WHERE id = ? AND status = 'IN_PROGRESS'").run(s.id);
    notifyUser({
      userId: s.requester_id,
      category: 'sos',
      title: 'SOS sprint expired without completion',
      body: `"${s.title}" reached the end of its window without resolution confirmation.`,
      link: `/sos/${s.id}`,
      dedupeKey: `sos_expired_${s.id}_req`,
    });
    if (s.tutor_id) {
      notifyUser({
        userId: s.tutor_id,
        category: 'sos',
        title: 'SOS sprint window closed',
        body: `"${s.title}" expired without mutual resolution.`,
        link: `/sos/${s.id}`,
        dedupeKey: `sos_expired_${s.id}_tut`,
      });
    }
  }

  // 4. Upcoming appointment reminders (scheduled for today or tomorrow)
  const todayStr = new Date().toISOString().slice(0, 10);
  const tomorrowStr = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const upcomingAppts = db
    .prepare(
      `SELECT id, organizer_id, participant_id, title, scheduled_date, start_time, location
       FROM appointments
       WHERE status = 'CONFIRMED' AND scheduled_date IN (?, ?)`
    )
    .all(todayStr, tomorrowStr);

  for (const a of upcomingAppts) {
    const body = `${a.title} on ${a.scheduled_date} at ${a.start_time} (${a.location}).`;
    notifyUser({
      userId: a.organizer_id,
      category: 'schedule',
      title: 'Upcoming campus appointment',
      body,
      link: '/calendar',
      dedupeKey: `appt_rem_${a.id}_${a.organizer_id}_${a.scheduled_date}`,
    });
    notifyUser({
      userId: a.participant_id,
      category: 'schedule',
      title: 'Upcoming campus appointment',
      body,
      link: '/calendar',
      dedupeKey: `appt_rem_${a.id}_${a.participant_id}_${a.scheduled_date}`,
    });
  }
}
