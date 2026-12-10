import React from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Clock, MapPin, ShieldCheck, ArrowUpRight } from 'lucide-react';
import { Listing } from '../types';
import { SafeImage } from './SafeImage';
import './ListingCard.css';

interface ListingCardProps {
  listing: Listing;
  onToggleBookmark?: (listingId: number) => void;
}

export function ListingCard({ listing, onToggleBookmark }: ListingCardProps) {
  const isResource = listing.type === 'resource';

  const handleBookmarkClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onToggleBookmark?.(listing.id);
  };

  if (isResource) {
    return (
      <article className="card card--resource">
        <Link to={`/listings/${listing.id}`} className="card__link-wrap">
          <div className="card__media">
            <SafeImage
              src={listing.image_url || '/images/gear-arduino.jpg'}
              alt={listing.title}
              loading="lazy"
            />
            {onToggleBookmark && (
              <button
                type="button"
                className={`card__bookmark ${listing.is_bookmarked ? 'is-saved' : ''}`}
                onClick={handleBookmarkClick}
                aria-label={listing.is_bookmarked ? 'Remove bookmark' : 'Save listing'}
                title={listing.is_bookmarked ? 'Saved to Workspace' : 'Save to Workspace'}
              >
                <Bookmark size={14} fill={listing.is_bookmarked ? 'currentColor' : 'none'} />
              </button>
            )}
          </div>

          <div className="card__body">
            <div className="card__meta-line">
              <span className="card__type-note">{listing.category}</span>
              <span className={`card__status-text ${listing.status === 'available' ? 'is-ok' : 'is-busy'}`}>
                {listing.status === 'available' ? 'Available' : 'On loan'}
              </span>
            </div>

            <h3 className="card__title">{listing.title}</h3>
            <p className="card__desc">{listing.description}</p>

            <div className="card__specs">
              <span>{listing.condition || 'Gently Used'}</span>
              <span className="spec-sep" aria-hidden="true">·</span>
              <span>Up to {listing.loan_days || 4} days</span>
              <span className="spec-sep" aria-hidden="true">·</span>
              <span className="font-mono">{listing.credit_cost ?? 15} cr</span>
              {Number(listing.min_reliability) > 0 && (
                <>
                  <span className="spec-sep" aria-hidden="true">·</span>
                  <span>{listing.min_reliability}%+ rel</span>
                </>
              )}
            </div>
          </div>

          <div className="card__footer">
            <div className="card__owner">
              <span className="avatar-chip">{listing.owner_initials}</span>
              <span className="card__owner-meta">
                <span className="card__owner-name">{listing.owner_name}</span>
                <span className="card__owner-sub">{listing.pickup_zone.split('·')[0].trim()}</span>
              </span>
            </div>
            <span className="card__action-hint">
              Details <ArrowUpRight size={13} />
            </span>
          </div>
        </Link>
      </article>
    );
  }

  // Skill Card — People & Expertise first
  return (
    <article className="card card--skill">
      <Link to={`/listings/${listing.id}`} className="card__link-wrap">
        <div className="skill-card__person-head">
          <div className="card__owner">
            <span className="avatar-chip avatar-chip--sage">{listing.owner_initials}</span>
            <span className="card__owner-meta">
              <span className="card__owner-name">
                {listing.owner_name}
                {listing.owner_verified && (
                  <ShieldCheck size={13} className="verified-icon" aria-label="Verified .edu student" />
                )}
              </span>
              <span className="card__owner-sub">{listing.owner_major}</span>
            </span>
          </div>

          <div className="skill-card__head-right">
            <span className="skill-card__duration">
              <Clock size={12} />
              {listing.session_minutes || 45}m
            </span>
            {onToggleBookmark && (
              <button
                type="button"
                className={`card__bookmark card__bookmark--inline ${listing.is_bookmarked ? 'is-saved' : ''}`}
                onClick={handleBookmarkClick}
                aria-label={listing.is_bookmarked ? 'Remove bookmark' : 'Save listing'}
                title={listing.is_bookmarked ? 'Saved to Workspace' : 'Save to Workspace'}
              >
                <Bookmark size={14} fill={listing.is_bookmarked ? 'currentColor' : 'none'} />
              </button>
            )}
          </div>
        </div>

        <div className="card__body card__body--skill">
          <div className="skill-card__subject">
            <span>{listing.category}</span>
            {listing.level && (
              <>
                <span className="spec-sep" aria-hidden="true">·</span>
                <span>{listing.level}</span>
              </>
            )}
          </div>

          <h3 className="card__title card__title--skill">{listing.title}</h3>
          <p className="card__desc">{listing.description}</p>

          {listing.topics && listing.topics.length > 0 && (
            <div className="skill-card__topics">
              {listing.topics.slice(0, 3).map((topic) => (
                <span key={topic} className="topic-chip">
                  {topic}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="card__footer card__footer--skill">
          <span className="skill-card__meta-item">
            <MapPin size={13} />
            <span>{listing.format || listing.pickup_zone}</span>
          </span>
          <span className="skill-card__cta-hint">
            Request <ArrowUpRight size={13} />
          </span>
        </div>
      </Link>
    </article>
  );
}
