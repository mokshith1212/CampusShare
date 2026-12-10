import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, Wrench } from 'lucide-react';
import { api } from '../api/client';
import { Listing, ListingType } from '../types';
import { ListingCard } from '../components/ListingCard';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { SignedOutGate } from '../components/SignedOutGate';
import './PostListingPage.css';

const RESOURCE_CATS = ['Lab & Electronics', 'Calculators & Study Gear', 'Networking & Textbooks'];
const SKILL_CATS = ['Python Programming', 'C Programming', 'Java & Mathematics', 'Web Development', 'UI/UX Design', 'Database Management', 'Video Editing', 'Graphic Design', 'Public Speaking'];

const PHOTO_PRESETS = [
  { label: 'Arduino Uno R3', url: '/images/gear-arduino.jpg' },
  { label: 'Scientific Calculator', url: '/images/gear-calculator.jpg' },
  { label: 'Digital Multimeter', url: '/images/gear-multimeter.jpg' },
  { label: 'Solderless Breadboard', url: '/images/gear-breadboard.jpg' },
  { label: 'Networking & Cables', url: '/images/gear-networking.jpg' },
];

const CAMPUS_SPOTS = [
  { label: 'SIT Central Library · Reading Room', code: 'LIB-101' },
  { label: 'CSE Block · 2nd Floor Lab', code: 'CSE-204' },
  { label: 'ECE & Makerspace Lab', code: 'ECE-108' },
  { label: 'Main Academic Block · Atrium', code: 'SIT-MAIN' },
  { label: 'Valachil Campus · Courtyard', code: 'SIT-YARD' },
];

export function PostListingPage() {
  const { user, loading: authLoading } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [type, setType] = useState<ListingType>('resource');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(RESOURCE_CATS[0]);
  const [description, setDescription] = useState('');
  const [spotIndex, setSpotIndex] = useState(0);

  // Resource fields
  const [condition, setCondition] = useState('Like New');
  const [loanDays, setLoanDays] = useState(4);
  const [creditCost, setCreditCost] = useState(15);
  const [minReliability, setMinReliability] = useState(0);
  const [imageUrl, setImageUrl] = useState(PHOTO_PRESETS[0].url);
  const [careNotes, setCareNotes] = useState('');

  // Skill fields
  const [sessionMinutes, setSessionMinutes] = useState(45);
  const [format, setFormat] = useState('In-person · Whiteboard');
  const [level, setLevel] = useState('Intermediate');
  const [topicsInput, setTopicsInput] = useState('Problem Sets, Exam Prep');
  const [availabilityNote, setAvailabilityNote] = useState('Tue & Thu 3:00–5:30 PM');

  const [submitting, setSubmitting] = useState(false);

  const handleTypeChange = (nextType: ListingType) => {
    setType(nextType);
    setCategory(nextType === 'resource' ? RESOURCE_CATS[0] : SKILL_CATS[0]);
  };

  const selectedSpot = CAMPUS_SPOTS[spotIndex] || CAMPUS_SPOTS[0];
  const parsedTopics = topicsInput
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);

  const previewListing: Listing = {
    id: 0,
    owner_id: user?.id || 1,
    owner_name: user?.name || 'Arjun Shetty',
    owner_initials: user?.initials || 'AS',
    owner_major: user?.major || 'Computer Science & Engineering',
    owner_grad_year: user?.grad_year || '3rd Year · B.E.',
    owner_verified: true,
    type,
    title: title.trim() || (type === 'resource' ? 'Casio FX-991EX Scientific Calculator' : 'Python Data Structures & Lab Prep'),
    category,
    description:
      description.trim() ||
      (type === 'resource'
        ? 'Clean scientific calculator with protective slide cover—handy for semester exams and lab calculations.'
        : 'Forty-five minute walkthrough covering lists, recursion, and debugging VTU CSE lab programs.'),
    status: 'available',
    pickup_zone: selectedSpot.label,
    zone_code: selectedSpot.code,
    condition: type === 'resource' ? condition : null,
    loan_days: type === 'resource' ? loanDays : null,
    credit_cost: type === 'resource' ? creditCost : 0,
    min_reliability: type === 'resource' ? minReliability : 0,
    image_url: type === 'resource' ? imageUrl : null,
    care_notes: type === 'resource' ? careNotes : null,
    session_minutes: type === 'skill' ? sessionMinutes : null,
    format: type === 'skill' ? format : null,
    level: type === 'skill' ? level : null,
    topics: type === 'skill' ? parsedTopics : [],
    availability_note: type === 'skill' ? availabilityNote : null,
    created_at: new Date().toISOString(),
    is_bookmarked: false,
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSubmitting(true);
    try {
      const res = await api<{ listing: Listing }>('/api/listings', {
        method: 'POST',
        body: JSON.stringify({
          type,
          title,
          category,
          description,
          pickup_zone: selectedSpot.label,
          zone_code: selectedSpot.code,
          condition,
          loan_days: loanDays,
          credit_cost: creditCost,
          min_reliability: minReliability,
          image_url: imageUrl,
          care_notes: careNotes,
          session_minutes: sessionMinutes,
          format,
          level,
          topics: parsedTopics,
          availability_note: availabilityNote,
        }),
      });
      notify('Published to the CampusShare catalog');
      navigate(`/listings/${res.listing.id}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not publish listing', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (!authLoading && !user) {
    return (
      <SignedOutGate
        eyebrow="Post a listing"
        title="Sign in before sharing with campus"
        description="Every listing shows your verified .edu student profile and campus building code."
      />
    );
  }

  return (
    <div className="container post-page">
      <div className="post-top-strip">
        <div>
          <h1 className="display-md">New campus listing</h1>
          <p className="post-header__sub">
            Lend physical gear or offer a 1-on-1 study session to verified peers.
          </p>
        </div>
        <Link to="/browse" className="btn btn--ghost btn--sm">
          Back to catalog
        </Link>
      </div>

      <div className="post-grid">
        <form className="post-form paper-panel" onSubmit={handleSubmit}>
          {/* Type Switcher */}
          <div className="post-type-grid">
            <button
              type="button"
              className={`post-type-card ${type === 'resource' ? 'is-resource' : ''}`}
              onClick={() => handleTypeChange('resource')}
            >
              <Wrench size={18} />
              <div>
                <strong>Physical Gear or Book</strong>
                <span>Lab kits, cameras, textbooks, tools</span>
              </div>
            </button>

            <button
              type="button"
              className={`post-type-card ${type === 'skill' ? 'is-skill' : ''}`}
              onClick={() => handleTypeChange('skill')}
            >
              <BookOpen size={18} />
              <div>
                <strong>Peer Skill or Tutoring</strong>
                <span>40-min study review, CAD check, critique</span>
              </div>
            </button>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="post-title">
              Title
            </label>
            <input
              id="post-title"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                type === 'resource'
                  ? 'e.g., Arduino Uno R3 + Breadboard Jumper Kit'
                  : 'e.g., Python Programming & Lab Assignment Help'
              }
              required
            />
          </div>

          <div className="post-two-col">
            <div className="field">
              <label className="field__label" htmlFor="post-cat">
                Category
              </label>
              <select
                id="post-cat"
                className="select"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {(type === 'resource' ? RESOURCE_CATS : SKILL_CATS).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field__label" htmlFor="post-spot">
                Campus Handoff Landmark
              </label>
              <select
                id="post-spot"
                className="select"
                value={spotIndex}
                onChange={(e) => setSpotIndex(Number(e.target.value))}
              >
                {CAMPUS_SPOTS.map((s, idx) => (
                  <option key={s.code} value={idx}>
                    {s.label} ({s.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="post-desc">
              Description
            </label>
            <textarea
              id="post-desc"
              className="textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                type === 'resource'
                  ? 'What is included in the kit, which courses it fits, and anything borrowers should know.'
                  : 'How you structure the session and what students should bring (problem set, draft, CAD file).'
              }
              required
            />
          </div>

          {type === 'resource' ? (
            <>
              <div className="post-two-col">
                <div className="field">
                  <label className="field__label" htmlFor="post-cond">
                    Condition
                  </label>
                  <select
                    id="post-cond"
                    className="select"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                  >
                    <option value="Like New">Like New</option>
                    <option value="Gently Used">Gently Used</option>
                    <option value="Field-Tested">Field-Tested</option>
                  </select>
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="post-days">
                    Max Loan Window (days)
                  </label>
                  <input
                    id="post-days"
                    type="number"
                    min={1}
                    max={21}
                    className="input"
                    value={loanDays}
                    onChange={(e) => setLoanDays(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="post-two-col">
                <div className="field">
                  <label className="field__label" htmlFor="post-credits">
                    Escrow Deposit (Campus Credits)
                  </label>
                  <input
                    id="post-credits"
                    type="number"
                    min={0}
                    max={50}
                    className="input"
                    value={creditCost}
                    onChange={(e) => setCreditCost(Number(e.target.value))}
                  />
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="post-rel">
                    Minimum Borrower Reliability
                  </label>
                  <select
                    id="post-rel"
                    className="select"
                    value={minReliability}
                    onChange={(e) => setMinReliability(Number(e.target.value))}
                  >
                    <option value={0}>No minimum (Open to all)</option>
                    <option value={75}>75%+ Return Reliability</option>
                    <option value={85}>85%+ Return Reliability</option>
                  </select>
                </div>
              </div>

              <div className="field">
                <span className="field__label">Catalog Photograph</span>
                <div className="photo-preset-grid">
                  {PHOTO_PRESETS.map((p) => (
                    <button
                      key={p.url}
                      type="button"
                      className={`photo-preset ${imageUrl === p.url ? 'is-selected' : ''}`}
                      onClick={() => setImageUrl(p.url)}
                    >
                      <img src={p.url} alt={p.label} />
                      <span>{p.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label className="field__label" htmlFor="post-care">
                  Care &amp; return note <span className="field__hint">Optional</span>
                </label>
                <input
                  id="post-care"
                  className="input"
                  value={careNotes}
                  onChange={(e) => setCareNotes(e.target.value)}
                  placeholder="e.g., Please charge batteries before returning."
                />
              </div>
            </>
          ) : (
            <>
              <div className="post-two-col">
                <div className="field">
                  <label className="field__label" htmlFor="post-mins">
                    Session Length (minutes)
                  </label>
                  <select
                    id="post-mins"
                    className="select"
                    value={sessionMinutes}
                    onChange={(e) => setSessionMinutes(Number(e.target.value))}
                  >
                    <option value={30}>30 min</option>
                    <option value={45}>45 min</option>
                    <option value={60}>60 min</option>
                  </select>
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="post-format">
                    Session Format
                  </label>
                  <select
                    id="post-format"
                    className="select"
                    value={format}
                    onChange={(e) => setFormat(e.target.value)}
                  >
                    <option value="In-person · Whiteboard">In-person · Whiteboard</option>
                    <option value="In-person · Study Table">In-person · Study Table</option>
                    <option value="In-person or Video">In-person or Video</option>
                    <option value="Studio / Lab Bench">Studio / Lab Bench</option>
                  </select>
                </div>
              </div>

              <div className="post-two-col">
                <div className="field">
                  <label className="field__label" htmlFor="post-topics">
                    Focus Topics <span className="field__hint">Comma-separated (up to 3)</span>
                  </label>
                  <input
                    id="post-topics"
                    className="input"
                    value={topicsInput}
                    onChange={(e) => setTopicsInput(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="post-avail">
                    Typical Availability
                  </label>
                  <input
                    id="post-avail"
                    className="input"
                    value={availabilityNote}
                    onChange={(e) => setAvailabilityNote(e.target.value)}
                  />
                </div>
              </div>
            </>
          )}

          <div className="post-form__foot">
            <Link to="/browse" className="btn btn--secondary">
              Cancel
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className={`btn btn--lg ${type === 'resource' ? 'btn--terracotta' : 'btn--primary'}`}
            >
              {submitting && <span className="btn__spinner" aria-hidden="true" />}
              {submitting ? 'Publishing…' : 'Publish to Catalog'}
              {!submitting && <ArrowRight size={15} />}
            </button>
          </div>
        </form>

        <aside className="post-preview">
          <span className="eyebrow" style={{ display: 'block', marginBottom: 10 }}>
            Catalog card preview
          </span>
          <ListingCard listing={previewListing} />
          <p className="post-preview__note">
            Physical gear highlights photography and condition; peer skills lead with your profile and course focus.
          </p>
        </aside>
      </div>
    </div>
  );
}
