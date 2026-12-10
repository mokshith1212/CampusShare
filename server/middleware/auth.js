import { db } from '../db.js';

export function getAuthUser(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.initials, u.major, u.grad_year, u.bio, u.campus_zone,
              u.verified_edu, u.email_alerts, u.show_major, u.role, u.status,
              u.wanted_skills, u.subject_interests, u.created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token);
  return row || null;
}

export function requireAuth(req, res, next) {
  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Please sign in with your campus account.' });
  }
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'Your account is currently restricted. Contact an SIT moderator.' });
  }
  req.user = user;
  next();
}

export function requireAdmin(req, res, next) {
  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'Account is restricted.' });
  }
  if (user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator privileges required.' });
  }
  req.user = user;
  next();
}
