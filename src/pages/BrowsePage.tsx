import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Search, RotateCcw, Compass, X } from 'lucide-react';
import { api } from '../api/client';
import { Listing } from '../types';
import { ListingCard } from '../components/ListingCard';
import { SkeletonCard } from '../components/SkeletonCard';
import { EmptyState } from '../components/EmptyState';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import './BrowsePage.css';
import '../styles/features.css';

const RESOURCE_CATEGORIES = ['All', 'Lab & Electronics', 'Calculators & Study Gear', 'Networking & Textbooks'];
const SKILL_CATEGORIES = ['All', 'Python Programming', 'C Programming', 'Java & Mathematics', 'Web Development', 'UI/UX Design', 'Database Management'];
const ZONES = ['All', 'SIT Central Library', 'CSE Block', 'ECE & Makerspace Lab', 'Main Academic Block', 'Valachil Campus'];

export function BrowsePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [listings, setListings] = useState<Listing[]>([]);
  const [recs, setRecs] = useState<{
    skills: { targetKey: string; reason: string; listing: Listing }[];
    resources: { targetKey: string; reason: string; listing: Listing }[];
    tutors: { targetKey: string; reason: string; tutor: { id: number; name: string; major: string } }[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const { user } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const typeFilter = (searchParams.get('type') as 'all' | 'resource' | 'skill') || 'all';
  const categoryFilter = searchParams.get('category') || 'All';
  const zoneFilter = searchParams.get('zone') || 'All';
  const onlyAvailable = searchParams.get('available') === '1';
  const sortBy = searchParams.get('sort') || 'recent';
  const [queryText, setQueryText] = useState(searchParams.get('q') || '');

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'All' || value === 'all' || value === 'recent') {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    if (key === 'type') {
      next.delete('category');
    }
    setSearchParams(next, { replace: true });
  };

  const fetchListings = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (typeFilter !== 'all') qs.set('type', typeFilter);
      if (categoryFilter !== 'All') qs.set('category', categoryFilter);
      if (zoneFilter !== 'All') qs.set('zone', zoneFilter);
      if (onlyAvailable) qs.set('status', 'available');
      if (sortBy !== 'recent') qs.set('sort', sortBy);
      const qVal = searchParams.get('q');
      if (qVal) qs.set('q', qVal);

      const data = await api<{ listings: Listing[] }>(`/api/listings?${qs.toString()}`);
      setListings(data.listings);
    } catch {
      notify('Could not load campus listings', 'error');
    } finally {
      setLoading(false);
    }
  }, [typeFilter, categoryFilter, zoneFilter, onlyAvailable, sortBy, searchParams, notify]);

  useEffect(() => {
    fetchListings();
  }, [fetchListings, user]);

  useEffect(() => {
    if (!user) {
      setRecs(null);
      return;
    }
    api<typeof recs>('/api/discover/recommendations')
      .then(setRecs)
      .catch(() => {});
  }, [user]);

  const handleDismissRec = async (targetKey: string) => {
    await api('/api/discover/dismiss', {
      method: 'POST',
      body: JSON.stringify({ targetKey }),
    }).catch(() => {});
    setRecs((prev) =>
      prev
        ? {
            skills: prev.skills.filter((s) => s.targetKey !== targetKey),
            resources: prev.resources.filter((r) => r.targetKey !== targetKey),
            tutors: prev.tutors.filter((t) => t.targetKey !== targetKey),
          }
        : null
    );
  };

  useEffect(() => {
    const t = setTimeout(() => {
      const current = searchParams.get('q') || '';
      if (queryText !== current) {
        const next = new URLSearchParams(searchParams);
        if (queryText.trim()) next.set('q', queryText.trim());
        else next.delete('q');
        setSearchParams(next, { replace: true });
      }
    }, 240);
    return () => clearTimeout(t);
  }, [queryText, searchParams, setSearchParams]);

  const handleToggleBookmark = async (listingId: number) => {
    if (!user) {
      notify('Sign in with your .edu account to save listings.', 'error');
      navigate('/auth');
      return;
    }
    try {
      const res = await api<{ bookmarked: boolean }>(`/api/bookmarks/${listingId}`, { method: 'POST' });
      setListings((prev) =>
        prev.map((item) => (item.id === listingId ? { ...item, is_bookmarked: res.bookmarked } : item))
      );
      notify(res.bookmarked ? 'Saved to your Workspace' : 'Removed from saved listings');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bookmark update failed', 'error');
    }
  };

  const resetFilters = () => {
    setQueryText('');
    setSearchParams({}, { replace: true });
  };

  const categories =
    typeFilter === 'resource'
      ? RESOURCE_CATEGORIES
      : typeFilter === 'skill'
      ? SKILL_CATEGORIES
      : ['All', 'Lab & Electronics', 'Calculators & Study Gear', 'Networking & Textbooks', 'Python Programming', 'Web Development', 'UI/UX Design', 'Database Management'];

  return (
    <div className="browse-page container">
      {/* Search-First Catalog Band */}
      <section className="explore-search-band">
        <div className="explore-search-band__top">
          <h1 className="display-md">Explore campus catalog</h1>
          <span className="explore-count">
            {loading ? 'Updating…' : `${listings.length} ${listings.length === 1 ? 'listing' : 'listings'}`}
          </span>
        </div>

        <div className="explore-search-row">
          <div className="browse-search-wrap explore-search-main">
            <Search size={17} className="browse-search-icon" />
            <input
              type="text"
              className="input browse-search-input explore-input"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search Arduino Uno, Casio calculator, Python, DBMS, or a classmate…"
              aria-label="Search catalog"
            />
          </div>

          <div className="type-segmented" role="tablist" aria-label="Filter by listing type">
            <button
              type="button"
              role="tab"
              aria-selected={typeFilter === 'all'}
              className={`seg-btn ${typeFilter === 'all' ? 'is-active' : ''}`}
              onClick={() => updateParam('type', 'all')}
            >
              All
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={typeFilter === 'resource'}
              className={`seg-btn seg-btn--gear ${typeFilter === 'resource' ? 'is-active' : ''}`}
              onClick={() => updateParam('type', 'resource')}
            >
              Resources
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={typeFilter === 'skill'}
              className={`seg-btn seg-btn--skill ${typeFilter === 'skill' ? 'is-active' : ''}`}
              onClick={() => updateParam('type', 'skill')}
            >
              Peer Skills
            </button>
          </div>
        </div>

        <div className="explore-filters-line">
          <div className="category-scroll" role="group" aria-label="Filter by subject">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`cat-pill ${categoryFilter === cat ? 'is-active' : ''}`}
                onClick={() => updateParam('category', cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="browse-selects">
            <select
              className="select select--compact"
              value={zoneFilter}
              onChange={(e) => updateParam('zone', e.target.value)}
              aria-label="Filter by campus zone"
            >
              {ZONES.map((z) => (
                <option key={z} value={z}>
                  {z === 'All' ? 'All campus spots' : z}
                </option>
              ))}
            </select>

            <select
              className="select select--compact"
              value={sortBy}
              onChange={(e) => updateParam('sort', e.target.value)}
              aria-label="Sort listings"
            >
              <option value="recent">Recent</option>
              <option value="available">Available first</option>
              <option value="title">Title (A–Z)</option>
            </select>

            <label className="avail-check">
              <input
                type="checkbox"
                checked={onlyAvailable}
                onChange={(e) => updateParam('available', e.target.checked ? '1' : '')}
              />
              <span>Available now</span>
            </label>
          </div>
        </div>
      </section>

      {recs && (recs.skills.length > 0 || recs.resources.length > 0 || recs.tutors.length > 0) && (
        <section className="rec-strip linen-panel" aria-label="Recommended for your subjects">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <span className="eyebrow eyebrow--forest">Matched to your profile &amp; campus spot</span>
              <h2 className="display-md">Recommended for you</h2>
            </div>
            <Link to="/profile" className="inline-link inline-link--forest" style={{ fontSize: 13 }}>
              Edit interests
            </Link>
          </div>

          <div className="rec-strip__grid">
            {recs.resources.slice(0, 1).map((r) => (
              <div key={r.targetKey} className="rec-mini">
                <div className="rec-mini__top">
                  <span className="tag tag--resource">Resource you may need</span>
                  <button type="button" className="rec-dismiss" onClick={() => handleDismissRec(r.targetKey)} aria-label="Dismiss recommendation">
                    <X size={14} />
                  </button>
                </div>
                <Link to={`/listings/${r.listing.id}`} className="rec-mini__title">{r.listing.title}</Link>
                <span className="rec-mini__reason">{r.reason}</span>
              </div>
            ))}

            {recs.skills.slice(0, 1).map((s) => (
              <div key={s.targetKey} className="rec-mini">
                <div className="rec-mini__top">
                  <span className="tag tag--skill">Skill you might want</span>
                  <button type="button" className="rec-dismiss" onClick={() => handleDismissRec(s.targetKey)} aria-label="Dismiss recommendation">
                    <X size={14} />
                  </button>
                </div>
                <Link to={`/listings/${s.listing.id}`} className="rec-mini__title">{s.listing.title}</Link>
                <span className="rec-mini__reason">{s.reason}</span>
              </div>
            ))}

            {recs.tutors.slice(0, 1).map((t) => (
              <div key={t.targetKey} className="rec-mini">
                <div className="rec-mini__top">
                  <span className="tag tag--available">Peer tutor available</span>
                  <button type="button" className="rec-dismiss" onClick={() => handleDismissRec(t.targetKey)} aria-label="Dismiss recommendation">
                    <X size={14} />
                  </button>
                </div>
                <Link to="/skills" className="rec-mini__title">{t.tutor.name}</Link>
                <span className="rec-mini__reason">{t.reason}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <div className="browse-grid" aria-busy="true" aria-label="Loading campus listings">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <SkeletonCard key={n} variant="grid" />
          ))}
        </div>
      ) : listings.length === 0 ? (
        <EmptyState
          icon={Compass}
          title="No listings match those filters"
          description="Try clearing the search query or checking another campus building."
          action={
            <button type="button" className="btn btn--secondary" onClick={resetFilters}>
              <RotateCcw size={15} />
              Reset filters
            </button>
          }
        />
      ) : (
        <div className="browse-grid">
          {listings.map((listing) => (
            <ListingCard
              key={listing.id}
              listing={listing}
              onToggleBookmark={handleToggleBookmark}
            />
          ))}
        </div>
      )}
    </div>
  );
}
