import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Save, MapPin } from 'lucide-react';
import { api } from '../api/client';
import { ReliabilitySummary, Review, SubjectBadge } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { SignedOutGate } from '../components/SignedOutGate';
import { formatCampusTime } from '../utils/format';
import './ProfilePage.css';
import '../styles/features.css';

export function ProfilePage() {
  const { user, refreshUser, loading } = useAuth();
  const { notify } = useToast();

  const [name, setName] = useState('');
  const [major, setMajor] = useState('');
  const [gradYear, setGradYear] = useState('');
  const [campusZone, setCampusZone] = useState('SIT Central Library');
  const [bio, setBio] = useState('');
  const [wantedSkills, setWantedSkills] = useState('');
  const [subjectInterests, setSubjectInterests] = useState('');
  const [saving, setSaving] = useState(false);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [reliability, setReliability] = useState<ReliabilitySummary | null>(null);
  const [badges, setBadges] = useState<SubjectBadge[]>([]);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setMajor(user.major);
      setGradYear(user.grad_year);
      setCampusZone(user.campus_zone);
      setBio(user.bio || '');
      try {
        setWantedSkills((JSON.parse(user.wanted_skills || '[]') as string[]).join(', '));
      } catch {
        setWantedSkills('');
      }
      try {
        setSubjectInterests((JSON.parse(user.subject_interests || '[]') as string[]).join(', '));
      } catch {
        setSubjectInterests('');
      }
      api<{ reviews: Review[] }>(`/api/users/${user.id}/reviews`)
        .then((d) => setReviews(d.reviews))
        .catch(() => {});
      api<{ reliability: ReliabilitySummary; badges: SubjectBadge[] }>('/api/trust/me')
        .then((t) => {
          setReliability(t.reliability);
          setBadges(t.badges);
        })
        .catch(() => {});
    }
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const wantedArr = wantedSkills.split(',').map((s) => s.trim()).filter(Boolean);
      const interestsArr = subjectInterests.split(',').map((s) => s.trim()).filter(Boolean);
      await api('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          major,
          grad_year: gradYear,
          campus_zone: campusZone,
          bio,
          wanted_skills: wantedArr,
          subject_interests: interestsArr,
        }),
      });
      await refreshUser();
      notify('Campus profile updated');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!loading && !user) {
    return (
      <SignedOutGate
        eyebrow="Student Profile"
        title="Sign in to view your profile"
        description="Your campus profile lets classmates know which building you normally study near."
      />
    );
  }

  return (
    <div className="container profile-page">
      <div className="profile-grid">
        {/* Left: Community Student Identity Sheet */}
        <aside className="linen-panel profile-community-aside">
          <div className="profile-identity-head">
            <div className="profile-big-avatar">{user?.initials}</div>
            <div>
              <h1 className="display-md">{user?.name}</h1>
              <div className="profile-meta-sub">
                {user?.major} · {user?.grad_year}
              </div>
            </div>
          </div>

          <div className="profile-facts">
            <div>
              <ShieldCheck size={15} color="#405B43" />
              <span className="font-mono">{user?.email}</span>
            </div>
            <div>
              <MapPin size={15} color="#77776C" />
              <span>Usually around {user?.campus_zone}</span>
            </div>
          </div>

          {user?.bio && <p className="profile-bio-preview">{user.bio}</p>}

          {reliability && (
            <div style={{ padding: 14, backgroundColor: 'var(--bg-paper)', border: '1px solid var(--border-hairline)', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span className="eyebrow eyebrow--forest">Return Reliability</span>
                <strong className="font-serif" style={{ fontSize: '1.35rem', color: 'var(--forest)' }}>
                  {reliability.scorePercent}%
                </strong>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 4 }}>
                {reliability.onTimeReturns} on-time · {reliability.overdueReturns} overdue ·{' '}
                {reliability.totalEligible} eligible return{reliability.totalEligible === 1 ? '' : 's'}
              </div>
            </div>
          )}

          {badges.length > 0 && (
            <div className="owner-reviews">
              <div className="owner-reviews__label">Verified Subject Badges (3 SOS sessions to earn)</div>
              <div className="badges-grid">
                {badges.slice(0, 6).map((b) => (
                  <div key={b.topic} className={`badge-tile ${b.earned ? 'is-earned' : ''}`}>
                    <span className="badge-tile__name">
                      {b.earned ? '✓ ' : ''}
                      {b.badge_name}
                    </span>
                    <span className="badge-tile__progress">
                      {b.earned ? `Earned (${b.resolved_count} resolved)` : `${b.resolved_count}/${b.threshold} SOS resolved`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="owner-reviews">
            <div className="owner-reviews__label">Handoff notes from classmates ({reviews.length})</div>
            {reviews.length === 0 ? (
              <p className="profile-reviews-empty">
                Notes left by classmates after completed exchanges appear here.
              </p>
            ) : (
              <div className="profile-reviews-list">
                {reviews.map((rv) => (
                  <div key={rv.id} className="review-note-row">
                    <p className="review-note-row__text">“{rv.note}”</p>
                    <div className="review-note-row__meta">
                      <span>{rv.reviewer_name} · {rv.helpful_tag}</span>
                      <span>{formatCampusTime(rv.created_at)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right: Clean Profile Details Editor */}
        <form className="paper-panel profile-form" onSubmit={handleSave}>
          <div className="profile-form__head">
            <h2 className="display-md">Edit student details</h2>
            <Link to="/settings" className="inline-link inline-link--forest" style={{ fontSize: 13 }}>
              Account settings →
            </Link>
          </div>

          <div className="profile-two-col">
            <div className="field">
              <label className="field__label" htmlFor="prof-name">Display name</label>
              <input id="prof-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="field">
              <label className="field__label" htmlFor="prof-year">Class year</label>
              <input id="prof-year" className="input" value={gradYear} onChange={(e) => setGradYear(e.target.value)} />
            </div>
          </div>

          <div className="profile-two-col">
            <div className="field">
              <label className="field__label" htmlFor="prof-major">Major / department</label>
              <input id="prof-major" className="input" value={major} onChange={(e) => setMajor(e.target.value)} />
            </div>
            <div className="field">
              <label className="field__label" htmlFor="prof-zone">Preferred handoff spot</label>
              <select id="prof-zone" className="select" value={campusZone} onChange={(e) => setCampusZone(e.target.value)}>
                <option value="SIT Central Library">SIT Central Library</option>
                <option value="CSE Block">CSE Block</option>
                <option value="ECE & Makerspace Lab">ECE &amp; Makerspace Lab</option>
                <option value="Main Academic Block">Main Academic Block</option>
                <option value="Valachil Campus">Valachil Campus</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="prof-bio">Short campus bio</label>
            <textarea
              id="prof-bio"
              className="textarea"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Share what courses you are taking or when you are usually around the library."
            />
          </div>

          <div className="profile-two-col">
            <div className="field">
              <label className="field__label" htmlFor="prof-wanted">
                Skills you want to learn <span className="field__hint">Comma-separated</span>
              </label>
              <input
                id="prof-wanted"
                className="input"
                value={wantedSkills}
                onChange={(e) => setWantedSkills(e.target.value)}
                placeholder="UI/UX Design, Database Management"
              />
            </div>
            <div className="field">
              <label className="field__label" htmlFor="prof-interests">
                Subject interests <span className="field__hint">Comma-separated</span>
              </label>
              <input
                id="prof-interests"
                className="input"
                value={subjectInterests}
                onChange={(e) => setSubjectInterests(e.target.value)}
                placeholder="Python, Embedded Systems, CN"
              />
            </div>
          </div>

          <div className="profile-actions">
            <Link to="/dashboard" className="btn btn--secondary">Back to Workspace</Link>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? <span className="btn__spinner" aria-hidden="true" /> : <Save size={15} />}
              {saving ? 'Saving…' : 'Save profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
