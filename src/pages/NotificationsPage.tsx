import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { api } from '../api/client';
import { NotificationItem } from '../types';
import { useAuth } from '../context/AuthContext';
import { SignedOutGate } from '../components/SignedOutGate';
import { EmptyState } from '../components/EmptyState';
import { formatCampusTime } from '../utils/format';
import '../styles/features.css';

export function NotificationsPage() {
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api<{ notifications: NotificationItem[] }>('/api/notifications');
      setItems(res.notifications);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading) load();
  }, [authLoading, load]);

  if (!authLoading && !user) {
    return (
      <SignedOutGate
        eyebrow="Notification Centre"
        title="Sign in to view your notifications"
        description="Automated return reminders, SOS updates, credit holds, and meetup changes appear here."
      />
    );
  }

  const markRead = async (id: number) => {
    await api(`/api/notifications/${id}/read`, { method: 'PATCH' });
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
  };

  const markAll = async () => {
    await api('/api/notifications/read-all', { method: 'POST' });
    setItems((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
  };

  const visible = onlyUnread ? items.filter((n) => !n.is_read) : items;

  return (
    <div className="container feature-page" style={{ maxWidth: 860 }}>
      <header className="feature-head">
        <div>
          <span className="eyebrow eyebrow--forest">Reminders &amp; Activity</span>
          <h1 className="display-lg">Notification Centre</h1>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <label className="avail-check">
            <input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} />
            <span>Unread only</span>
          </label>
          <button type="button" className="btn btn--secondary btn--sm" onClick={markAll}>
            <CheckCheck size={14} /> Mark all read
          </button>
        </div>
      </header>

      {loading ? (
        <div className="desk-loading" />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="You're all caught up"
          description="Exchange reminders, SOS claims, credit updates, and appointment changes will appear here."
        />
      ) : (
        <div className="paper-panel" style={{ overflow: 'hidden' }}>
          {visible.map((n) => (
            <div
              key={n.id}
              style={{
                padding: '15px 20px',
                borderBottom: '1px solid var(--border-hairline)',
                backgroundColor: n.is_read ? 'var(--bg-paper)' : 'var(--forest-tint)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 14,
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="tag tag--neutral">{n.category}</span>
                  <strong style={{ fontSize: 14 }}>{n.title}</strong>
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{formatCampusTime(n.created_at)}</span>
                </div>
                <p style={{ margin: '4px 0 0', fontSize: 13.5, color: 'var(--ink-secondary)' }}>{n.body}</p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                {!n.is_read && (
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => markRead(n.id)}>
                    Mark read
                  </button>
                )}
                <Link to={n.link || '/dashboard'} className="btn btn--secondary btn--sm" onClick={() => markRead(n.id)}>
                  Open
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
