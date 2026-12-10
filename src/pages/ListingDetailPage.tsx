import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  Calendar,
  Clock,
  MapPin,
  ShieldCheck,
  MessageSquare,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../api/client';
import { Listing, ReliabilitySummary, Review } from '../types';
import { ListingCard } from '../components/ListingCard';
import { SkeletonCard } from '../components/SkeletonCard';
import { SafeImage } from '../components/SafeImage';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatCampusTime } from '../utils/format';
import './ListingDetailPage.css';

interface ExistingRequest {
  id: number;
  status: string;
  proposed_window: string;
  handoff_spot: string;
  handoff_code: string;
}

export function ListingDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, demoUsers, switchDemoUser } = useAuth();
  const { notify } = useToast();

  const [listing, setListing] = useState<Listing | null>(null);
  const [otherListings, setOtherListings] = useState<Listing[]>([]);
  const [existingRequest, setExistingRequest] = useState<ExistingRequest | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [viewerRel, setViewerRel] = useState<ReliabilitySummary | null>(null);
  const [loading, setLoading] = useState(true);

  const [proposedWindow, setProposedWindow] = useState('Tomorrow · 2:00 PM');
  const [handoffSpot, setHandoffSpot] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const loadDetail = async () => {
    setLoading(true);
    try {
      const data = await api<{
        listing: Listing;
        otherListings: Listing[];
        existingRequest: ExistingRequest | null;
        reviews: Review[];
        viewerReliability: ReliabilitySummary | null;
      }>(`/api/listings/${id}`);
      setListing(data.listing);
      setOtherListings(data.otherListings);
      setExistingRequest(data.existingRequest);
      setReviews(data.reviews || []);
      setViewerRel(data.viewerReliability || null);
      setHandoffSpot(data.listing.pickup_zone);
    } catch {
      notify('Could not find this campus listing.', 'error');
      navigate('/browse');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.id]);

  const handleBookmark = async () => {
    if (!listing) return;
    if (!user) {
      notify('Sign in to bookmark listings.', 'error');
      navigate('/auth');
      return;
    }
    try {
      const res = await api<{ bookmarked: boolean }>(`/api/bookmarks/${listing.id}`, { method: 'POST' });
      setListing({ ...listing, is_bookmarked: res.bookmarked });
      notify(res.bookmarked ? 'Saved to Workspace' : 'Removed from saved');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update bookmark', 'error');
    }
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listing || !user) return;
    setFormError('');
    if (!proposedWindow.trim() || !handoffSpot.trim()) {
      setFormError('Please enter both a preferred time window and a campus landmark.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api<{ request: ExistingRequest }>('/api/requests', {
        method: 'POST',
        body: JSON.stringify({
          listing_id: listing.id,
          proposed_window: proposedWindow,
          handoff_spot: handoffSpot,
          note,
        }),
      });
      setExistingRequest(res.request);
      setNote('');
      notify(
        listing.type === 'resource'
          ? `Borrow request sent · Code ${res.request.handoff_code}`
          : `Session request sent · Code ${res.request.handoff_code}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request failed';
      setFormError(msg);
      notify(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading || !listing) {
    return (
      <div className="container detail-page" aria-busy="true" aria-label="Loading listing details">
        <div className="detail-grid">
          <SkeletonCard variant="grid" />
          <div className="paper-panel" style={{ padding: 22 }}>
            <div className="skel-line skel-line--short" style={{ marginBottom: 12 }} />
            <div className="skel-line skel-line--wide" style={{ marginBottom: 18 }} />
            <div className="skel-line skel-line--med" />
          </div>
        </div>
      </div>
    );
  }

  const isResource = listing.type === 'resource';
  const isOwner = user?.id === listing.owner_id;
  const minRel = Number(listing.min_reliability) || 0;
  const failsRelGate = Boolean(isResource && minRel > 0 && viewerRel && viewerRel.scorePercent < minRel);
  const quickSlots = isResource
    ? ['Today · 4:30 PM – Fri 5:00 PM', 'Tomorrow · 1:00 PM (3 days)', 'This Weekend · Sat 11:00 AM']
    : ['Tomorrow · 2:30 PM', 'Thu · 4:00 PM', 'Fri · 11:30 AM'];

  return (
    <div className="container detail-page">
      <div className="detail-breadcrumb">
        <Link to={isResource ? '/resources' : '/skills'} className="back-link">
          <ArrowLeft size={15} />
          Back to {isResource ? 'resources' : 'skills'}
        </Link>
        <span className="crumb-sep">/</span>
        <span>{listing.category}</span>
        <span className="crumb-sep">/</span>
        <span className="font-mono">{listing.zone_code}</span>
      </div>

      <div className="detail-grid">
        <div className="detail-main">
          {isResource ? (
            <div className="detail-plate paper-panel">
              <div className="detail-plate__img-wrap">
                <SafeImage src={listing.image_url || '/images/gear-arduino.jpg'} alt={listing.title} />
              </div>

              <div className="detail-plate__specs">
                <div>
                  <span className="spec-lbl">Condition</span>
                  <span className="spec-val">{listing.condition || 'Gently Used'}</span>
                </div>
                <div>
                  <span className="spec-lbl">Loan window</span>
                  <span className="spec-val">Up to {listing.loan_days || 4} days</span>
                </div>
                <div>
                  <span className="spec-lbl">Escrow / Reliability</span>
                  <span className="spec-val">
                    {listing.credit_cost ?? 15} cr{minRel > 0 ? ` · ${minRel}%+ rel` : ''}
                  </span>
                </div>
                <div>
                  <span className="spec-lbl">Availability</span>
                  <span className="spec-val">
                    {listing.status === 'available' ? 'Ready to lend' : 'Currently on loan'}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="skill-header-card">
              <div className="skill-header-card__band">
                <span className="eyebrow eyebrow--forest">
                  Peer Skill · {listing.category} {listing.level ? `· ${listing.level}` : ''}
                </span>
                <span className="font-mono skill-header-card__code">{listing.zone_code}</span>
              </div>
              <div className="skill-header-card__body">
                <h1 className="display-lg">{listing.title}</h1>
                <div className="skill-header-card__facts">
                  <span>
                    <Clock size={15} />
                    {listing.session_minutes || 45} min session
                  </span>
                  <span>
                    <Calendar size={15} />
                    {listing.availability_note || 'Flexible weekdays'}
                  </span>
                  <span>
                    <MapPin size={15} />
                    {listing.format || 'In-person · Campus'}
                  </span>
                </div>
                {listing.topics && listing.topics.length > 0 && (
                  <div className="skill-header-card__topics">
                    {listing.topics.map((t) => (
                      <span key={t} className="topic-chip">
                        {t}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="detail-copy-block paper-panel">
            {isResource ? (
              <div className="detail-title-bar">
                <div>
                  <span className="eyebrow eyebrow--terracotta">Resource · {listing.category}</span>
                  <h1 className="display-lg" style={{ marginTop: 4 }}>{listing.title}</h1>
                </div>
                <button
                  type="button"
                  className={`btn btn--secondary btn--sm ${listing.is_bookmarked ? 'is-saved-btn' : ''}`}
                  onClick={handleBookmark}
                >
                  <Bookmark size={14} fill={listing.is_bookmarked ? 'currentColor' : 'none'} />
                  {listing.is_bookmarked ? 'Saved' : 'Save'}
                </button>
              </div>
            ) : (
              <div className="detail-subhead-row">
                <span className="eyebrow">Session overview</span>
                <button
                  type="button"
                  className={`btn btn--secondary btn--sm ${listing.is_bookmarked ? 'is-saved-btn' : ''}`}
                  onClick={handleBookmark}
                >
                  <Bookmark size={14} fill={listing.is_bookmarked ? 'currentColor' : 'none'} />
                  {listing.is_bookmarked ? 'Saved' : 'Save'}
                </button>
              </div>
            )}

            <p className="detail-description">{listing.description}</p>

            {isResource && listing.care_notes && (
              <div className="care-callout">
                <AlertTriangle size={16} />
                <div>
                  <strong>Care &amp; return note</strong>
                  <p>{listing.care_notes}</p>
                </div>
              </div>
            )}

            <div className="handoff-landmark">
              <MapPin size={16} className="handoff-landmark__icon" />
              <div>
                <div className="handoff-landmark__label">Suggested campus landmark</div>
                <div className="handoff-landmark__place">
                  {listing.pickup_zone} <span className="font-mono">({listing.zone_code})</span>
                </div>
              </div>
            </div>
          </div>

          {/* Owner Community Card */}
          <div className="owner-card linen-panel">
            <div className="owner-card__head">
              <div className="owner-card__avatar">{listing.owner_initials}</div>
              <div>
                <div className="owner-card__name">
                  {listing.owner_name}
                  {listing.owner_verified && (
                    <span className="verified-pill">
                      <ShieldCheck size={12} /> Verified .edu
                    </span>
                  )}
                </div>
                <div className="owner-card__sub">
                  {listing.owner_major} · {listing.owner_grad_year}
                  {typeof listing.owner_completed_count === 'number' &&
                    ` · ${listing.owner_completed_count} completed handoff${
                      listing.owner_completed_count === 1 ? '' : 's'
                    }`}
                </div>
              </div>
            </div>
            {listing.owner_bio && <p className="owner-card__bio">{listing.owner_bio}</p>}

            {listing.owner_badges && listing.owner_badges.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {listing.owner_badges.map((b) => (
                  <span key={b.badge_name} className="verified-pill">
                    <ShieldCheck size={12} /> {b.badge_name} ({b.resolved_count})
                  </span>
                ))}
              </div>
            )}

            {reviews.length > 0 && (
              <div className="owner-reviews">
                <div className="owner-reviews__label">Notes from classmates</div>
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
        </div>

        {/* Right Sticky Request Desk */}
        <aside className="detail-aside">
          <div className="request-desk paper-panel">
            <div className="request-desk__head">
              <span className={`eyebrow ${isResource ? 'eyebrow--terracotta' : 'eyebrow--forest'}`}>
                {isResource ? 'Borrow request' : 'Book session'}
              </span>
              <h2 className="display-md">
                {isResource ? 'Arrange a campus pickup' : 'Schedule a 1-on-1 slot'}
              </h2>
            </div>

            {isOwner ? (
              <div className="request-desk__notice">
                <p>This is your active listing. Manage incoming requests, pause availability, or edit details from your Workspace.</p>
                <Link to="/dashboard" className="btn btn--primary" style={{ width: '100%' }}>
                  Open Workspace
                </Link>
              </div>
            ) : existingRequest ? (
              <div className="existing-request">
                <div className="existing-request__badge">
                  <CheckCircle2 size={17} />
                  <span>Request {existingRequest.status}</span>
                </div>
                <div className="existing-request__meta">
                  <div>
                    <span className="spec-lbl">Handoff code</span>
                    <strong className="font-mono">{existingRequest.handoff_code}</strong>
                  </div>
                  <div>
                    <span className="spec-lbl">Window</span>
                    <strong>{existingRequest.proposed_window}</strong>
                  </div>
                  <div>
                    <span className="spec-lbl">Landmark</span>
                    <strong>{existingRequest.handoff_spot}</strong>
                  </div>
                </div>
                <Link
                  to={`/messages?request=${existingRequest.id}`}
                  className="btn btn--primary"
                  style={{ width: '100%' }}
                >
                  <MessageSquare size={15} />
                  Coordinate in Messages
                </Link>
              </div>
            ) : !user ? (
              <div className="request-desk__auth">
                <p>Sign in with your university .edu account to request gear or message {listing.owner_name.split(' ')[0]}.</p>
                <Link to="/auth" className="btn btn--primary" style={{ width: '100%' }}>
                  Sign in or join with .edu
                </Link>
                {demoUsers.length > 0 && (
                  <div className="quick-demo-box">
                    <span className="eyebrow">Quick demo student</span>
                    <div className="quick-demo-list">
                      {demoUsers
                        .filter((d) => d.id !== listing.owner_id)
                        .slice(0, 2)
                        .map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            className="btn btn--secondary btn--sm"
                            onClick={() =>
                              switchDemoUser(d.id).then(() => notify(`Signed in as ${d.name}`))
                            }
                          >
                            Continue as {d.name.split(' ')[0]}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <form className="request-form" onSubmit={handleRequestSubmit}>
                <div className="field">
                  <label className="field__label" htmlFor="proposed-window">
                    Preferred window
                  </label>
                  <div className="slot-chips">
                    {quickSlots.map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        className={`slot-chip ${proposedWindow === slot ? 'is-selected' : ''}`}
                        onClick={() => setProposedWindow(slot)}
                      >
                        {slot}
                      </button>
                    ))}
                  </div>
                  <input
                    id="proposed-window"
                    type="text"
                    className="input"
                    value={proposedWindow}
                    onChange={(e) => setProposedWindow(e.target.value)}
                    required
                  />
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="handoff-spot">
                    Campus handoff landmark
                  </label>
                  <input
                    id="handoff-spot"
                    type="text"
                    className="input"
                    value={handoffSpot}
                    onChange={(e) => setHandoffSpot(e.target.value)}
                    required
                  />
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="request-note">
                    Note to {listing.owner_name.split(' ')[0]}
                    <span className="field__hint">Optional</span>
                  </label>
                  <textarea
                    id="request-note"
                    className="textarea"
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={
                      isResource
                        ? 'Mention the class or project you need it for and when you can drop it back.'
                        : 'Share what topic or draft section you would like to focus on.'
                    }
                  />
                </div>

                {failsRelGate && (
                  <div className="care-callout" role="alert">
                    <AlertTriangle size={16} />
                    <div>
                      <strong>Reliability requirement ({minRel}%+)</strong>
                      <p>
                        Your current Return Reliability is {viewerRel?.scorePercent}%. Complete on-time returns to
                        unlock this item.
                      </p>
                    </div>
                  </div>
                )}

                {formError && (
                  <div className="form-error-note" role="alert">
                    {formError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || failsRelGate || (isResource && listing.status === 'borrowed')}
                  className={`btn btn--lg ${isResource ? 'btn--terracotta' : 'btn--primary'}`}
                  style={{ width: '100%' }}
                >
                  {submitting && <span className="btn__spinner" aria-hidden="true" />}
                  {submitting
                    ? 'Sending request…'
                    : isResource && listing.status === 'borrowed'
                    ? 'Currently on loan'
                    : isResource
                    ? `Send borrow request (${listing.credit_cost ?? 15} cr escrow)`
                    : 'Request peer session'}
                </button>
                <p className="request-desk__footnote">
                  Zero platform fees. You will receive a handoff reference code to coordinate on campus.
                </p>
              </form>
            )}
          </div>
        </aside>
      </div>

      {otherListings.length > 0 && (
        <section className="more-from-owner">
          <div className="section-head" style={{ marginBottom: 18 }}>
            <div>
              <span className="eyebrow">Same campus peer</span>
              <h2 className="display-md">Also shared by {listing.owner_name}</h2>
            </div>
          </div>
          <div className="more-grid">
            {otherListings.map((item) => (
              <ListingCard key={item.id} listing={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
