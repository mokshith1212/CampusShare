import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  MessageSquare,
  Check,
  X,
  RotateCcw,
  Star,
  ArrowLeftRight,
  QrCode,
  ShieldAlert,
  Clock,
} from 'lucide-react';
import { api } from '../api/client';
import { ExchangeRequest } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { SignedOutGate } from '../components/SignedOutGate';
import { formatCampusTime } from '../utils/format';
import './ExchangesPage.css';

const HELPFUL_TAGS = ['Smooth handoff', 'Right on time', 'Well cared for', 'Clear explanation'];

export function ExchangesPage() {
  const { user, loading: authLoading } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [requests, setRequests] = useState<ExchangeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'pending' | 'confirmed' | 'completed'>('all');

  const [reviewTarget, setReviewTarget] = useState<ExchangeRequest | null>(null);
  const [reviewTag, setReviewTag] = useState(HELPFUL_TAGS[0]);
  const [reviewNote, setReviewNote] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadExchanges = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api<{ requests: ExchangeRequest[] }>('/api/requests');
      setRequests(res.requests);
    } catch {
      notify('Could not load exchanges', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, notify]);

  useEffect(() => {
    if (!authLoading) loadExchanges();
  }, [authLoading, loadExchanges]);

  const handleStatus = async (id: number, status: 'confirmed' | 'declined' | 'completed' | 'cancelled') => {
    try {
      await api(`/api/requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(
        status === 'confirmed'
          ? 'Handoff confirmed'
          : status === 'completed'
          ? 'Exchange marked complete'
          : status === 'declined'
          ? 'Request declined'
          : 'Request cancelled'
      );
      loadExchanges();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  const handleExtend = async (id: number) => {
    try {
      await api(`/api/requests/${id}/extend`, {
        method: 'POST',
        body: JSON.stringify({ days: 2 }),
      });
      notify('Due date extended by 2 days');
      loadExchanges();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not extend due date', 'error');
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setSubmittingReview(true);
    try {
      await api('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          request_id: reviewTarget.id,
          helpful_tag: reviewTag,
          note: reviewNote,
        }),
      });
      setReviewTarget(null);
      setReviewNote('');
      notify('Handoff note saved');
      loadExchanges();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save note', 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

  if (!authLoading && !user) {
    return (
      <SignedOutGate
        eyebrow="My Exchanges"
        title="Sign in to view your exchanges"
        description="Track active borrows, confirm library handoffs, and leave completion notes for classmates."
      />
    );
  }

  const filtered = requests.filter((r) => {
    if (filter === 'all') return true;
    if (filter === 'completed') return ['completed', 'declined', 'cancelled'].includes(r.status);
    return r.status === filter;
  });

  return (
    <div className="container exchanges-page">
      <div className="exchanges-top-bar">
        <div className="exchanges-title-group">
          <h1 className="display-md">Exchange ledger</h1>
          <span className="exchanges-count">{filtered.length} records</span>
        </div>

        <div className="type-segmented" role="tablist" aria-label="Filter exchanges">
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            className={`seg-btn ${filter === 'all' ? 'is-active' : ''}`}
            onClick={() => setFilter('all')}
          >
            All ({requests.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'pending'}
            className={`seg-btn ${filter === 'pending' ? 'is-active' : ''}`}
            onClick={() => setFilter('pending')}
          >
            Pending
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'confirmed'}
            className={`seg-btn ${filter === 'confirmed' ? 'is-active' : ''}`}
            onClick={() => setFilter('confirmed')}
          >
            Active
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'completed'}
            className={`seg-btn ${filter === 'completed' ? 'is-active' : ''}`}
            onClick={() => setFilter('completed')}
          >
            Past
          </button>
        </div>
      </div>

      {loading ? (
        <div className="desk-loading" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={ArrowLeftRight}
          title={
            filter === 'confirmed'
              ? "Nothing to return right now. You're all caught up."
              : 'Your next exchange starts with a request.'
          }
          description="Browse equipment or peer sessions across campus to schedule your next library or quad handoff."
          action={
            <Link to="/browse" className="btn btn--primary">
              Explore listings
            </Link>
          }
        />
      ) : (
        <div className="ledger-table paper-panel">
          <div className="ledger-table__head" aria-hidden="true">
            <span>Item or session</span>
            <span>Classmate</span>
            <span>Pickup &amp; window</span>
            <span>Stage</span>
            <span style={{ textAlign: 'right' }}>Actions</span>
          </div>

          {filtered.map((ex) => {
            const isOwner = ex.role === 'owner';
            const peerName = isOwner ? ex.requester_name : ex.owner_name;
            const peerInitials = isOwner ? ex.requester_initials : ex.owner_initials;

            return (
              <div key={ex.id} className="ledger-row">
                <div className="ledger-cell ledger-cell--item">
                  <div className="ledger-item-meta">
                    <span className="font-mono handoff-code">{ex.handoff_code}</span>
                    <span className="ledger-role">{isOwner ? 'Lending' : 'Borrowing'}</span>
                    <span className="ledger-time">{formatCampusTime(ex.updated_at)}</span>
                  </div>
                  <Link to={`/listings/${ex.listing_id}`} className="font-serif ledger-item-title">
                    {ex.listing_title}
                  </Link>
                </div>

                <div className="ledger-cell ledger-cell--peer">
                  <span className="mini-avatar">{peerInitials}</span>
                  <span>{peerName}</span>
                </div>

                <div className="ledger-cell ledger-cell--when">
                  <span className="ledger-window">{ex.proposed_window}</span>
                  <span className="ledger-spot">{ex.handoff_spot}</span>
                  {ex.due_at && ['CHECKED_OUT', 'OVERDUE'].includes(ex.gear_state) && (
                    <span style={{ fontSize: 11.5, color: ex.gear_state === 'OVERDUE' ? 'var(--status-danger)' : 'var(--forest)' }}>
                      Due {new Date(ex.due_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </span>
                  )}
                </div>

                <div className="ledger-cell ledger-cell--stage">
                  <span
                    className={`tag ${
                      ex.gear_state === 'CHECKED_OUT' || ex.gear_state === 'ESCROWED' || ex.status === 'confirmed'
                        ? 'tag--available'
                        : ex.gear_state === 'OVERDUE' || ex.gear_state === 'DISPUTED' || ex.status === 'declined'
                        ? 'tag--declined'
                        : ex.status === 'pending'
                        ? 'tag--pending'
                        : 'tag--neutral'
                    }`}
                    title={
                      ex.gear_state === 'ESCROWED'
                        ? 'Borrowing credits temporarily held until return is confirmed'
                        : ex.gear_state === 'CHECKED_OUT'
                        ? 'Pickup verified; borrowing period active'
                        : ex.gear_state === 'OVERDUE'
                        ? 'Past return date; coordinate return or request extension'
                        : ''
                    }
                  >
                    {ex.listing_type === 'resource' ? ex.gear_state : ex.status}
                  </span>
                </div>

                <div className="ledger-cell ledger-cell--actions">
                  {ex.status === 'pending' && isOwner && (
                    <>
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        onClick={() => handleStatus(ex.id, 'confirmed')}
                      >
                        <Check size={14} /> Accept
                      </button>
                      <button
                        type="button"
                        className="btn btn--danger-outline btn--sm"
                        onClick={() => handleStatus(ex.id, 'declined')}
                      >
                        <X size={14} /> Decline
                      </button>
                    </>
                  )}

                  {ex.status === 'pending' && !isOwner && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => handleStatus(ex.id, 'cancelled')}
                    >
                      Cancel
                    </button>
                  )}

                  {ex.listing_type === 'resource' && ex.gear_state === 'ESCROWED' && !isOwner && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => handleStatus(ex.id, 'cancelled')}
                    >
                      Cancel &amp; Refund
                    </button>
                  )}

                  {ex.listing_type === 'resource' &&
                    ['ESCROWED', 'CHECKED_OUT', 'OVERDUE'].includes(ex.gear_state) && (
                      <Link to={`/handover/${ex.id}`} className="btn btn--primary btn--sm">
                        <QrCode size={14} />
                        {ex.gear_state === 'ESCROWED' ? 'Verify Pickup' : 'Verify Return'}
                      </Link>
                    )}

                  {ex.listing_type === 'resource' &&
                    isOwner &&
                    ['CHECKED_OUT', 'OVERDUE'].includes(ex.gear_state) && (
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        onClick={() => handleExtend(ex.id)}
                      >
                        <Clock size={14} /> +2d
                      </button>
                    )}

                  {ex.listing_type === 'skill' && ex.status === 'confirmed' && (
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      onClick={() => handleStatus(ex.id, 'completed')}
                    >
                      <RotateCcw size={14} /> Complete
                    </button>
                  )}

                  {ex.status === 'completed' && !ex.has_reviewed && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => setReviewTarget(ex)}
                    >
                      <Star size={14} />
                      Note
                    </button>
                  )}

                  {['ESCROWED', 'CHECKED_OUT', 'OVERDUE', 'RETURNED'].includes(ex.gear_state) && (
                    <Link
                      to={`/disputes?refType=exchange&refId=${ex.id}`}
                      className="btn btn--ghost btn--sm"
                      title="Open dispute"
                    >
                      <ShieldAlert size={14} />
                    </Link>
                  )}

                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => navigate(`/messages?request=${ex.id}`)}
                    aria-label={`Open messages (${ex.message_count})`}
                  >
                    <MessageSquare size={14} />
                    {ex.message_count}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title="Leave a handoff note"
        subtitle={`Share quick feedback on your exchange with ${
          reviewTarget?.role === 'owner' ? reviewTarget.requester_name : reviewTarget?.owner_name
        }.`}
      >
        <form onSubmit={handleSubmitReview} className="modal-form">
          <div className="field">
            <span className="field__label">What stood out?</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {HELPFUL_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`cat-pill ${reviewTag === tag ? 'is-active' : ''}`}
                  onClick={() => setReviewTag(tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="review-note">
              Short note
            </label>
            <textarea
              id="review-note"
              className="textarea"
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="e.g., Picked up on time outside SIT Central Library and returned in great shape."
              required
            />
          </div>

          <div className="modal-actions">
            <button type="button" className="btn btn--secondary" onClick={() => setReviewTarget(null)}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={submittingReview}>
              {submittingReview && <span className="btn__spinner" aria-hidden="true" />}
              {submittingReview ? 'Saving…' : 'Submit note'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
