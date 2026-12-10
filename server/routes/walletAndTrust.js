import express from 'express';
import { db } from '../db.js';
import { CREDIT_RULES } from '../config/credits.js';
import { requireAuth } from '../middleware/auth.js';
import { getWalletSummary } from '../services/ledger.js';
import { getUserReliability, getUserBadges } from '../services/trust.js';

const router = express.Router();

// FEATURE 5: Wallet & Double-Entry Ledger
router.get('/api/wallet', requireAuth, (req, res) => {
  const wallet = getWalletSummary(req.user.id);
  res.json({
    ...wallet,
    rules: CREDIT_RULES,
  });
});

// FEATURE 6: Reliability Score & Verified Subject Badges
router.get('/api/trust/me', requireAuth, (req, res) => {
  res.json({
    reliability: getUserReliability(req.user.id),
    badges: getUserBadges(req.user.id),
  });
});

router.get('/api/trust/user/:id', (req, res) => {
  const userId = Number(req.params.id);
  const exists = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!exists) return res.status(404).json({ error: 'Student not found.' });
  res.json({
    reliability: getUserReliability(userId),
    badges: getUserBadges(userId),
  });
});

// FEATURE 8: Persistent Notification Centre
router.get('/api/notifications', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, category, title, body, link, is_read, created_at
       FROM notifications
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 40`
    )
    .all(req.user.id);
  const unreadCount = rows.filter((n) => !n.is_read).length;
  res.json({ notifications: rows, unreadCount });
});

router.patch('/api/notifications/:id/read', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, req.user.id);
  res.json({ ok: true });
});

router.post('/api/notifications/read-all', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

// FEATURE 9: Transparent Rule-Based Smart Discovery & Matching
router.get('/api/discover/recommendations', requireAuth, (req, res) => {
  let wanted = [];
  let interests = [];
  try {
    wanted = JSON.parse(req.user.wanted_skills || '[]');
  } catch {
    wanted = [];
  }
  try {
    interests = JSON.parse(req.user.subject_interests || '[]');
  } catch {
    interests = [];
  }

  const dismissedRows = db
    .prepare('SELECT target_key FROM recommendation_dismissals WHERE user_id = ?')
    .all(req.user.id);
  const dismissed = new Set(dismissedRows.map((d) => d.target_key));

  const userReliability = getUserReliability(req.user.id).scorePercent;

  // 1. Skills you might want to learn (matched against wanted_skills / subject_interests)
  const skillRows = db
    .prepare(
      `SELECT l.*, u.name AS owner_name, u.initials AS owner_initials, u.major AS owner_major
       FROM listings l
       JOIN users u ON u.id = l.owner_id
       WHERE l.type = 'skill' AND l.status = 'available' AND l.owner_id != ? AND u.status = 'active'`
    )
    .all(req.user.id);

  const skillMatches = skillRows
    .map((s) => {
      const targetKey = `listing_${s.id}`;
      if (dismissed.has(targetKey)) return null;

      const haystack = `${s.title} ${s.category} ${s.topics || ''} ${s.description}`.toLowerCase();
      const matchedWanted = wanted.filter((w) => haystack.includes(String(w).toLowerCase()));
      const matchedInterest = interests.filter((i) => haystack.includes(String(i).toLowerCase()));
      const hasZone = s.pickup_zone.toLowerCase().includes((req.user.campus_zone || '').toLowerCase());

      let score = matchedWanted.length * 4 + matchedInterest.length * 2 + (hasZone ? 1 : 0);
      if (score === 0) score = 1; // baseline available peer match

      const reasonParts = [];
      if (matchedWanted.length) reasonParts.push(`Matches your wanted skill: ${matchedWanted[0]}`);
      else if (matchedInterest.length) reasonParts.push(`Matches your interest in ${matchedInterest[0]}`);
      else reasonParts.push(`Available ${s.category} session (${s.availability_note || 'flexible'})`);
      if (hasZone) reasonParts.push(`near ${req.user.campus_zone}`);

      return {
        targetKey,
        score,
        reason: reasonParts.join(' · '),
        listing: {
          ...s,
          topics: (() => {
            try {
              return JSON.parse(s.topics || '[]');
            } catch {
              return [];
            }
          })(),
        },
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  // 2. Resources you may need (only available + eligible by reliability score!)
  const resourceRows = db
    .prepare(
      `SELECT l.*, u.name AS owner_name, u.initials AS owner_initials, u.major AS owner_major
       FROM listings l
       JOIN users u ON u.id = l.owner_id
       WHERE l.type = 'resource' AND l.status = 'available' AND l.owner_id != ? AND u.status = 'active'`
    )
    .all(req.user.id);

  const resourceMatches = resourceRows
    .map((r) => {
      const targetKey = `listing_${r.id}`;
      if (dismissed.has(targetKey)) return null;
      if ((Number(r.min_reliability) || 0) > userReliability) return null; // Never recommend ineligible items

      const haystack = `${r.title} ${r.category} ${r.description}`.toLowerCase();
      const matchedInterest = interests.filter((i) => haystack.includes(String(i).toLowerCase()));
      const hasZone = r.pickup_zone.toLowerCase().includes((req.user.campus_zone || '').toLowerCase());
      const score = matchedInterest.length * 3 + (hasZone ? 2 : 1);

      const reasonParts = [];
      if (matchedInterest.length) reasonParts.push(`Relevant to ${matchedInterest[0]}`);
      else reasonParts.push(`Available ${r.category} item`);
      if (hasZone) reasonParts.push(`pickup at ${req.user.campus_zone}`);

      return {
        targetKey,
        score,
        reason: reasonParts.join(' · '),
        listing: r,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  // 3. Tutors available for your subjects (verified badges + availability slots)
  const tutorRows = db
    .prepare(
      `SELECT u.id, u.name, u.initials, u.major, u.grad_year, u.campus_zone,
              COUNT(sb.id) AS badge_count
       FROM users u
       LEFT JOIN subject_badges sb ON sb.user_id = u.id AND sb.earned_at IS NOT NULL
       WHERE u.id != ? AND u.status = 'active' AND u.role = 'student'
       GROUP BY u.id`
    )
    .all(req.user.id);

  const tutorMatches = tutorRows
    .map((t) => {
      const targetKey = `tutor_${t.id}`;
      if (dismissed.has(targetKey)) return null;

      const badges = db
        .prepare('SELECT badge_name, topic, resolved_count FROM subject_badges WHERE user_id = ? AND earned_at IS NOT NULL')
        .all(t.id);
      const offeredSkills = db
        .prepare("SELECT id, title, category FROM listings WHERE owner_id = ? AND type = 'skill' AND status = 'available'")
        .all(t.id);
      const slotsCount = db
        .prepare('SELECT COUNT(*) AS count FROM availability_slots WHERE user_id = ? AND is_active = 1')
        .get(t.id).count;

      if (offeredSkills.length === 0 && badges.length === 0) return null;

      const rel = getUserReliability(t.id);
      const reason = badges.length
        ? `Verified ${badges[0].badge_name} · ${slotsCount} weekly slot${slotsCount === 1 ? '' : 's'}`
        : `Offers ${offeredSkills[0]?.category} · ${slotsCount} weekly slot${slotsCount === 1 ? '' : 's'}`;

      return {
        targetKey,
        score: badges.length * 4 + offeredSkills.length * 2 + (slotsCount > 0 ? 1 : 0),
        reason,
        tutor: {
          ...t,
          badges,
          offeredSkills,
          reliability: rel.scorePercent,
        },
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  res.json({
    skills: skillMatches,
    resources: resourceMatches,
    tutors: tutorMatches,
  });
});

router.post('/api/discover/dismiss', requireAuth, (req, res) => {
  const targetKey = String(req.body?.targetKey || '').trim();
  if (!targetKey) return res.status(400).json({ error: 'targetKey is required.' });
  db.prepare('INSERT OR IGNORE INTO recommendation_dismissals (user_id, target_key) VALUES (?, ?)').run(
    req.user.id,
    targetKey
  );
  res.json({ ok: true });
});

// FEATURE 11: Campus Impact Dashboard (100% real database aggregates)
router.get('/api/impact', (_req, res) => {
  const totalResourcesShared = db
    .prepare("SELECT COUNT(*) AS count FROM listings WHERE type = 'resource' AND status != 'paused'")
    .get().count;

  const totalSkillListings = db
    .prepare("SELECT COUNT(*) AS count FROM listings WHERE type = 'skill' AND status != 'paused'")
    .get().count;

  const activeBorrows = db
    .prepare(
      `SELECT COUNT(*) AS count FROM requests r
       JOIN listings l ON l.id = r.listing_id
       WHERE l.type = 'resource' AND r.gear_state IN ('ESCROWED', 'CHECKED_OUT', 'OVERDUE')`
    )
    .get().count;

  const completedBorrows = db
    .prepare(
      `SELECT COUNT(*) AS count FROM requests r
       JOIN listings l ON l.id = r.listing_id
       WHERE l.type = 'resource' AND r.gear_state = 'RETURNED'`
    )
    .get().count;

  const completedSkillExchanges = db
    .prepare(
      `SELECT COUNT(*) AS count FROM requests r
       JOIN listings l ON l.id = r.listing_id
       WHERE l.type = 'skill' AND r.status = 'completed'`
    )
    .get().count;

  const sosResolved = db
    .prepare("SELECT COUNT(*) AS count FROM sos_tickets WHERE status = 'RESOLVED'")
    .get().count;

  const sosActive = db
    .prepare("SELECT COUNT(*) AS count FROM sos_tickets WHERE status IN ('OPEN', 'CLAIMED', 'IN_PROGRESS')")
    .get().count;

  // Distinct students helped across completed resource borrows, completed skill sessions, and resolved SOS tickets
  const helpedRows = db
    .prepare(
      `SELECT DISTINCT requester_id AS uid FROM requests WHERE status = 'completed'
       UNION
       SELECT DISTINCT requester_id AS uid FROM sos_tickets WHERE status = 'RESOLVED'`
    )
    .all();

  const activeParticipants = db
    .prepare(
      `SELECT COUNT(DISTINCT uid) AS count FROM (
         SELECT owner_id AS uid FROM listings WHERE status != 'paused'
         UNION SELECT requester_id AS uid FROM requests
         UNION SELECT requester_id AS uid FROM sos_tickets
         UNION SELECT tutor_id AS uid FROM sos_tickets WHERE tutor_id IS NOT NULL
       )`
    )
    .get().count;

  const resourceCategoryBreakdown = db
    .prepare(
      `SELECT category, COUNT(*) AS count
       FROM listings
       WHERE type = 'resource' AND status != 'paused'
       GROUP BY category
       ORDER BY count DESC`
    )
    .all();

  const skillCategoryBreakdown = db
    .prepare(
      `SELECT category, COUNT(*) AS count
       FROM listings
       WHERE type = 'skill' AND status != 'paused'
       GROUP BY category
       ORDER BY count DESC`
    )
    .all();

  const sosBySubject = db
    .prepare(
      `SELECT subject, COUNT(*) AS total,
              SUM(CASE WHEN status = 'RESOLVED' THEN 1 ELSE 0 END) AS resolved
       FROM sos_tickets
       GROUP BY subject
       ORDER BY total DESC`
    )
    .all();

  // Monthly activity over recent months using actual DB timestamps
  const monthlyActivity = db
    .prepare(
      `SELECT month, SUM(exchanges) AS exchanges, SUM(sos) AS sos FROM (
         SELECT strftime('%Y-%m', created_at) AS month, 1 AS exchanges, 0 AS sos FROM requests
         UNION ALL
         SELECT strftime('%Y-%m', created_at) AS month, 0 AS exchanges, 1 AS sos FROM sos_tickets
       )
       WHERE month IS NOT NULL
       GROUP BY month
       ORDER BY month ASC
       LIMIT 6`
    )
    .all();

  res.json({
    metrics: {
      totalResourcesShared,
      totalSkillListings,
      activeBorrows,
      completedBorrows,
      completedSkillExchanges,
      sosResolved,
      sosActive,
      studentsHelped: helpedRows.length,
      activeParticipants,
    },
    charts: {
      resourceCategoryBreakdown,
      skillCategoryBreakdown,
      sosBySubject,
      monthlyActivity,
    },
  });
});

export default router;
