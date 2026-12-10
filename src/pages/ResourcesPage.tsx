import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, Wrench, Bookmark, MapPin, ArrowUpRight } from 'lucide-react';
import { api } from '../api/client';
import { Listing } from '../types';
import { EmptyState } from '../components/EmptyState';
import { SkeletonCard } from '../components/SkeletonCard';
import { SafeImage } from '../components/SafeImage';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import './CatalogModes.css';

const BUILDINGS = ['All', 'SIT Central Library', 'CSE Block', 'ECE & Makerspace Lab', 'Main Academic Block', 'Valachil Campus'];
const RESOURCE_CATS = ['All', 'Lab & Electronics', 'Calculators & Study Gear', 'Networking & Textbooks'];

export function ResourcesPage() {
  const [items, setItems] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [zone, setZone] = useState('All');
  const [category, setCategory] = useState('All');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [q, setQ] = useState('');
  const { user } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const loadResources = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ type: 'resource' });
      if (zone !== 'All') qs.set('zone', zone);
      if (category !== 'All') qs.set('category', category);
      if (onlyAvailable) qs.set('status', 'available');
      if (q.trim()) qs.set('q', q.trim());
      const res = await api<{ listings: Listing[] }>(`/api/listings?${qs.toString()}`);
      setItems(res.listings);
    } finally {
      setLoading(false);
    }
  }, [zone, category, onlyAvailable, q]);

  useEffect(() => {
    const t = setTimeout(loadResources, 180);
    return () => clearTimeout(t);
  }, [loadResources, user]);

  const handleToggleBookmark = async (e: React.MouseEvent, listingId: number) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      notify('Sign in with your .edu account to save listings.', 'error');
      navigate('/auth');
      return;
    }
    try {
      const res = await api<{ bookmarked: boolean }>(`/api/bookmarks/${listingId}`, { method: 'POST' });
      setItems((prev) =>
        prev.map((item) => (item.id === listingId ? { ...item, is_bookmarked: res.bookmarked } : item))
      );
      notify(res.bookmarked ? 'Saved to your Workspace' : 'Removed from saved listings');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bookmark update failed', 'error');
    }
  };

  return (
    <div className="container mode-page">
      {/* Building-First Shelf Selector */}
      <section className="shelf-top-band">
        <div className="shelf-top-band__row">
          <div>
            <h1 className="display-lg">Equipment &amp; Course Editions</h1>
            <p className="shelf-sub">Pick up by campus building—zero deposits or rental fees.</p>
          </div>
          <Link to="/post" className="btn btn--terracotta">
            Lend an item
          </Link>
        </div>

        <div className="building-tabs" role="tablist" aria-label="Filter by campus building">
          {BUILDINGS.map((b) => (
            <button
              key={b}
              type="button"
              role="tab"
              aria-selected={zone === b}
              className={`building-tab ${zone === b ? 'is-active' : ''}`}
              onClick={() => setZone(b)}
            >
              {b === 'All' ? 'All buildings' : b}
            </button>
          ))}
        </div>

        <div className="resource-filter-bar">
          <div className="browse-search-wrap" style={{ flex: 1, maxWidth: 340 }}>
            <Search size={15} className="browse-search-icon" />
            <input
              className="input browse-search-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search Arduino, calculator, multimeter, breadboard…"
              aria-label="Search physical resources"
            />
          </div>

          <select
            aria-label="Filter by equipment category"
            className="select select--compact"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {RESOURCE_CATS.map((cat) => (
              <option key={cat} value={cat}>
                {cat === 'All' ? 'All categories' : cat}
              </option>
            ))}
          </select>

          <label className="avail-check">
            <input
              type="checkbox"
              checked={onlyAvailable}
              onChange={(e) => setOnlyAvailable(e.target.checked)}
            />
            <span>Available now</span>
          </label>
        </div>
      </section>

      {/* Large 2-Column Photo-Forward Equipment Shelf */}
      {loading ? (
        <div className="shelf-grid" aria-busy="true" aria-label="Loading resources">
          {[1, 2, 3, 4].map((n) => (
            <SkeletonCard key={n} variant="grid" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Wrench}
          title="No listings here yet. Maybe yours should be the first."
          description="Nothing matches that building or equipment filter right now—try viewing all buildings."
          action={
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                setZone('All');
                setCategory('All');
                setOnlyAvailable(false);
                setQ('');
              }}
            >
              Show all resources
            </button>
          }
        />
      ) : (
        <div className="shelf-grid">
          {items.map((item) => (
            <Link key={item.id} to={`/listings/${item.id}`} className="shelf-plate paper-panel">
              <div className="shelf-plate__media">
                <SafeImage src={item.image_url || '/images/gear-arduino.jpg'} alt={item.title} loading="lazy" />
                <button
                  type="button"
                  className={`card__bookmark ${item.is_bookmarked ? 'is-saved' : ''}`}
                  onClick={(e) => handleToggleBookmark(e, item.id)}
                  aria-label={item.is_bookmarked ? 'Remove bookmark' : 'Save item'}
                >
                  <Bookmark size={14} fill={item.is_bookmarked ? 'currentColor' : 'none'} />
                </button>
              </div>

              <div className="shelf-plate__body">
                <div className="shelf-plate__meta">
                  <span className="card__type-note">{item.category}</span>
                  <span className={`card__status-text ${item.status === 'available' ? 'is-ok' : 'is-busy'}`}>
                    {item.status === 'available' ? 'Ready to borrow' : 'On loan'}
                  </span>
                </div>

                <h2 className="font-serif shelf-plate__title">{item.title}</h2>
                <p className="shelf-plate__desc">{item.description}</p>

                <div className="shelf-plate__facts">
                  <div>
                    <span className="spec-lbl">Condition</span>
                    <span className="spec-val">{item.condition || 'Gently Used'}</span>
                  </div>
                  <div>
                    <span className="spec-lbl">Max loan</span>
                    <span className="spec-val">{item.loan_days || 4} days</span>
                  </div>
                  <div>
                    <span className="spec-lbl">Location</span>
                    <span className="spec-val font-mono">{item.zone_code}</span>
                  </div>
                </div>

                <div className="shelf-plate__foot">
                  <span className="shelf-plate__owner">
                    <MapPin size={13} />
                    {item.owner_name} · {item.pickup_zone}
                  </span>
                  <span className="card__action-hint">
                    Borrow <ArrowUpRight size={13} />
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
