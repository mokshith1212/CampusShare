import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Zap, Plus, Clock, Search, ArrowRight, CheckCircle2 } from 'lucide-react';
import { api } from '../api/client';
import { SosTicket } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';
import { formatCampusTime } from '../utils/format';
import '../styles/features.css';

const SOS_SUBJECTS = [
  'All',
  'Data Structures',
  'Design and Analysis of Algorithms',
  'Operating Systems',
  'Database Management Systems',
  'Computer Networks',
  'Web Technology',
  'Theory of Computation',
  'Programming in C',
  'Java Programming',
];

export function SosFeedPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [tickets, setTickets] = useState<SosTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState('All');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [q, setQ] = useState('');
  const [claimingId, setClaimingId] = useState<number | null>(null);

  // Create SOS modal
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [formSubject, setFormSubject] = useState('Data Structures');
  const [topicsInput, setTopicsInput] = useState('Pointers, Trees');
  const [desc, setDesc] = useState('');
  const [creditReward, setCreditReward] = useState(20);
  const [isPriority, setIsPriority] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (subject !== 'All') qs.set('subject', subject);
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (q.trim()) qs.set('q', q.trim());
      const res = await api<{ tickets: SosTicket[] }>(`/api/sos?${qs.toString()}`);
      setTickets(res.tickets);
    } finally {
      setLoading(false);
    }
  }, [subject, statusFilter, q]);

  useEffect(() => {
    const t = setTimeout(loadTickets, 160);
    return () => clearTimeout(t);
  }, [loadTickets]);

  const handleClaim = async (ticketId: number) => {
    if (!user) {
      notify('Sign in with your .edu account to claim an SOS doubt.', 'error');
      navigate('/auth');
      return;
    }
    setClaimingId(ticketId);
    try {
      await api(`/api/sos/${ticketId}/claim`, { method: 'POST' });
      notify('SOS doubt claimed! Opening 15-minute sprint room…');
      navigate(`/sos/${ticketId}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not claim ticket', 'error');
      loadTickets();
    } finally {
      setClaimingId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('/auth');
      return;
    }
    setSubmitting(true);
    try {
      const topics = topicsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await api<{ ticket: SosTicket }>('/api/sos', {
        method: 'POST',
        body: JSON.stringify({
          title,
          subject: formSubject,
          topics,
          description: desc,
          credit_reward: creditReward,
          is_priority: isPriority,
        }),
      });
      setCreateOpen(false);
      setTitle('');
      setDesc('');
      notify('SOS doubt posted to SIT feed');
      navigate(`/sos/${res.ticket.id}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to post SOS doubt', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="container feature-page">
      <header className="feature-head">
        <div>
          <span className="eyebrow eyebrow--terracotta">15-Minute Academic Micro-Tutoring</span>
          <h1 className="display-lg">SOS Doubt Sprints</h1>
          <p className="feature-sub">
            Stuck on a lab error, SQL constraint, or algorithm proof before submission? Post a quick doubt or claim a
            classmate’s ticket for a focused 15-minute sprint.
          </p>
        </div>
        <button
          type="button"
          className="btn btn--terracotta"
          onClick={() => (user ? setCreateOpen(true) : navigate('/auth'))}
        >
          <Plus size={15} />
          Ask SOS Doubt
        </button>
      </header>

      <div className="browse-toolbar" style={{ marginBottom: 22 }}>
        <div className="browse-toolbar__top">
          <div className="browse-search-wrap">
            <Search size={16} className="browse-search-icon" />
            <input
              className="input browse-search-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search AVL trees, SQL joins, OS scheduling, Java…"
              aria-label="Search SOS doubts"
            />
          </div>

          <div className="browse-selects">
            <select
              aria-label="Filter by SOS subject"
              className="select select--compact"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            >
              {SOS_SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s === 'All' ? 'All subjects' : s}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by SOS status"
              className="select select--compact"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ALL">All statuses</option>
              <option value="OPEN">Open right now</option>
              <option value="CLAIMED">Claimed</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="RESOLVED">Resolved</option>
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="desk-loading" />
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={Zap}
          title="No SOS doubts match that filter"
          description="Post a specific lab or exam question to get matched with an available SIT peer tutor."
          action={
            <button type="button" className="btn btn--primary" onClick={() => setCreateOpen(true)}>
              Post an SOS doubt
            </button>
          }
        />
      ) : (
        <div className="sos-feed-list">
          {tickets.map((t) => {
            const isMine = user?.id === t.requester_id;
            const isParticipant = user && (user.id === t.requester_id || user.id === t.tutor_id);
            return (
              <article key={t.id} className={`sos-card paper-panel ${t.is_priority ? 'is-priority' : ''}`}>
                <div className="sos-card__top">
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <span className="tag tag--skill">{t.subject}</span>
                    {t.is_priority === 1 && <span className="tag tag--resource">Priority</span>}
                    <span className="font-mono" style={{ fontSize: 12, color: 'var(--forest)' }}>
                      +{t.credit_reward} credits
                    </span>
                  </div>

                  <span
                    className={`tag ${
                      t.status === 'OPEN'
                        ? 'tag--available'
                        : t.status === 'IN_PROGRESS' || t.status === 'CLAIMED'
                        ? 'tag--pending'
                        : 'tag--neutral'
                    }`}
                  >
                    {t.status}
                  </span>
                </div>

                <Link to={`/sos/${t.id}`} className="sos-card__title">
                  {t.title}
                </Link>

                <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                  {t.description}
                </p>

                {t.topics.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {t.topics.map((top) => (
                      <span key={top} className="topic-chip">
                        {top}
                      </span>
                    ))}
                  </div>
                )}

                <div className="sos-card__foot">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span className="mini-avatar">{t.requester_initials}</span>
                    <span>
                      <strong>{t.requester_name}</strong> · {formatCampusTime(t.created_at)}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={12} /> {t.duration_minutes}m sprint
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 8 }}>
                    {t.status === 'OPEN' && !isMine && (
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        disabled={claimingId === t.id}
                        onClick={() => handleClaim(t.id)}
                      >
                        {claimingId === t.id ? 'Claiming…' : 'Claim & Help'}
                      </button>
                    )}

                    {isParticipant ? (
                      <Link to={`/sos/${t.id}`} className="btn btn--secondary btn--sm">
                        Open Sprint Room <ArrowRight size={13} />
                      </Link>
                    ) : (
                      <Link to={`/sos/${t.id}`} className="btn btn--ghost btn--sm">
                        {t.status === 'RESOLVED' ? <CheckCircle2 size={14} /> : null}
                        View
                      </Link>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Ask an SOS Doubt"
        subtitle="Connect with an SIT classmate for a focused 15-minute explanation."
      >
        <form onSubmit={handleCreate} className="modal-form">
          <div className="field">
            <label className="field__label" htmlFor="sos-title">
              Question title
            </label>
            <input
              id="sos-title"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Dijkstra negative edge case or SQL GROUP BY error"
              required
            />
          </div>

          <div className="profile-two-col">
            <div className="field">
              <label className="field__label" htmlFor="sos-subj">
                Subject
              </label>
              <select
                id="sos-subj"
                className="select"
                value={formSubject}
                onChange={(e) => setFormSubject(e.target.value)}
              >
                {SOS_SUBJECTS.filter((s) => s !== 'All').map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field__label" htmlFor="sos-reward">
                Tutor credit reward
              </label>
              <select
                id="sos-reward"
                className="select"
                value={creditReward}
                onChange={(e) => setCreditReward(Number(e.target.value))}
              >
                <option value={15}>15 Campus Credits</option>
                <option value={20}>20 Campus Credits (Default)</option>
                <option value={30}>30 Campus Credits</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="sos-topics">
              Topic tags <span className="field__hint">Comma-separated</span>
            </label>
            <input
              id="sos-topics"
              className="input"
              value={topicsInput}
              onChange={(e) => setTopicsInput(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="sos-desc">
              What are you stuck on?
            </label>
            <textarea
              id="sos-desc"
              className="textarea"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Include the exact error, concept, or step where you got stuck."
              required
            />
          </div>

          <label className="avail-check">
            <input
              type="checkbox"
              checked={isPriority}
              onChange={(e) => setIsPriority(e.target.checked)}
            />
            <span>Mark as Priority SOS (spends 10 Campus Credits to pin near top)</span>
          </label>

          <div className="modal-actions">
            <button type="button" className="btn btn--secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn--terracotta" disabled={submitting}>
              {submitting && <span className="btn__spinner" aria-hidden="true" />}
              {submitting ? 'Posting…' : 'Post SOS Doubt'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
