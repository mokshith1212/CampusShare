import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, Clock, MapPin, ShieldCheck, ArrowUpRight, BookOpen } from 'lucide-react';
import { api } from '../api/client';
import { Listing } from '../types';
import { EmptyState } from '../components/EmptyState';
import { SkeletonCard } from '../components/SkeletonCard';
import './CatalogModes.css';

const SUBJECTS = ['All', 'Python Programming', 'C Programming', 'Java & Mathematics', 'Web Development', 'UI/UX Design', 'Database Management'];
const LEVELS = ['All', 'Introductory', 'Intermediate', 'All Levels'];

export function SkillsPage() {
  const [skills, setSkills] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState('All');
  const [level, setLevel] = useState('All');
  const [q, setQ] = useState('');
  const navigate = useNavigate();

  const loadSkills = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ type: 'skill' });
      if (subject !== 'All') qs.set('category', subject);
      if (level !== 'All') qs.set('level', level);
      if (q.trim()) qs.set('q', q.trim());
      const res = await api<{ listings: Listing[] }>(`/api/listings?${qs.toString()}`);
      setSkills(res.listings);
    } finally {
      setLoading(false);
    }
  }, [subject, level, q]);

  useEffect(() => {
    const t = setTimeout(loadSkills, 180);
    return () => clearTimeout(t);
  }, [loadSkills]);

  return (
    <div className="container mode-page">
      {/* Editorial Two-Column Directory Intro */}
      <section className="skills-intro">
        <div>
          <h1 className="display-lg">SIT Skill Exchange</h1>
          <p className="lead-copy" style={{ marginTop: 8 }}>
            Focused 40-minute peer sessions across CSE, ISE, and ECE at Srinivas Institute of Technology—covering
            programming labs, DBMS schemas, UI/UX wireframes, and semester exam prep.
          </p>
        </div>
        <div className="skills-intro__aside linen-panel">
          <div className="skills-intro__stat">
            <strong className="font-serif">{skills.length}</strong>
            <span>active student mentors this week</span>
          </div>
          <Link to="/post" className="btn btn--primary btn--sm">
            Offer a skill session
          </Link>
        </div>
      </section>

      <div className="skills-layout">
        {/* Left Sticky Roster Filter */}
        <aside className="skills-filters">
          <div className="field">
            <label className="field__label" htmlFor="skill-search">
              Find topic or mentor
            </label>
            <div className="browse-search-wrap">
              <Search size={15} className="browse-search-icon" />
              <input
                id="skill-search"
                className="input browse-search-input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="e.g., Python, SQL joins, pointers…"
              />
            </div>
          </div>

          <div className="filter-group">
            <div className="filter-group__label">Department</div>
            <div className="filter-vertical-list">
              {SUBJECTS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`filter-row-btn ${subject === s ? 'is-active' : ''}`}
                  onClick={() => setSubject(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="filter-group">
            <div className="filter-group__label">Level</div>
            <div className="filter-chip-wrap">
              {LEVELS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  className={`cat-pill ${level === lvl ? 'is-active' : ''}`}
                  onClick={() => setLevel(lvl)}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Open Hairline-Separated Mentor Roster */}
        <div className="skills-roster">
          {loading ? (
            <div aria-busy="true" aria-label="Loading peer skills">
              {[1, 2, 3].map((n) => (
                <SkeletonCard key={n} variant="row" />
              ))}
            </div>
          ) : skills.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title="No listings here yet. Maybe yours should be the first."
              description="Try another subject filter or share a course topic you feel confident walking classmates through."
              action={
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => {
                    setSubject('All');
                    setLevel('All');
                    setQ('');
                  }}
                >
                  Show all peer skills
                </button>
              }
            />
          ) : (
            skills.map((skill) => (
              <article
                key={skill.id}
                className="mentor-entry"
                onClick={() => navigate(`/listings/${skill.id}`)}
              >
                <div className="mentor-entry__person">
                  <div className="mentor-avatar">{skill.owner_initials}</div>
                  <div>
                    <div className="mentor-name">
                      {skill.owner_name}
                      {skill.owner_verified && <ShieldCheck size={13} className="verified-icon" />}
                    </div>
                    <div className="mentor-major">
                      {skill.owner_major} · {skill.owner_grad_year}
                    </div>
                    {skill.availability_note && (
                      <div className="mentor-avail-side">Free: {skill.availability_note}</div>
                    )}
                  </div>
                </div>

                <div className="mentor-entry__content">
                  <div className="mentor-row__meta">
                    <span className="mentor-subject-text">{skill.category}</span>
                    {skill.level && <span className="mentor-level">· {skill.level}</span>}
                    <span className="font-mono mentor-time">
                      <Clock size={12} /> {skill.session_minutes} min
                    </span>
                  </div>

                  <h2 className="font-serif mentor-row__title">
                    <Link to={`/listings/${skill.id}`} onClick={(e) => e.stopPropagation()}>
                      {skill.title}
                    </Link>
                  </h2>

                  <p className="mentor-row__desc">{skill.description}</p>

                  <div className="mentor-entry__foot">
                    <span className="mentor-format">
                      <MapPin size={13} /> {skill.format} · {skill.pickup_zone}
                    </span>

                    <Link
                      to={`/listings/${skill.id}`}
                      className="inline-link inline-link--forest"
                      onClick={(e) => e.stopPropagation()}
                    >
                      Book slot <ArrowUpRight size={14} />
                    </Link>
                  </div>
                </div>
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
