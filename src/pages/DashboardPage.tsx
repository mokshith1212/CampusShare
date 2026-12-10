import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Plus,
  Calendar,
  MapPin,
  MessageSquare,
  Check,
  X,
  RotateCcw,
  Bookmark,
  Pencil,
  Trash2,
  PauseCircle,
  PlayCircle,
  Inbox,
  ArrowRight,
  Clock,
} from 'lucide-react';
import { api } from '../api/client';
import { ExchangeRequest, Listing } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { SignedOutGate } from '../components/SignedOutGate';
import { formatCampusTime } from '../utils/format';
import './DashboardPage.css';

export function DashboardPage() {
  const { user, loading: authLoading } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [requests, setRequests] = useState<ExchangeRequest[]>([]);
  const [myListings, setMyListings] = useState<Listing[]>([]);
  const [bookmarks, setBookmarks] = useState<Listing[]>([]);
  const [recommended, setRecommended] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState<Listing | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editZone, setEditZone] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<Listing | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [reqRes, listRes, bmRes, allRes] = await Promise.all([
        api<{ requests: ExchangeRequest[] }>('/api/requests'),
        api<{ listings: Listing[] }>(`/api/listings?owner_id=${user.id}`),
        api<{ listings: Listing[] }>('/api/bookmarks'),
        api<{ listings: Listing[] }>('/api/listings?status=available&limit=8'),
      ]);
      setRequests(reqRes.requests);
      setMyListings(listRes.listings);
      setBookmarks(bmRes.listings);
      setRecommended(allRes.listings.filter((l) => l.owner_id !== user.id).slice(0, 2));
    } catch {
      notify('Could not load your Workspace.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, notify]);

  useEffect(() => {
    if (!authLoading) {
      loadWorkspace();
    }
  }, [authLoading, loadWorkspace]);

  const handleRequestAction = async (
    requestId: number,
    status: 'confirmed' | 'declined' | 'completed' | 'cancelled'
  ) => {
    try {
      await api(`/api/requests/${requestId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      const label =
        status === 'confirmed'
          ? 'Handoff confirmed'
          : status === 'completed'
          ? 'Marked complete'
          : status === 'declined'
          ? 'Request declined'
          : 'Request cancelled';
      notify(label);
      loadWorkspace();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  const handleToggleListingStatus = async (listing: Listing) => {
    const nextStatus = listing.status === 'paused' ? 'available' : 'paused';
    try {
      await api(`/api/listings/${listing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      notify(nextStatus === 'paused' ? 'Listing paused' : 'Listing is live again');
      loadWorkspace();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleDeleteListing = async () => {
    if (!confirmDelete) return;
    try {
      await api(`/api/listings/${confirmDelete.id}`, { method: 'DELETE' });
      setConfirmDelete(null);
      notify('Listing removed');
      loadWorkspace();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const openEditModal = (listing: Listing) => {
    setEditing(listing);
    setEditTitle(listing.title);
    setEditDesc(listing.description);
    setEditZone(listing.pickup_zone);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSavingEdit(true);
    try {
      await api(`/api/listings/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editTitle,
          description: editDesc,
          pickup_zone: editZone,
        }),
      });
      setEditing(null);
      notify('Listing updated');
      loadWorkspace();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRemoveBookmark = async (listingId: number) => {
    try {
      await api(`/api/bookmarks/${listingId}`, { method: 'POST' });
      setBookmarks((prev) => prev.filter((b) => b.id !== listingId));
      notify('Removed from saved');
    } catch {
      notify('Could not update bookmark', 'error');
    }
  };

  if (!authLoading && !user) {
    return (
      <SignedOutGate
        eyebrow="Student Workspace"
        title="Sign in to open your workspace"
        description="Keep track of upcoming library handoffs, incoming requests from classmates, and the items you are lending."
      />
    );
  }

  const incomingPending = requests.filter((r) => r.status === 'pending' && r.role === 'owner');
  const activeConfirmed = requests.filter((r) => r.status === 'confirmed');
  const nextHandoff = activeConfirmed[0] || null;
  const timelineItems = requests.slice(0, 5);

  return (
    <div className="container desk-page">
      <header className="desk-header">
        <div>
          <span className="eyebrow eyebrow--forest">Workspace · {user?.campus_zone}</span>
          <h1 className="display-lg">Good to see you, {user?.name.split(' ')[0]}</h1>
          <div className="workspace-summary-line">
            <span><strong>{activeConfirmed.length}</strong> scheduled handoff{activeConfirmed.length === 1 ? '' : 's'}</span>
            <span className="spec-sep" aria-hidden="true">·</span>
            <span><strong>{incomingPending.length}</strong> incoming request{incomingPending.length === 1 ? '' : 's'}</span>
            <span className="spec-sep" aria-hidden="true">·</span>
            <span><strong>{myListings.length}</strong> active listing{myListings.length === 1 ? '' : 's'}</span>
          </div>
        </div>

        <div className="desk-header__actions">
          <Link to="/sos" className="btn btn--secondary btn--sm">
            SOS Doubts
          </Link>
          <Link to="/calendar" className="btn btn--secondary btn--sm">
            Calendar
          </Link>
          <Link to="/wallet" className="btn btn--secondary btn--sm">
            Wallet
          </Link>
          <Link to="/post" className="btn btn--primary btn--sm">
            <Plus size={15} />
            Post listing
          </Link>
        </div>
      </header>

      <div className="desk-grid">
        {/* Main Column */}
        <div className="desk-main">
          {/* Incoming Requests / Action Required */}
          <section className="desk-block">
            <div className="desk-block__head">
              <h2 className="display-md">Needs your response</h2>
              <Link to="/exchanges" className="inline-link inline-link--forest">
                Manage all <ArrowRight size={14} />
              </Link>
            </div>

            {loading ? (
              <div className="desk-loading" />
            ) : incomingPending.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="Nothing waiting on you right now"
                description="Your next exchange starts with a request. New requests from classmates will appear here."
                action={
                  <Link to="/browse" className="btn btn--secondary btn--sm">
                    Browse campus catalog
                  </Link>
                }
              />
            ) : (
              <div className="action-list">
                {incomingPending.map((req) => (
                  <div key={req.id} className="action-item paper-panel">
                    <div className="action-item__head">
                      <span className={`tag ${req.listing_type === 'resource' ? 'tag--resource' : 'tag--skill'}`}>
                        {req.listing_type === 'resource' ? 'Resource' : 'Peer Skill'}
                      </span>
                      <span className="font-mono handoff-code">{req.handoff_code}</span>
                      <span className="action-item__time">{formatCampusTime(req.created_at)}</span>
                    </div>

                    <Link to={`/listings/${req.listing_id}`} className="action-item__title font-serif">
                      {req.listing_title}
                    </Link>

                    <div className="action-item__peer">
                      <span className="mini-avatar">{req.requester_initials}</span>
                      <span>
                        <strong>{req.requester_name}</strong> ({req.requester_major})
                      </span>
                    </div>

                    <div className="action-item__details">
                      <span><Calendar size={13} /> {req.proposed_window}</span>
                      <span><MapPin size={13} /> {req.handoff_spot}</span>
                    </div>

                    {req.note && <p className="action-item__note">“{req.note}”</p>}

                    <div className="action-item__buttons">
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        onClick={() => handleRequestAction(req.id, 'confirmed')}
                      >
                        <Check size={14} />
                        Confirm handoff
                      </button>
                      <button
                        type="button"
                        className="btn btn--danger-outline btn--sm"
                        onClick={() => handleRequestAction(req.id, 'declined')}
                      >
                        <X size={14} />
                        Decline
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => navigate(`/messages?request=${req.id}`)}
                      >
                        <MessageSquare size={14} />
                        Message
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Activity Timeline */}
          <section className="desk-block">
            <div className="desk-block__head">
              <h2 className="display-md">Recent activity</h2>
            </div>

            {timelineItems.length === 0 ? (
              <EmptyState
                icon={Clock}
                title="Your campus timeline is quiet"
                description="Requests, confirmations, and returned items will show up in chronological order here."
              />
            ) : (
              <div className="timeline-list">
                {timelineItems.map((item) => {
                  const peer = item.role === 'owner' ? item.requester_name : item.owner_name;
                  const verb =
                    item.status === 'confirmed'
                      ? 'Confirmed handoff with'
                      : item.status === 'completed'
                      ? 'Completed exchange with'
                      : item.status === 'pending'
                      ? item.role === 'owner'
                        ? 'Received request from'
                        : 'Sent request to'
                      : 'Updated exchange with';
                  return (
                    <div key={item.id} className="timeline-row">
                      <span
                        className={`timeline-dot ${
                          item.status === 'confirmed'
                            ? 'is-green'
                            : item.status === 'pending'
                            ? 'is-amber'
                            : 'is-muted'
                        }`}
                        aria-hidden="true"
                      />
                      <div className="timeline-row__body">
                        <div className="timeline-row__top">
                          <span>
                            {verb} <strong>{peer}</strong> ·{' '}
                            <Link to={`/listings/${item.listing_id}`} className="timeline-link">
                              {item.listing_title}
                            </Link>
                          </span>
                          <span className="timeline-time">{formatCampusTime(item.updated_at)}</span>
                        </div>
                        <div className="timeline-row__sub">
                          <span className="font-mono">{item.handoff_code}</span> · {item.handoff_spot}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Recommended on Campus */}
          {recommended.length > 0 && (
            <section className="desk-block">
              <div className="desk-block__head">
                <h2 className="display-md">Available around campus</h2>
                <Link to="/browse" className="inline-link inline-link--forest">
                  Explore all <ArrowRight size={14} />
                </Link>
              </div>

              <div className="recommended-pair">
                {recommended.map((item) => (
                  <Link key={item.id} to={`/listings/${item.id}`} className="rec-card paper-panel">
                    <div className="rec-card__top">
                      <span className={`tag ${item.type === 'resource' ? 'tag--resource' : 'tag--skill'}`}>
                        {item.category}
                      </span>
                      <span className="font-mono rec-card__code">{item.zone_code}</span>
                    </div>
                    <h3 className="font-serif rec-card__title">{item.title}</h3>
                    <div className="rec-card__foot">
                      <span>Shared by {item.owner_name}</span>
                      <ArrowRight size={13} />
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Right Parchment Desk Column */}
        <aside className="desk-aside linen-panel">
          <div className="desk-aside-section">
            <span className="eyebrow eyebrow--terracotta">Next scheduled meetup</span>
            {nextHandoff ? (
              <div className="next-meetup">
                <div className="next-meetup__code font-mono">{nextHandoff.handoff_code}</div>
                <h3 className="font-serif next-meetup__title">{nextHandoff.listing_title}</h3>
                <div className="next-meetup__row">
                  <Calendar size={14} />
                  <span>{nextHandoff.proposed_window}</span>
                </div>
                <div className="next-meetup__row">
                  <MapPin size={14} />
                  <span>{nextHandoff.handoff_spot}</span>
                </div>
                <div className="next-meetup__actions">
                  <Link to={`/messages?request=${nextHandoff.id}`} className="btn btn--primary btn--sm">
                    <MessageSquare size={14} />
                    Chat
                  </Link>
                  {nextHandoff.listing_type === 'resource' ? (
                    <Link to={`/handover/${nextHandoff.id}`} className="btn btn--secondary btn--sm">
                      QR / PIN Verify
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => handleRequestAction(nextHandoff.id, 'completed')}
                    >
                      <RotateCcw size={14} />
                      Mark done
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <p className="desk-callout__empty">
                Nothing to return or meet for right now. You are all caught up.
              </p>
            )}
          </div>

          {/* My Shared Shelf */}
          <div className="desk-aside-section">
            <div className="desk-callout__head">
              <span className="eyebrow eyebrow--forest">Your listings ({myListings.length})</span>
              <Link to="/post" className="inline-link inline-link--forest" style={{ fontSize: 12.5 }}>
                + Add
              </Link>
            </div>

            {myListings.length === 0 ? (
              <p className="desk-callout__empty">No listings here yet. Maybe yours should be the first.</p>
            ) : (
              <div className="shelf-mini-list">
                {myListings.map((item) => (
                  <div key={item.id} className="shelf-mini-row">
                    <div className="shelf-mini-row__info">
                      <Link to={`/listings/${item.id}`} className="shelf-mini-row__title">
                        {item.title}
                      </Link>
                      <span className="shelf-mini-row__status">
                        {item.zone_code} · {item.status}
                      </span>
                    </div>
                    <div className="shelf-mini-row__btns">
                      <button
                        type="button"
                        className="icon-tiny-btn"
                        onClick={() => handleToggleListingStatus(item)}
                        title={item.status === 'paused' ? 'Resume listing' : 'Pause listing'}
                        aria-label={item.status === 'paused' ? 'Resume listing' : 'Pause listing'}
                      >
                        {item.status === 'paused' ? <PlayCircle size={15} /> : <PauseCircle size={15} />}
                      </button>
                      <button
                        type="button"
                        className="icon-tiny-btn"
                        onClick={() => openEditModal(item)}
                        title="Edit listing"
                        aria-label="Edit listing"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-tiny-btn icon-tiny-btn--danger"
                        onClick={() => setConfirmDelete(item)}
                        title="Delete listing"
                        aria-label="Delete listing"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Saved Bookmarks */}
          <div className="desk-aside-section">
            <div className="desk-callout__head">
              <span className="eyebrow">Saved for later ({bookmarks.length})</span>
              <Bookmark size={14} color="#AF6845" />
            </div>

            {bookmarks.length === 0 ? (
              <p className="desk-callout__empty">
                Save gear or peer clinics while browsing to keep them handy before finals.
              </p>
            ) : (
              <div className="saved-list">
                {bookmarks.map((bm) => (
                  <div key={bm.id} className="saved-item">
                    <Link to={`/listings/${bm.id}`} className="saved-item__link">
                      <span className="saved-item__title">{bm.title}</span>
                      <span className="saved-item__meta">
                        {bm.owner_name} · <span className="font-mono">{bm.zone_code}</span>
                      </span>
                    </Link>
                    <button
                      type="button"
                      className="saved-item__remove"
                      onClick={() => handleRemoveBookmark(bm.id)}
                      aria-label={`Remove ${bm.title} from saved`}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Edit Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Edit listing"
        subtitle="Update title, description, or campus handoff landmark."
      >
        <form onSubmit={handleSaveEdit} className="modal-form">
          <div className="field">
            <label className="field__label" htmlFor="edit-title">
              Title
            </label>
            <input
              id="edit-title"
              className="input"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="edit-zone">
              Campus handoff spot
            </label>
            <input
              id="edit-zone"
              className="input"
              value={editZone}
              onChange={(e) => setEditZone(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="edit-desc">
              Description
            </label>
            <textarea
              id="edit-desc"
              className="textarea"
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              required
            />
          </div>

          <div className="modal-actions">
            <button type="button" className="btn btn--secondary" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={savingEdit}>
              {savingEdit && <span className="btn__spinner" aria-hidden="true" />}
              {savingEdit ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        title="Remove listing?"
        subtitle="This will remove the listing and any open requests tied to it."
      >
        <p className="modal-confirm-copy">
          Are you sure you want to delete <strong>{confirmDelete?.title}</strong>? You can also pause it instead if
          you only need a break during exam week.
        </p>
        <div className="modal-actions">
          <button type="button" className="btn btn--secondary" onClick={() => setConfirmDelete(null)}>
            Keep listing
          </button>
          <button type="button" className="btn btn--danger-outline" onClick={handleDeleteListing}>
            Delete listing
          </button>
        </div>
      </Modal>
    </div>
  );
}
