import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Play, CheckCircle2, Send, Save, ShieldCheck, ShieldAlert } from 'lucide-react';
import { api } from '../api/client';
import { SosTicket } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatCampusTime } from '../utils/format';
import '../styles/features.css';

interface SosMsg {
  id: number;
  sender_id: number;
  sender_name: string;
  sender_initials: string;
  body: string;
  created_at: string;
}

export function SosSprintPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { notify } = useToast();

  const [ticket, setTicket] = useState<SosTicket | null>(null);
  const [messages, setMessages] = useState<SosMsg[]>([]);
  const [scratchpad, setScratchpad] = useState('');
  const [tutorBadges, setTutorBadges] = useState<{ badge_name: string }[]>([]);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [msgText, setMsgText] = useState('');
  const [feedbackNote, setFeedbackNote] = useState('');
  const [savingPad, setSavingPad] = useState(false);
  const [busy, setBusy] = useState(false);
  const isEditingPadRef = useRef(false);

  const loadSprint = useCallback(async (silent = false) => {
    try {
      const res = await api<{
        ticket: SosTicket;
        messages: SosMsg[];
        scratchpad: { content: string };
        tutorBadges: { badge_name: string }[];
        serverNow: string;
      }>(`/api/sos/${id}`);
      setTicket(res.ticket);
      setMessages(res.messages);
      if (!isEditingPadRef.current) {
        setScratchpad(res.scratchpad?.content || '');
      }
      setTutorBadges(res.tutorBadges || []);
      const serverMs = new Date(res.serverNow).getTime();
      setClockOffsetMs(serverMs - Date.now());
    } catch (err) {
      if (!silent) {
        notify(err instanceof Error ? err.message : 'Could not load SOS sprint', 'error');
      }
    }
  }, [id, notify]);

  useEffect(() => {
    loadSprint(false);
    const poll = window.setInterval(() => loadSprint(true), 4000);
    return () => window.clearInterval(poll);
  }, [loadSprint]);

  // Server-anchored countdown timer (survives page refresh accurately)
  useEffect(() => {
    if (!ticket?.sprint_ends_at || ticket.status !== 'IN_PROGRESS') {
      setSecondsLeft(null);
      return;
    }
    const updateTimer = () => {
      const nowServer = Date.now() + clockOffsetMs;
      const endMs = new Date(ticket.sprint_ends_at!).getTime();
      const diff = Math.max(0, Math.floor((endMs - nowServer) / 1000));
      setSecondsLeft(diff);
    };
    updateTimer();
    const t = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(t);
  }, [ticket?.sprint_ends_at, ticket?.status, clockOffsetMs]);

  if (!ticket) {
    return (
      <div className="container feature-page">
        <div className="desk-loading" />
      </div>
    );
  }

  const isRequester = user?.id === ticket.requester_id;
  const isTutor = user?.id === ticket.tutor_id;
  const isParticipant = isRequester || isTutor;

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleClaim = async () => {
    setBusy(true);
    try {
      await api(`/api/sos/${ticket.id}/claim`, { method: 'POST' });
      notify('Ticket claimed! Ready to start sprint.');
      await loadSprint(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Claim failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async () => {
    setBusy(true);
    try {
      await api(`/api/sos/${ticket.id}/start`, { method: 'POST' });
      notify('15-minute server timer started');
      await loadSprint(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not start sprint', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = async () => {
    setBusy(true);
    try {
      const res = await api<{ ticket: SosTicket; badge: { badge_name: string; earned_at: string } | null }>(
        `/api/sos/${ticket.id}/complete`,
        {
          method: 'POST',
          body: JSON.stringify({ feedback_note: feedbackNote }),
        }
      );
      if (res.ticket.status === 'RESOLVED') {
        notify('SOS Sprint resolved! Tutor credits & badge progress updated.');
      } else {
        notify('Marked complete—waiting on requester confirmation.');
      }
      await loadSprint(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Completion failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    try {
      await api(`/api/sos/${ticket.id}/cancel`, { method: 'POST' });
      notify('SOS ticket cancelled');
      await loadSprint(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cancel failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSendMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgText.trim()) return;
    try {
      const res = await api<{ message: SosMsg }>(`/api/sos/${ticket.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: msgText.trim() }),
      });
      setMessages((prev) => [...prev, res.message]);
      setMsgText('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not send message', 'error');
    }
  };

  const handleSaveScratchpad = async () => {
    setSavingPad(true);
    try {
      await api(`/api/sos/${ticket.id}/scratchpad`, {
        method: 'PUT',
        body: JSON.stringify({ content: scratchpad }),
      });
      isEditingPadRef.current = false;
      notify('Scratchpad synced');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sync failed', 'error');
    } finally {
      setSavingPad(false);
    }
  };

  return (
    <div className="container feature-page">
      <div className="detail-breadcrumb">
        <Link to="/sos" className="back-link">
          <ArrowLeft size={15} />
          Back to SOS Doubts
        </Link>
        <span className="crumb-sep">/</span>
        <span>{ticket.subject}</span>
        <span className="crumb-sep">/</span>
        <span className="font-mono">{ticket.status}</span>
      </div>

      {/* Countdown & Control Strip */}
      <div className="sprint-timer-box paper-panel" style={{ marginBottom: 22 }}>
        <div>
          <span className="eyebrow eyebrow--forest">
            {ticket.subject} · +{ticket.credit_reward} Campus Credits
          </span>
          <h1 className="display-md" style={{ marginTop: 4 }}>{ticket.title}</h1>
          <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 4 }}>
            Requester: <strong>{ticket.requester_name}</strong>
            {ticket.tutor_name ? ` · Tutor: ${ticket.tutor_name}` : ' · Waiting for a peer tutor'}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          {secondsLeft !== null && (
            <div style={{ textAlign: 'right' }}>
              <span className="spec-lbl">Sprint timer (server-synced)</span>
              <div className={`sprint-clock ${secondsLeft <= 120 ? 'is-urgent' : ''}`}>
                {formatTimer(secondsLeft)}
              </div>
            </div>
          )}

          {ticket.status === 'OPEN' && user && !isRequester && (
            <button type="button" className="btn btn--primary" onClick={handleClaim} disabled={busy}>
              Claim Ticket
            </button>
          )}

          {ticket.status === 'CLAIMED' && isParticipant && (
            <button type="button" className="btn btn--primary" onClick={handleStart} disabled={busy}>
              <Play size={15} /> Start 15m Sprint
            </button>
          )}

          {['CLAIMED', 'IN_PROGRESS'].includes(ticket.status) && isParticipant && (
            <button type="button" className="btn btn--terracotta" onClick={handleComplete} disabled={busy}>
              <CheckCircle2 size={15} />
              {isRequester ? 'Confirm Help Received' : 'Mark Complete'}
            </button>
          )}

          {isRequester && ['OPEN', 'CLAIMED', 'IN_PROGRESS'].includes(ticket.status) && (
            <button type="button" className="btn btn--secondary btn--sm" onClick={handleCancel} disabled={busy}>
              Cancel
            </button>
          )}

          {isParticipant && (
            <Link
              to={`/disputes?refType=sos&refId=${ticket.id}`}
              className="btn btn--ghost btn--sm"
            >
              <ShieldAlert size={14} /> Report problem
            </Link>
          )}
        </div>
      </div>

      <div className="two-col-split">
        {/* Left: Question + Live Sprint Chat */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="paper-panel" style={{ padding: 20 }}>
            <span className="eyebrow">Question details</span>
            <p style={{ margin: '8px 0 12px', fontSize: 14.5, color: 'var(--ink-secondary)', lineHeight: 1.6 }}>
              {ticket.description}
            </p>
            {tutorBadges.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {tutorBadges.map((b) => (
                  <span key={b.badge_name} className="verified-pill">
                    <ShieldCheck size={12} /> {b.badge_name}
                  </span>
                ))}
              </div>
            )}
            {ticket.status === 'IN_PROGRESS' && isRequester && (
              <div className="field" style={{ marginTop: 14 }}>
                <label className="field__label" htmlFor="sos-fb">
                  Feedback note before resolving <span className="field__hint">Optional</span>
                </label>
                <input
                  id="sos-fb"
                  className="input"
                  value={feedbackNote}
                  onChange={(e) => setFeedbackNote(e.target.value)}
                  placeholder="e.g., Clear trace of LR rotation!"
                />
              </div>
            )}
          </div>

          <div className="paper-panel" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', height: 390 }}>
            <div style={{ padding: '12px 16px', backgroundColor: 'var(--bg-canvas)', borderBottom: '1px solid var(--border-hairline)', fontWeight: 600, fontSize: 13.5 }}>
              Live Sprint Chat
            </div>
            <div className="msg-stream" style={{ padding: 14 }}>
              {messages.length === 0 ? (
                <div className="msg-empty-stream">
                  Messages exchanged during this 15-minute sprint stay right here.
                </div>
              ) : (
                messages.map((m) => {
                  const mine = m.sender_id === user?.id;
                  return (
                    <div key={m.id} className={`msg-bubble-row ${mine ? 'is-mine' : ''}`}>
                      <div className={`msg-bubble ${mine ? 'is-mine' : ''}`}>
                        <div className="msg-bubble__top">
                          <span className="msg-bubble__author">{mine ? 'You' : m.sender_name}</span>
                          <span className="msg-bubble__time">{formatCampusTime(m.created_at)}</span>
                        </div>
                        <div className="msg-bubble__text">{m.body}</div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            {isParticipant && ticket.status !== 'RESOLVED' && ticket.status !== 'CANCELLED' && (
              <form className="msg-composer" onSubmit={handleSendMsg}>
                <input
                  className="input"
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
                  placeholder="Type a quick explanation or question…"
                />
                <button type="submit" className="btn btn--primary" disabled={!msgText.trim()}>
                  <Send size={14} /> Send
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Right: Synchronized Shared Scratchpad */}
        <div className="paper-panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div>
              <h2 className="display-md">Shared Scratchpad</h2>
              <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                Code snippets, formulas, and step-by-step notes synced for both participants.
              </span>
            </div>
            {isParticipant && (
              <button type="button" className="btn btn--secondary btn--sm" onClick={handleSaveScratchpad} disabled={savingPad}>
                <Save size={14} />
                {savingPad ? 'Syncing…' : 'Sync pad'}
              </button>
            )}
          </div>

          <textarea
            className="scratchpad-area"
            value={scratchpad}
            readOnly={!isParticipant || ticket.status === 'RESOLVED'}
            onFocus={() => {
              isEditingPadRef.current = true;
            }}
            onBlur={() => {
              isEditingPadRef.current = false;
            }}
            onChange={(e) => setScratchpad(e.target.value)}
            aria-label="Shared sprint scratchpad"
          />
        </div>
      </div>
    </div>
  );
}
