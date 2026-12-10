import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Search, MapPin, Clock, ShieldCheck, ArrowUpRight } from 'lucide-react';
import { api } from '../api/client';
import { CampusStats, Listing } from '../types';
import { ListingCard } from '../components/ListingCard';
import { SafeImage } from '../components/SafeImage';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import './LandingPage.css';

export function LandingPage() {
  const [query, setQuery] = useState('');
  const [searchType, setSearchType] = useState<'all' | 'resource' | 'skill'>('all');
  const [listings, setListings] = useState<Listing[]>([]);
  const [stats, setStats] = useState<CampusStats | null>(null);
  const { user } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    api<{ listings: Listing[] }>('/api/listings?limit=11')
      .then((d) => setListings(d.listings))
      .catch(() => {});
    api<CampusStats>('/api/stats')
      .then(setStats)
      .catch(() => {});
  }, [user]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (searchType !== 'all') params.set('type', searchType);
    navigate(`/browse?${params.toString()}`);
  };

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
      notify(err instanceof Error ? err.message : 'Could not update bookmark', 'error');
    }
  };

  const resourcePicks = listings.filter((l) => l.type === 'resource').slice(0, 2);
  const skillPicks = listings.filter((l) => l.type === 'skill').slice(0, 3);
  const bulletinRows = listings.slice(0, 6);
  const spotlightItem = listings.find((l) => l.type === 'resource' && l.status === 'available') || listings[0];

  return (
    <div className="landing">
      {/* Editorial Asymmetric Hero */}
      <section className="hero">
        <div className="container hero__grid">
          <div className="hero__content">
            <p className="eyebrow eyebrow--forest hero__eyebrow">
              Srinivas Institute of Technology (SIT) · Valachil, Mangaluru
            </p>

            <h1 className="display-xl hero__title">
              Borrow the lab kit. <em>Share what you know.</em>
            </h1>

            <p className="lead-copy hero__lead">
              A student-built lending shelf and peer skill board for SIT Valachil—so calculators, Arduino kits, and
              course know-how stay circulating between semesters.
            </p>

            <form className="hero-search" onSubmit={handleSearchSubmit}>
              <div className="hero-search__tabs" role="group" aria-label="Filter search type">
                <button
                  type="button"
                  className={`hero-tab ${searchType === 'all' ? 'is-active' : ''}`}
                  onClick={() => setSearchType('all')}
                >
                  Everything
                </button>
                <button
                  type="button"
                  className={`hero-tab ${searchType === 'resource' ? 'is-active' : ''}`}
                  onClick={() => setSearchType('resource')}
                >
                  Resources
                </button>
                <button
                  type="button"
                  className={`hero-tab ${searchType === 'skill' ? 'is-active' : ''}`}
                  onClick={() => setSearchType('skill')}
                >
                  Peer Skills
                </button>
              </div>

              <div className="hero-search__bar">
                <Search size={17} className="hero-search__icon" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search Arduino Uno, Casio calculator, Python, DBMS…"
                  aria-label="Search CampusShare listings"
                  className="hero-search__input"
                />
                <button type="submit" className="btn btn--primary hero-search__btn">
                  Explore
                  <ArrowRight size={15} />
                </button>
              </div>
            </form>

            <div className="hero-ledger" aria-label="Live campus inventory">
              <span>
                <strong>{stats?.activeResources ?? 5}</strong> physical items on shelf
              </span>
              <span className="ledger-sep" aria-hidden="true">·</span>
              <span>
                <strong>{stats?.activeSkills ?? 6}</strong> peer study sessions
              </span>
              <span className="ledger-sep" aria-hidden="true">·</span>
              <span>
                <strong>{stats?.zonesCount ?? 8}</strong> campus pickup spots
              </span>
            </div>
          </div>

          <figure className="hero-photo">
            <SafeImage
              src="/images/sit-cse-lab.jpg"
              alt="Students and instructor inside a programming laboratory at Srinivas Institute of Technology, Valachil"
            />
            <figcaption className="hero-photo__caption">
              <MapPin size={13} />
              <span>Srinivas Institute of Technology (SIT), Valachil · In-person handoffs around CSE Block &amp; Library</span>
            </figcaption>
          </figure>
        </div>
      </section>

      {/* Asymmetric Two-Logic Showcase: Resource Plates (7) vs Skill Ledger (5) */}
      <section className="commons-split">
        <div className="container commons-split__grid">
          <div className="commons-resources">
            <div className="commons-block-head">
              <div>
                <span className="eyebrow eyebrow--terracotta">Resource lending</span>
                <h2 className="display-md">Equipment you need for a week, not a lifetime</h2>
              </div>
              <Link to="/resources" className="inline-link inline-link--terracotta">
                All resources <ArrowRight size={14} />
              </Link>
            </div>

            <div className="commons-resources__pair">
              {resourcePicks.map((item) => (
                <ListingCard
                  key={item.id}
                  listing={item}
                  onToggleBookmark={handleToggleBookmark}
                />
              ))}
            </div>
          </div>

          <aside className="commons-skills linen-panel">
            <div className="commons-block-head">
              <div>
                <span className="eyebrow eyebrow--forest">Skill exchange</span>
                <h2 className="display-md">Forty-minute sessions with peers who took the course</h2>
              </div>
            </div>

            <div className="skill-ledger-list">
              {skillPicks.map((skill) => (
                <Link key={skill.id} to={`/listings/${skill.id}`} className="skill-ledger-row">
                  <div className="skill-ledger-row__top">
                    <span className="skill-ledger-row__mentor">
                      {skill.owner_name} · {skill.owner_major}
                    </span>
                    <span className="font-mono skill-ledger-row__time">
                      <Clock size={11} /> {skill.session_minutes}m
                    </span>
                  </div>
                  <div className="skill-ledger-row__title font-serif">{skill.title}</div>
                  <div className="skill-ledger-row__meta">
                    <span>{skill.format}</span>
                    <span>{skill.availability_note}</span>
                  </div>
                </Link>
              ))}
            </div>

            <Link to="/skills" className="inline-link inline-link--forest">
              Browse all peer skills <ArrowRight size={14} />
            </Link>
          </aside>
        </div>
      </section>

      {/* Editorial Campus Bulletin (Distinct from Explore's 3-col grid!) */}
      <section className="bulletin-section">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Campus bulletin</span>
              <h2 className="display-lg">Live index across buildings</h2>
            </div>
            <Link to="/browse" className="btn btn--secondary">
              Open full catalog
              <ArrowRight size={15} />
            </Link>
          </div>

          <div className="bulletin-grid">
            {spotlightItem && (
              <Link to={`/listings/${spotlightItem.id}`} className="bulletin-spotlight paper-panel">
                <div className="bulletin-spotlight__img">
                  <SafeImage
                    src={spotlightItem.image_url || '/images/gear-arduino.jpg'}
                    alt={spotlightItem.title}
                  />
                </div>
                <div className="bulletin-spotlight__body">
                  <span className="eyebrow eyebrow--terracotta">Spotlight · {spotlightItem.category}</span>
                  <h3 className="font-serif bulletin-spotlight__title">{spotlightItem.title}</h3>
                  <p className="bulletin-spotlight__desc">{spotlightItem.description}</p>
                  <div className="bulletin-spotlight__foot">
                    <span>{spotlightItem.owner_name} · {spotlightItem.pickup_zone}</span>
                    <span className="inline-link inline-link--forest">
                      Request <ArrowUpRight size={14} />
                    </span>
                  </div>
                </div>
              </Link>
            )}

            <div className="bulletin-index">
              {bulletinRows.map((row) => (
                <Link key={row.id} to={`/listings/${row.id}`} className="bulletin-row">
                  <div className="bulletin-row__type">
                    <span className={`bulletin-dot ${row.type === 'resource' ? 'is-gear' : 'is-skill'}`} />
                    <span>{row.type === 'resource' ? 'Gear' : 'Skill'}</span>
                  </div>
                  <div className="bulletin-row__main">
                    <span className="bulletin-row__title">{row.title}</span>
                    <span className="bulletin-row__sub">
                      {row.owner_name} · {row.pickup_zone}
                    </span>
                  </div>
                  <div className="bulletin-row__right">
                    <span className="font-mono bulletin-row__code">{row.zone_code}</span>
                    <ArrowUpRight size={14} className="bulletin-row__arrow" />
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Campus Community & Etiquette — Asymmetric Photo + Editorial Rules */}
      <section className="community-band">
        <div className="container community-band__grid">
          <figure className="community-photo">
            <SafeImage
              src="/images/library-study.jpg"
              alt="College students working together with laptops and notebooks at a long library study table"
            />
            <figcaption className="community-photo__note">
              Collaborative study sessions and lab gear shared cleanly between classes.
            </figcaption>
          </figure>

          <div className="community-steps">
            <span className="eyebrow eyebrow--forest">Built for SIT schedules</span>
            <h2 className="display-lg">How a CampusShare handoff works</h2>

            <div className="etiquette-list">
              <div className="etiquette-row">
                <span className="etiquette-num font-mono">01</span>
                <div>
                  <h3>Find what you need near your block</h3>
                  <p>Filter by pickup spot—SIT Central Library, CSE Block, ECE Lab, or Main Academic Block.</p>
                </div>
              </div>

              <div className="etiquette-row">
                <span className="etiquette-num font-mono">02</span>
                <div>
                  <h3>Propose a pickup window and meet on campus</h3>
                  <p>
                    Each request generates a short handoff code (such as <span className="font-mono">CS-418</span>) and
                    opens a direct message thread.
                  </p>
                </div>
              </div>

              <div className="etiquette-row">
                <span className="etiquette-num font-mono">03</span>
                <div>
                  <h3>Return cleanly and leave a brief note</h3>
                  <p>Mark items returned when you hand them back, and share something from your own shelf when you can.</p>
                </div>
              </div>
            </div>

            <div className="community-trust-bar">
              <ShieldCheck size={17} color="#405B43" />
              <span>Restricted to verified .edu student accounts · Zero platform fees</span>
              <Link to="/post" className="btn btn--terracotta btn--sm" style={{ marginLeft: 'auto' }}>
                Post a listing
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
