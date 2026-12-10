import { db } from '../db.js';
import { CREDIT_RULES } from '../config/credits.js';
import { notifyUser } from './notifications.js';

export const TRACKED_TOPICS = [
  'Data Structures',
  'Java Programming',
  'Web Development',
  'Database Management Systems',
  'Operating Systems',
  'Python Programming',
  'C Programming',
  'Computer Networks',
];

/**
 * Calculates a student's transparent Return Reliability Score from eligible completed resource returns.
 * Excludes cancelled requests, declined requests, and active/unsettled disputes.
 * Approved extensions do not penalize the borrower.
 */
export function getUserReliability(userId) {
  const rows = db
    .prepare(
      `SELECT r.id, r.due_at, r.returned_at, r.gear_state, r.extension_approved
       FROM requests r
       JOIN listings l ON l.id = r.listing_id
       WHERE r.requester_id = ?
         AND l.type = 'resource'
         AND r.gear_state IN ('RETURNED', 'OVERDUE')
         AND NOT EXISTS (
           SELECT 1 FROM disputes d
           WHERE d.reference_type = 'exchange' AND d.reference_id = r.id
             AND d.status IN ('OPEN', 'UNDER_REVIEW', 'AWAITING_INFORMATION')
         )`
    )
    .all(userId);

  let onTimeReturns = 0;
  let overdueReturns = 0;

  for (const r of rows) {
    if (r.gear_state === 'OVERDUE' && !r.extension_approved) {
      overdueReturns++;
      continue;
    }
    if (r.due_at && r.returned_at && !r.extension_approved) {
      const due = new Date(r.due_at.includes('T') ? r.due_at : `${r.due_at.replace(' ', 'T')}Z`).getTime();
      const ret = new Date(r.returned_at.includes('T') ? r.returned_at : `${r.returned_at.replace(' ', 'T')}Z`).getTime();
      if (!Number.isNaN(due) && !Number.isNaN(ret) && ret > due) {
        overdueReturns++;
        continue;
      }
    }
    onTimeReturns++;
  }

  const totalEligible = onTimeReturns + overdueReturns;
  // Students with zero completed borrows start at 100% clean standing until a late return occurs
  const scorePercent = totalEligible === 0 ? 100 : Math.round((onTimeReturns / totalEligible) * 100);

  return {
    onTimeReturns,
    overdueReturns,
    totalEligible,
    scorePercent,
  };
}

/**
 * Syncs subject badges based on verified resolved SOS sessions under a topic.
 * Awards `<Topic> Helper` once resolvedCount >= 3 without duplicating.
 */
export function syncTopicBadge(tutorId, topic) {
  if (!tutorId || !topic) return null;

  const count = db
    .prepare(
      `SELECT COUNT(*) AS count FROM sos_tickets
       WHERE tutor_id = ? AND subject = ? AND status = 'RESOLVED' AND requester_confirmed = 1`
    )
    .get(tutorId, topic).count;

  const badgeName = `${topic} Helper`;
  const existing = db
    .prepare('SELECT * FROM subject_badges WHERE user_id = ? AND topic = ?')
    .get(tutorId, topic);

  const earnedNow = count >= CREDIT_RULES.BADGE_MIN_SESSIONS;

  if (!existing) {
    db.prepare(
      `INSERT INTO subject_badges (user_id, topic, badge_name, resolved_count, earned_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(tutorId, topic, badgeName, count, earnedNow ? new Date().toISOString() : null);

    if (earnedNow) {
      notifyUser({
        userId: tutorId,
        category: 'wallet',
        title: `Verified Badge Earned: ${badgeName}`,
        body: `You resolved ${count} verified SOS sprints in ${topic}.`,
        link: '/profile',
        dedupeKey: `badge_${tutorId}_${topic}`,
      });
    }
  } else {
    const earnedAt = existing.earned_at || (earnedNow ? new Date().toISOString() : null);
    db.prepare(
      'UPDATE subject_badges SET resolved_count = ?, earned_at = ? WHERE id = ?'
    ).run(count, earnedAt, existing.id);

    if (!existing.earned_at && earnedNow) {
      notifyUser({
        userId: tutorId,
        category: 'wallet',
        title: `Verified Badge Earned: ${badgeName}`,
        body: `You resolved ${count} verified SOS sprints in ${topic}.`,
        link: '/profile',
        dedupeKey: `badge_${tutorId}_${topic}`,
      });
    }
  }

  return db.prepare('SELECT * FROM subject_badges WHERE user_id = ? AND topic = ?').get(tutorId, topic);
}

export function getUserBadges(userId) {
  const earnedRows = db
    .prepare('SELECT * FROM subject_badges WHERE user_id = ? ORDER BY resolved_count DESC, topic ASC')
    .all(userId);

  const byTopic = new Map(earnedRows.map((r) => [r.topic, r]));
  const all = TRACKED_TOPICS.map((topic) => {
    const row = byTopic.get(topic);
    return {
      topic,
      badge_name: `${topic} Helper`,
      resolved_count: row ? row.resolved_count : 0,
      earned: Boolean(row?.earned_at),
      earned_at: row?.earned_at || null,
      threshold: CREDIT_RULES.BADGE_MIN_SESSIONS,
    };
  });

  // Include any custom topic badges earned outside TRACKED_TOPICS
  for (const row of earnedRows) {
    if (!TRACKED_TOPICS.includes(row.topic)) {
      all.push({
        topic: row.topic,
        badge_name: row.badge_name,
        resolved_count: row.resolved_count,
        earned: Boolean(row.earned_at),
        earned_at: row.earned_at,
        threshold: CREDIT_RULES.BADGE_MIN_SESSIONS,
      });
    }
  }

  return all;
}
