import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Send, MapPin, Calendar, ArrowLeft, MessageSquare } from 'lucide-react';
import { api } from '../api/client';
import { ExchangeRequest, ThreadMessage } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { EmptyState } from '../components/EmptyState';
import { SignedOutGate } from '../components/SignedOutGate';
import { formatCampusTime } from '../utils/format';
import './MessagesPage.css';

export function MessagesPage() {
  const { user, loading: authLoading } = useAuth();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [threads, setThreads] = useState<ExchangeRequest[]>([]);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const listEndRef = useRef<HTMLDivElement>(null);

  const selectedId = Number(searchParams.get('request')) || threads[0]?.id || null;
  const activeThread = threads.find((t) => t.id === selectedId) || null;

  const loadThreads = useCallback(async () => {
    if (!user) return;
    try {
      const data = await api<{ requests: ExchangeRequest[] }>('/api/requests');
      setThreads(data.requests);
    } catch {
      notify('Could not load message threads.', 'error');
    }
  }, [user, notify]);

  const loadMessages = useCallback(async (reqId: number) => {
    try {
      const data = await api<{ messages: ThreadMessage[] }>(`/api/requests/${reqId}/messages`);
      setMessages(data.messages);
    } catch {
      setMessages([]);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && user) {
      loadThreads();
    }
  }, [authLoading, user, loadThreads]);

  useEffect(() => {
    if (selectedId && user) {
      loadMessages(selectedId);
    }
  }, [selectedId, user, loadMessages]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSelectThread = (reqId: number) => {
    setSearchParams({ request: String(reqId) }, { replace: true });
    setMobileShowThread(true);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !body.trim()) return;
    setSending(true);
    try {
      const res = await api<{ message: ThreadMessage }>(`/api/requests/${selectedId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: body.trim() }),
      });
      setMessages((prev) => [...prev, res.message]);
      setBody('');
      loadThreads();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Message failed', 'error');
    } finally {
      setSending(false);
    }
  };

  if (!authLoading && !user) {
    return (
      <SignedOutGate
        eyebrow="Messages"
        title="Sign in to coordinate pickups"
        description="Direct threads are linked to active gear borrows and peer skill sessions so handoffs stay organized."
      />
    );
  }

  return (
    <div className="container msg-page">
      {threads.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No handoff threads yet"
          description="Your next exchange starts with a request. Once you request an item or book a session, the thread opens here."
          action={
            <Link to="/browse" className="btn btn--primary">
              Explore catalog
            </Link>
          }
        />
      ) : (
        <div className={`msg-shell paper-panel ${mobileShowThread ? 'is-thread-open' : ''}`}>
          <aside className="msg-sidebar" aria-label="Conversation threads">
            <div className="msg-sidebar__head">
              <h1 className="msg-sidebar__title">Messages</h1>
              <Link to="/exchanges" className="inline-link inline-link--forest" style={{ fontSize: 12.5 }}>
                Exchanges
              </Link>
            </div>
            {threads.map((t) => {
              const peerName = t.role === 'owner' ? t.requester_name : t.owner_name;
              const isSelected = t.id === selectedId;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`thread-item ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => handleSelectThread(t.id)}
                >
                  <div className="thread-item__top">
                    <span className="thread-item__peer">{peerName}</span>
                    <span className="thread-item__time">{formatCampusTime(t.updated_at)}</span>
                  </div>
                  <div className="thread-item__title">{t.listing_title}</div>
                  <div className="thread-item__preview">
                    {t.last_message ? t.last_message.body : t.proposed_window}
                  </div>
                </button>
              );
            })}
          </aside>

          <section className="msg-main">
            {activeThread && (
              <>
                <div className="msg-main__head">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm msg-back-btn"
                    onClick={() => setMobileShowThread(false)}
                  >
                    <ArrowLeft size={15} />
                    Threads
                  </button>

                  <div className="msg-main__context">
                    <div className="msg-main__title-row">
                      <Link to={`/listings/${activeThread.listing_id}`} className="font-serif msg-main__title">
                        {activeThread.listing_title}
                      </Link>
                      <span className="tag tag--available">{activeThread.status}</span>
                    </div>
                    <div className="msg-main__meta">
                      <span>
                        <Calendar size={13} /> {activeThread.proposed_window}
                      </span>
                      <span>
                        <MapPin size={13} /> {activeThread.handoff_spot}
                      </span>
                      <span className="font-mono">{activeThread.handoff_code}</span>
                    </div>
                  </div>
                </div>

                <div className="msg-stream">
                  {messages.length === 0 ? (
                    <div className="msg-empty-stream">
                      Send a quick note to confirm the building entrance or timing for{' '}
                      <strong>{activeThread.handoff_spot}</strong>.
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
                  <div ref={listEndRef} />
                </div>

                <form className="msg-composer" onSubmit={handleSend}>
                  <input
                    type="text"
                    className="input"
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Write a handoff note (e.g., 'Near the CSE 2nd floor lab desk')…"
                    aria-label="Write message"
                  />
                  <button type="submit" className="btn btn--primary" disabled={sending || !body.trim()}>
                    <Send size={15} />
                    Send
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
