import React, { useEffect, useState, useCallback } from 'react';
import { Calendar, Clock, MapPin, Plus, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import { Appointment, AvailabilitySlot, User } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { SignedOutGate } from '../components/SignedOutGate';
import { Modal } from '../components/Modal';
import '../styles/features.css';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SPOTS = [
  'SIT Central Library · Reading Room',
  'CSE Block · 2nd Floor Lab',
  'ECE & Makerspace Lab',
  'Main Academic Block · Atrium',
  'Valachil Campus · Courtyard',
];

export function CalendarPage() {
  const { user, loading: authLoading } = useAuth();
  const { notify } = useToast();

  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [peers, setPeers] = useState<Pick<User, 'id' | 'name' | 'initials' | 'major' | 'campus_zone'>[]>([]);
  const [loading, setLoading] = useState(true);

  // Add slot state
  const [day, setDay] = useState('Tue');
  const [slotStart, setSlotStart] = useState('16:00');
  const [slotEnd, setSlotEnd] = useState('17:30');
  const [slotSpot, setSlotSpot] = useState(SPOTS[1]);

  // Schedule appointment modal
  const [apptOpen, setApptOpen] = useState(false);
  const [peerId, setPeerId] = useState<number>(2);
  const [kind, setKind] = useState<'pickup' | 'return' | 'skill' | 'sos'>('skill');
  const [apptTitle, setApptTitle] = useState('');
  const [apptDate, setApptDate] = useState(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [apptStart, setApptStart] = useState('15:00');
  const [apptEnd, setApptEnd] = useState('15:45');
  const [apptLoc, setApptLoc] = useState(SPOTS[0]);
  const [apptError, setApptError] = useState('');
  const [saving, setSaving] = useState(false);

  // Reschedule modal
  const [resched, setResched] = useState<Appointment | null>(null);
  const [resDate, setResDate] = useState('');
  const [resStart, setResStart] = useState('');
  const [resEnd, setResEnd] = useState('');

  const loadCalendar = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [availRes, apptRes] = await Promise.all([
        api<{ slots: AvailabilitySlot[] }>('/api/availability/me'),
        api<{ appointments: Appointment[]; peers: Pick<User, 'id' | 'name' | 'initials' | 'major' | 'campus_zone'>[] }>(
          '/api/appointments'
        ),
      ]);
      setSlots(availRes.slots);
      setAppointments(apptRes.appointments);
      setPeers(apptRes.peers);
      if (apptRes.peers[0]) setPeerId(apptRes.peers[0].id);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading) loadCalendar();
  }, [authLoading, loadCalendar]);

  if (!authLoading && !user) {
    return (
      <SignedOutGate
        eyebrow="Campus Calendar"
        title="Sign in to manage availability & meetups"
        description="Publish your free campus hours and schedule conflict-free pickups or peer sessions."
      />
    );
  }

  const handleAddSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/availability', {
        method: 'POST',
        body: JSON.stringify({
          day_of_week: day,
          start_time: slotStart,
          end_time: slotEnd,
          campus_spot: slotSpot,
        }),
      });
      notify('Weekly availability slot added');
      loadCalendar();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not add slot', 'error');
    }
  };

  const handleDeleteSlot = async (id: number) => {
    await api(`/api/availability/${id}`, { method: 'DELETE' });
    notify('Availability slot removed');
    loadCalendar();
  };

  const handleBookAppt = async (e: React.FormEvent) => {
    e.preventDefault();
    setApptError('');
    setSaving(true);
    try {
      await api('/api/appointments', {
        method: 'POST',
        body: JSON.stringify({
          participant_id: peerId,
          kind,
          title: apptTitle,
          scheduled_date: apptDate,
          start_time: apptStart,
          end_time: apptEnd,
          location: apptLoc,
        }),
      });
      setApptOpen(false);
      setApptTitle('');
      notify('Campus appointment confirmed');
      loadCalendar();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not schedule appointment';
      setApptError(msg);
      notify(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resched) return;
    try {
      await api(`/api/appointments/${resched.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          scheduled_date: resDate,
          start_time: resStart,
          end_time: resEnd,
          status: 'CONFIRMED',
        }),
      });
      setResched(null);
      notify('Appointment rescheduled and classmate notified');
      loadCalendar();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Reschedule failed', 'error');
    }
  };

  const handleCancelAppt = async (id: number) => {
    await api(`/api/appointments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'CANCELLED' }),
    });
    notify('Appointment cancelled');
    loadCalendar();
  };

  return (
    <div className="container feature-page">
      <header className="feature-head">
        <div>
          <span className="eyebrow eyebrow--forest">SIT Schedule Coordination</span>
          <h1 className="display-lg">Availability &amp; Meetups</h1>
          <p className="feature-sub">
            Set when you are usually free between classes at Valachil and schedule conflict-checked handoffs or study
            sessions.
          </p>
        </div>
        <button type="button" className="btn btn--primary" onClick={() => setApptOpen(true)}>
          <Plus size={15} />
          Schedule Meetup
        </button>
      </header>

      <div className="two-col-wide">
        {/* Left: Upcoming Appointments */}
        <section className="paper-panel" style={{ padding: 22 }}>
          <h2 className="display-md" style={{ marginBottom: 14 }}>
            Scheduled Meetups ({appointments.length})
          </h2>

          {loading ? (
            <div className="desk-loading" />
          ) : appointments.length === 0 ? (
            <p style={{ color: 'var(--ink-secondary)', fontSize: 14 }}>
              No scheduled campus meetups yet. Use “Schedule Meetup” to lock in a time without clashes.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {appointments.map((a) => {
                const peer = a.organizer_id === user?.id ? a.participant_name : a.organizer_name;
                return (
                  <div
                    key={a.id}
                    style={{
                      padding: 16,
                      border: '1px solid var(--border-hairline)',
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: a.status === 'CANCELLED' ? 'var(--bg-linen)' : 'var(--bg-canvas)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span className="tag tag--skill">{a.kind}</span>
                      <span className={`tag ${a.status === 'CONFIRMED' ? 'tag--available' : 'tag--neutral'}`}>
                        {a.status}
                      </span>
                    </div>
                    <strong className="font-serif" style={{ fontSize: '1.1rem' }}>
                      {a.title}
                    </strong>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 13, color: 'var(--ink-secondary)' }}>
                      <span>
                        <Calendar size={13} /> {a.scheduled_date}
                      </span>
                      <span>
                        <Clock size={13} /> {a.start_time}–{a.end_time}
                      </span>
                      <span>
                        <MapPin size={13} /> {a.location}
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>With {peer}</div>

                    {a.status === 'CONFIRMED' && (
                      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() => {
                            setResched(a);
                            setResDate(a.scheduled_date);
                            setResStart(a.start_time);
                            setResEnd(a.end_time);
                          }}
                        >
                          Reschedule
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => handleCancelAppt(a.id)}
                        >
                          <X size={13} /> Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Weekly Availability Manager */}
        <aside className="linen-panel" style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h2 className="display-md">Weekly Free Hours</h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {slots.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                No weekly windows published yet.
              </p>
            ) : (
              slots.map((s) => (
                <div
                  key={s.id}
                  style={{
                    padding: '10px 12px',
                    backgroundColor: 'var(--bg-paper)',
                    border: '1px solid var(--border-hairline)',
                    borderRadius: 'var(--radius-sm)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                      {s.day_of_week} · {s.start_time}–{s.end_time}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{s.campus_spot}</div>
                  </div>
                  <button
                    type="button"
                    className="icon-tiny-btn icon-tiny-btn--danger"
                    onClick={() => handleDeleteSlot(s.id)}
                    aria-label="Remove slot"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAddSlot} className="modal-form" style={{ paddingTop: 12, borderTop: '1px solid var(--border-strong)' }}>
            <strong style={{ fontSize: 13.5 }}>Add availability window</strong>
            <div className="profile-two-col">
              <div className="field">
                <label className="field__label" htmlFor="av-day">Day</label>
                <select id="av-day" className="select" value={day} onChange={(e) => setDay(e.target.value)}>
                  {DAYS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field__label" htmlFor="av-spot">Campus Spot</label>
                <select id="av-spot" className="select" value={slotSpot} onChange={(e) => setSlotSpot(e.target.value)}>
                  {SPOTS.map((sp) => (
                    <option key={sp} value={sp}>{sp}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="profile-two-col">
              <div className="field">
                <label className="field__label" htmlFor="av-start">From</label>
                <input id="av-start" type="time" className="input" value={slotStart} onChange={(e) => setSlotStart(e.target.value)} />
              </div>
              <div className="field">
                <label className="field__label" htmlFor="av-end">To</label>
                <input id="av-end" type="time" className="input" value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} />
              </div>
            </div>
            <button type="submit" className="btn btn--secondary">
              <Plus size={14} /> Add Free Window
            </button>
          </form>
        </aside>
      </div>

      <Modal open={apptOpen} onClose={() => setApptOpen(false)} title="Schedule Campus Meetup" subtitle="Checks both participants for conflicting confirmed bookings.">
        <form onSubmit={handleBookAppt} className="modal-form">
          <div className="field">
            <label className="field__label" htmlFor="ap-peer">SIT Classmate</label>
            <select id="ap-peer" className="select" value={peerId} onChange={(e) => setPeerId(Number(e.target.value))}>
              {peers.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.campus_zone})</option>
              ))}
            </select>
          </div>
          <div className="profile-two-col">
            <div className="field">
              <label className="field__label" htmlFor="ap-kind">Purpose</label>
              <select id="ap-kind" className="select" value={kind} onChange={(e) => setKind(e.target.value as 'pickup' | 'return' | 'skill' | 'sos')}>
                <option value="skill">Skill Exchange</option>
                <option value="pickup">Resource Pickup</option>
                <option value="return">Resource Return</option>
                <option value="sos">SOS Follow-up</option>
              </select>
            </div>
            <div className="field">
              <label className="field__label" htmlFor="ap-date">Date</label>
              <input id="ap-date" type="date" className="input" value={apptDate} onChange={(e) => setApptDate(e.target.value)} required />
            </div>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="ap-title">Title</label>
            <input id="ap-title" className="input" value={apptTitle} onChange={(e) => setApptTitle(e.target.value)} placeholder="e.g., Arduino Uno Pickup or Python Review" required />
          </div>
          <div className="profile-two-col">
            <div className="field">
              <label className="field__label" htmlFor="ap-st">Start</label>
              <input id="ap-st" type="time" className="input" value={apptStart} onChange={(e) => setApptStart(e.target.value)} required />
            </div>
            <div className="field">
              <label className="field__label" htmlFor="ap-en">End</label>
              <input id="ap-en" type="time" className="input" value={apptEnd} onChange={(e) => setApptEnd(e.target.value)} required />
            </div>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="ap-loc">Campus Landmark</label>
            <select id="ap-loc" className="select" value={apptLoc} onChange={(e) => setApptLoc(e.target.value)}>
              {SPOTS.map((sp) => (
                <option key={sp} value={sp}>{sp}</option>
              ))}
            </select>
          </div>
          {apptError && <div className="form-error-note" role="alert">{apptError}</div>}
          <div className="modal-actions">
            <button type="button" className="btn btn--secondary" onClick={() => setApptOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={saving}>{saving ? 'Checking…' : 'Confirm Meetup'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(resched)} onClose={() => setResched(null)} title="Reschedule Meetup" subtitle={resched?.title}>
        <form onSubmit={handleReschedule} className="modal-form">
          <div className="field">
            <label className="field__label" htmlFor="rs-date">New Date</label>
            <input id="rs-date" type="date" className="input" value={resDate} onChange={(e) => setResDate(e.target.value)} required />
          </div>
          <div className="profile-two-col">
            <div className="field">
              <label className="field__label" htmlFor="rs-st">Start</label>
              <input id="rs-st" type="time" className="input" value={resStart} onChange={(e) => setResStart(e.target.value)} required />
            </div>
            <div className="field">
              <label className="field__label" htmlFor="rs-en">End</label>
              <input id="rs-en" type="time" className="input" value={resEnd} onChange={(e) => setResEnd(e.target.value)} required />
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn--secondary" onClick={() => setResched(null)}>Cancel</button>
            <button type="submit" className="btn btn--primary">Save New Time</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
