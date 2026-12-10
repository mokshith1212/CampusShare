import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { db, hashPassword, verifyPassword } from './db.js';
import { getAuthUser, requireAuth } from './middleware/auth.js';
import { ensureWallet } from './services/ledger.js';
import { runScheduledChecks } from './services/notifications.js';
import { getUserReliability } from './services/trust.js';
import exchangesRouter from './routes/exchanges.js';
import sosRouter from './routes/sos.js';
import walletAndTrustRouter from './routes/walletAndTrust.js';
import scheduleRouter from './routes/schedule.js';
import disputesAndAdminRouter from './routes/disputesAndAdmin.js';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

function serializeListing(row, currentUserId) {
  let topics = [];
  if (row.topics) {
    try {
      topics = JSON.parse(row.topics);
    } catch {
      topics = [];
    }
  }
  let isBookmarked = false;
  if (currentUserId) {
    const bm = db
      .prepare('SELECT 1 FROM bookmarks WHERE user_id = ? AND listing_id = ?')
      .get(currentUserId, row.id);
    isBookmarked = Boolean(bm);
  }
  return {
    id: row.id,
    owner_id: row.owner_id,
    owner_name: row.owner_name,
    owner_initials: row.owner_initials,
    owner_major: row.owner_show_major === 0 ? 'SIT Student' : row.owner_major,
    owner_grad_year: row.owner_show_major === 0 ? '' : row.owner_grad_year,
    owner_verified: Boolean(row.owner_verified),
    type: row.type,
    title: row.title,
    category: row.category,
    description: row.description,
    status: row.status,
    pickup_zone: row.pickup_zone,
    zone_code: row.zone_code,
    condition: row.condition,
    loan_days: row.loan_days,
    image_url: row.image_url,
    care_notes: row.care_notes,
    credit_cost: Number(row.credit_cost ?? 15),
    min_reliability: Number(row.min_reliability ?? 0),
    session_minutes: row.session_minutes,
    format: row.format,
    level: row.level,
    topics,
    availability_note: row.availability_note,
    created_at: row.created_at,
    is_bookmarked: isBookmarked,
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/stats', (_req, res) => {
  const activeResources = db
    .prepare("SELECT COUNT(*) AS count FROM listings WHERE type = 'resource' AND status != 'paused'")
    .get().count;
  const activeSkills = db
    .prepare("SELECT COUNT(*) AS count FROM listings WHERE type = 'skill' AND status != 'paused'")
    .get().count;
  const completedExchanges = db
    .prepare("SELECT COUNT(*) AS count FROM requests WHERE status IN ('confirmed', 'completed')")
    .get().count;
  const zonesCount = db
    .prepare('SELECT COUNT(DISTINCT zone_code) AS count FROM listings')
    .get().count;

  res.json({
    activeResources,
    activeSkills,
    completedExchanges,
    zonesCount,
  });
});

// Auth routes (demo switcher only returns ordinary student demo accounts, never admin)
app.get('/api/users/demo-list', (_req, res) => {
  const users = db
    .prepare(
      "SELECT id, name, email, initials, major, grad_year, campus_zone FROM users WHERE role = 'student' AND status = 'active' ORDER BY id ASC LIMIT 5"
    )
    .all();
  res.json({ users });
});

app.get('/api/auth/me', (req, res) => {
  const user = getAuthUser(req);
  res.json({ user });
});

app.post('/api/auth/demo', (req, res) => {
  const { userId } = req.body || {};
  const targetId = Number(userId) || 1;
  const user = db
    .prepare(
      `SELECT id, name, email, initials, major, grad_year, bio, campus_zone, verified_edu, email_alerts, show_major,
              role, status, wanted_skills, subject_interests
       FROM users WHERE id = ? AND role = 'student' AND status = 'active'`
    )
    .get(targetId);
  if (!user) return res.status(404).json({ error: 'Demo student not found' });

  ensureWallet(user.id);
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, user.id);
  res.json({ token, user });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }
  const userRow = db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(email.trim());
  if (!userRow || !verifyPassword(password, userRow.password_hash)) {
    return res.status(401).json({ error: 'Invalid campus email or password.' });
  }
  if (userRow.status === 'suspended') {
    return res.status(403).json({ error: 'Your account is restricted. Contact an SIT moderator.' });
  }
  ensureWallet(userRow.id);
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, userRow.id);
  const { password_hash: _ph, ...user } = userRow;
  res.json({ token, user });
});

app.post('/api/auth/register', (req, res) => {
  const { name, email, password, major, grad_year, campus_zone } = req.body || {};
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, campus email, and password are required.' });
  }
  if (!email.toLowerCase().trim().endsWith('.edu')) {
    return res.status(400).json({ error: 'Please use a valid .edu campus email address.' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email.trim());
  if (existing) {
    return res.status(409).json({ error: 'An account with this .edu email already exists.' });
  }
  const parts = name.trim().split(/\s+/);
  const initials = ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase();
  const passwordHash = hashPassword(password);

  const info = db
    .prepare(
      `INSERT INTO users (name, email, password_hash, initials, major, grad_year, campus_zone, verified_edu, role, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'student', 'active')`
    )
    .run(
      name.trim(),
      email.trim().toLowerCase(),
      passwordHash,
      initials,
      (major || 'Computer Science & Engineering').trim(),
      (grad_year || '2nd Year · B.E.').trim(),
      (campus_zone || 'SIT Central Library').trim()
    );

  const user = db
    .prepare(
      `SELECT id, name, email, initials, major, grad_year, bio, campus_zone, verified_edu, email_alerts, show_major,
              role, status, wanted_skills, subject_interests
       FROM users WHERE id = ?`
    )
    .get(info.lastInsertRowid);

  // One-time initial 100 Campus Credits allocation
  ensureWallet(user.id);

  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, user.id);
  res.status(201).json({ token, user });
});

app.post('/api/auth/logout', (req, res) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  res.json({ ok: true });
});

app.patch('/api/users/me', requireAuth, (req, res) => {
  const { name, major, grad_year, bio, campus_zone, email_alerts, show_major, wanted_skills, subject_interests } =
    req.body || {};
  db.prepare(
    `UPDATE users
     SET name = COALESCE(?, name),
         major = COALESCE(?, major),
         grad_year = COALESCE(?, grad_year),
         bio = COALESCE(?, bio),
         campus_zone = COALESCE(?, campus_zone),
         email_alerts = COALESCE(?, email_alerts),
         show_major = COALESCE(?, show_major),
         wanted_skills = COALESCE(?, wanted_skills),
         subject_interests = COALESCE(?, subject_interests)
     WHERE id = ?`
  ).run(
    name ?? null,
    major ?? null,
    grad_year ?? null,
    bio ?? null,
    campus_zone ?? null,
    typeof email_alerts === 'boolean' ? (email_alerts ? 1 : 0) : null,
    typeof show_major === 'boolean' ? (show_major ? 1 : 0) : null,
    Array.isArray(wanted_skills) ? JSON.stringify(wanted_skills) : null,
    Array.isArray(subject_interests) ? JSON.stringify(subject_interests) : null,
    req.user.id
  );

  const updated = db
    .prepare(
      `SELECT id, name, email, initials, major, grad_year, bio, campus_zone, verified_edu, email_alerts, show_major,
              role, status, wanted_skills, subject_interests
       FROM users WHERE id = ?`
    )
    .get(req.user.id);
  res.json({ user: updated });
});

// Listings routes
app.get('/api/listings', (req, res) => {
  const user = getAuthUser(req);
  const { type, category, q, zone, status, sort, owner_id, level, limit } = req.query;

  const clauses = [];
  const params = [];

  if (type && (type === 'resource' || type === 'skill')) {
    clauses.push('l.type = ?');
    params.push(type);
  }
  if (category && category !== 'All') {
    clauses.push('l.category = ?');
    params.push(category);
  }
  if (level && level !== 'All') {
    clauses.push('l.level = ?');
    params.push(level);
  }
  if (zone && zone !== 'All') {
    clauses.push('l.pickup_zone LIKE ?');
    params.push(`%${zone}%`);
  }
  if (status && status !== 'all') {
    clauses.push('l.status = ?');
    params.push(status);
  } else if (!owner_id) {
    clauses.push("l.status != 'paused'");
  }
  if (owner_id) {
    clauses.push('l.owner_id = ?');
    params.push(Number(owner_id));
  }
  if (q && String(q).trim()) {
    const term = `%${String(q).trim()}%`;
    clauses.push('(l.title LIKE ? OR l.description LIKE ? OR l.category LIKE ? OR l.topics LIKE ? OR u.name LIKE ?)');
    params.push(term, term, term, term, term);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const orderBy =
    sort === 'title'
      ? 'ORDER BY l.title ASC'
      : sort === 'available'
      ? "ORDER BY CASE WHEN l.status = 'available' THEN 0 ELSE 1 END, l.id DESC"
      : 'ORDER BY l.id DESC';
  const limitClause = limit ? `LIMIT ${Math.min(Number(limit) || 24, 60)}` : '';

  const rows = db
    .prepare(
      `SELECT l.*, u.name AS owner_name, u.initials AS owner_initials, u.major AS owner_major,
              u.grad_year AS owner_grad_year, u.verified_edu AS owner_verified, u.show_major AS owner_show_major
       FROM listings l
       JOIN users u ON u.id = l.owner_id
       ${where}
       ${orderBy}
       ${limitClause}`
    )
    .all(...params);

  res.json({
    listings: rows.map((r) => serializeListing(r, user?.id)),
  });
});

app.get('/api/listings/:id', (req, res) => {
  const user = getAuthUser(req);
  const row = db
    .prepare(
      `SELECT l.*, u.name AS owner_name, u.initials AS owner_initials, u.major AS owner_major,
              u.grad_year AS owner_grad_year, u.bio AS owner_bio, u.campus_zone AS owner_campus_zone,
              u.verified_edu AS owner_verified, u.show_major AS owner_show_major
       FROM listings l
       JOIN users u ON u.id = l.owner_id
       WHERE l.id = ?`
    )
    .get(Number(req.params.id));

  if (!row) {
    return res.status(404).json({ error: 'Listing not found.' });
  }

  const otherRows = db
    .prepare(
      `SELECT l.*, u.name AS owner_name, u.initials AS owner_initials, u.major AS owner_major,
              u.grad_year AS owner_grad_year, u.verified_edu AS owner_verified, u.show_major AS owner_show_major
       FROM listings l
       JOIN users u ON u.id = l.owner_id
       WHERE l.owner_id = ? AND l.id != ? AND l.status != 'paused'
       LIMIT 3`
    )
    .all(row.owner_id, row.id);

  let existingRequest = null;
  if (user) {
    existingRequest = db
      .prepare(
        `SELECT * FROM requests
         WHERE listing_id = ? AND requester_id = ? AND status IN ('pending', 'confirmed')
         ORDER BY id DESC LIMIT 1`
      )
      .get(row.id, user.id);
  }

  const ownerCompletedCount = db
    .prepare("SELECT COUNT(*) AS count FROM requests WHERE owner_id = ? AND status = 'completed'")
    .get(row.owner_id).count;

  const reviews = db
    .prepare(
      `SELECT rv.*, u.name AS reviewer_name, u.initials AS reviewer_initials, u.major AS reviewer_major
       FROM reviews rv
       JOIN users u ON u.id = rv.reviewer_id
       WHERE rv.listing_id = ? OR rv.reviewee_id = ?
       ORDER BY rv.id DESC
       LIMIT 4`
    )
    .all(row.id, row.owner_id);

  const ownerBadges = db
    .prepare('SELECT badge_name, topic, resolved_count FROM subject_badges WHERE user_id = ? AND earned_at IS NOT NULL')
    .all(row.owner_id);

  const viewerReliability = user ? getUserReliability(user.id) : null;

  res.json({
    listing: {
      ...serializeListing(row, user?.id),
      owner_bio: row.owner_bio,
      owner_campus_zone: row.owner_campus_zone,
      owner_completed_count: ownerCompletedCount,
      owner_badges: ownerBadges,
    },
    otherListings: otherRows.map((r) => serializeListing(r, user?.id)),
    existingRequest: existingRequest || null,
    reviews,
    viewerReliability,
  });
});

app.post('/api/listings', requireAuth, (req, res) => {
  const b = req.body || {};
  if (!b.type || !['resource', 'skill'].includes(b.type)) {
    return res.status(400).json({ error: 'Listing type must be resource or skill.' });
  }
  if (!b.title?.trim() || !b.category?.trim() || !b.description?.trim() || !b.pickup_zone?.trim()) {
    return res.status(400).json({ error: 'Please fill in title, category, description, and campus spot.' });
  }

  const zoneCode = (b.zone_code || b.pickup_zone.slice(0, 4).toUpperCase() + '-101').trim().toUpperCase();
  const topicsJson = Array.isArray(b.topics) ? JSON.stringify(b.topics.slice(0, 4)) : null;

  const info = db
    .prepare(
      `INSERT INTO listings (
        owner_id, type, title, category, description, status, pickup_zone, zone_code,
        condition, loan_days, image_url, care_notes, credit_cost, min_reliability,
        session_minutes, format, level, topics, availability_note
      ) VALUES (?, ?, ?, ?, ?, 'available', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user.id,
      b.type,
      b.title.trim(),
      b.category.trim(),
      b.description.trim(),
      b.pickup_zone.trim(),
      zoneCode,
      b.type === 'resource' ? b.condition || 'Gently Used' : null,
      b.type === 'resource' ? Number(b.loan_days) || 4 : null,
      b.type === 'resource' ? b.image_url || '/images/gear-arduino.jpg' : null,
      b.type === 'resource' ? b.care_notes || '' : null,
      b.type === 'resource' ? Math.max(0, Math.min(Number(b.credit_cost) || 15, 50)) : 0,
      b.type === 'resource' ? Math.max(0, Math.min(Number(b.min_reliability) || 0, 95)) : 0,
      b.type === 'skill' ? Number(b.session_minutes) || 45 : null,
      b.type === 'skill' ? b.format || 'In-person · Campus' : null,
      b.type === 'skill' ? b.level || 'All Levels' : null,
      b.type === 'skill' ? topicsJson : null,
      b.type === 'skill' ? b.availability_note || 'Flexible weekdays' : null
    );

  const created = db
    .prepare(
      `SELECT l.*, u.name AS owner_name, u.initials AS owner_initials, u.major AS owner_major,
              u.grad_year AS owner_grad_year, u.verified_edu AS owner_verified, u.show_major AS owner_show_major
       FROM listings l JOIN users u ON u.id = l.owner_id WHERE l.id = ?`
    )
    .get(info.lastInsertRowid);

  res.status(201).json({ listing: serializeListing(created, req.user.id) });
});

app.patch('/api/listings/:id', requireAuth, (req, res) => {
  const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(Number(req.params.id));
  if (!listing) return res.status(404).json({ error: 'Listing not found.' });
  if (listing.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only update your own listings.' });
  }

  const b = req.body || {};
  db.prepare(
    `UPDATE listings
     SET title = COALESCE(?, title),
         description = COALESCE(?, description),
         status = COALESCE(?, status),
         pickup_zone = COALESCE(?, pickup_zone),
         availability_note = COALESCE(?, availability_note),
         loan_days = COALESCE(?, loan_days)
     WHERE id = ?`
  ).run(
    b.title ?? null,
    b.description ?? null,
    b.status ?? null,
    b.pickup_zone ?? null,
    b.availability_note ?? null,
    b.loan_days ?? null,
    listing.id
  );

  const updated = db
    .prepare(
      `SELECT l.*, u.name AS owner_name, u.initials AS owner_initials, u.major AS owner_major,
              u.grad_year AS owner_grad_year, u.verified_edu AS owner_verified, u.show_major AS owner_show_major
       FROM listings l JOIN users u ON u.id = l.owner_id WHERE l.id = ?`
    )
    .get(listing.id);
  res.json({ listing: serializeListing(updated, req.user.id) });
});

app.delete('/api/listings/:id', requireAuth, (req, res) => {
  const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(Number(req.params.id));
  if (!listing) return res.status(404).json({ error: 'Listing not found.' });
  if (listing.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only delete your own listings.' });
  }
  db.prepare('DELETE FROM listings WHERE id = ?').run(listing.id);
  res.json({ ok: true });
});

// Bookmarks
app.get('/api/bookmarks', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT l.*, u.name AS owner_name, u.initials AS owner_initials, u.major AS owner_major,
              u.grad_year AS owner_grad_year, u.verified_edu AS owner_verified, u.show_major AS owner_show_major
       FROM bookmarks b
       JOIN listings l ON l.id = b.listing_id
       JOIN users u ON u.id = l.owner_id
       WHERE b.user_id = ?
       ORDER BY b.created_at DESC`
    )
    .all(req.user.id);
  res.json({ listings: rows.map((r) => serializeListing(r, req.user.id)) });
});

app.post('/api/bookmarks/:listingId', requireAuth, (req, res) => {
  const listingId = Number(req.params.listingId);
  const exists = db
    .prepare('SELECT 1 FROM bookmarks WHERE user_id = ? AND listing_id = ?')
    .get(req.user.id, listingId);

  if (exists) {
    db.prepare('DELETE FROM bookmarks WHERE user_id = ? AND listing_id = ?').run(req.user.id, listingId);
    res.json({ bookmarked: false });
  } else {
    db.prepare('INSERT INTO bookmarks (user_id, listing_id) VALUES (?, ?)').run(req.user.id, listingId);
    res.json({ bookmarked: true });
  }
});

// Reviews for completed exchanges
app.post('/api/reviews', requireAuth, (req, res) => {
  const { request_id, note, helpful_tag } = req.body || {};
  const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(Number(request_id));
  if (!reqRow) return res.status(404).json({ error: 'Exchange not found.' });
  if (reqRow.status !== 'completed') {
    return res.status(400).json({ error: 'Reviews can only be left after an exchange is completed.' });
  }
  if (reqRow.requester_id !== req.user.id && reqRow.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'Not authorized to review this exchange.' });
  }
  if (!note?.trim()) {
    return res.status(400).json({ error: 'Please write a short handoff note.' });
  }

  const revieweeId = reqRow.requester_id === req.user.id ? reqRow.owner_id : reqRow.requester_id;

  try {
    db.prepare(
      `INSERT INTO reviews (request_id, listing_id, reviewer_id, reviewee_id, note, helpful_tag)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(reqRow.id, reqRow.listing_id, req.user.id, revieweeId, note.trim(), (helpful_tag || 'Smooth handoff').trim());
  } catch {
    return res.status(409).json({ error: 'You already left a note for this exchange.' });
  }

  res.status(201).json({ ok: true });
});

app.get('/api/users/:id/reviews', (req, res) => {
  const reviews = db
    .prepare(
      `SELECT rv.*, u.name AS reviewer_name, u.initials AS reviewer_initials, u.major AS reviewer_major
       FROM reviews rv
       JOIN users u ON u.id = rv.reviewer_id
       WHERE rv.reviewee_id = ?
       ORDER BY rv.id DESC
       LIMIT 10`
    )
    .all(Number(req.params.id));
  res.json({ reviews });
});

// Messages on exchanges
app.get('/api/requests/:id/messages', requireAuth, (req, res) => {
  const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(Number(req.params.id));
  if (!reqRow) return res.status(404).json({ error: 'Thread not found.' });
  if (reqRow.owner_id !== req.user.id && reqRow.requester_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const messages = db
    .prepare(
      `SELECT m.*, u.name AS sender_name, u.initials AS sender_initials
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.request_id = ?
       ORDER BY m.id ASC`
    )
    .all(reqRow.id);

  res.json({ messages });
});

app.post('/api/requests/:id/messages', requireAuth, (req, res) => {
  const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(Number(req.params.id));
  if (!reqRow) return res.status(404).json({ error: 'Thread not found.' });
  if (reqRow.owner_id !== req.user.id && reqRow.requester_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const body = req.body?.body?.trim();
  if (!body) return res.status(400).json({ error: 'Message cannot be empty.' });

  const info = db
    .prepare('INSERT INTO messages (request_id, sender_id, body) VALUES (?, ?, ?)')
    .run(reqRow.id, req.user.id, body);

  db.prepare("UPDATE requests SET updated_at = datetime('now') WHERE id = ?").run(reqRow.id);

  const created = db
    .prepare(
      `SELECT m.*, u.name AS sender_name, u.initials AS sender_initials
       FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ?`
    )
    .get(info.lastInsertRowid);

  res.status(201).json({ message: created });
});

// Mount feature routers
app.use(exchangesRouter);
app.use(sosRouter);
app.use(walletAndTrustRouter);
app.use(scheduleRouter);
app.use(disputesAndAdminRouter);

// Backend scheduled reminders & overdue checks
runScheduledChecks();
setInterval(() => {
  try {
    runScheduledChecks();
  } catch (err) {
    console.error('Scheduled check error:', err);
  }
}, 60 * 1000);

const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`CampusShare API listening on http://localhost:${PORT}`);
});
