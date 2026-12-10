import React, { useEffect, useState, useCallback } from 'react';
import { Shield, AlertCircle } from 'lucide-react';
import { api } from '../api/client';
import { Dispute, User } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { SignedOutGate } from '../components/SignedOutGate';
import { Modal } from '../components/Modal';
import { formatCampusTime } from '../utils/format';
import '../styles/features.css';

interface AdminOverview {
  users: User[];
  listings: { id: number; type: string; title: string; category: string; status: string; owner_name: string }[];
  overdueExchanges: { id: number; handoff_code: string; listing_title: string; requester_name: string; owner_name: string; due_at: string }[];
  disputes: Dispute[];
  recentLedger: { id: number; user_name: string; tx_type: string; direction: string; amount: number; description: string; created_at: string }[];
  auditLogs: { id: number; admin_name: string; action: string; target_type: string; target_id: number; reason: string; created_at: string }[];
}

export function AdminPage() {
  const { user, loading: authLoading } = useAuth();
  const { notify } = useToast();

  const [data, setData] = useState<AdminOverview | null>(null);
  const [tab, setTab] = useState<'disputes' | 'users' | 'listings' | 'ledger' | 'audit'>('disputes');
  const [loading, setLoading] = useState(true);

  const [resolveTarget, setResolveTarget] = useState<Dispute | null>(null);
  const [resStatus, setResStatus] = useState('RESOLVED');
  const [escrowDecision, setEscrowDecision] = useState('none');
  const [resNotes, setResNotes] = useState('');

  const [adjUserId, setAdjUserId] = useState<number>(1);
  const [adjDelta, setAdjDelta] = useState<number>(10);
  const [adjReason, setAdjReason] = useState('');

  const loadAdmin = useCallback(async () => {
    if (!user || user.role !== 'admin') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api<AdminOverview>('/api/admin/overview');
      setData(res);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Admin access denied', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, notify]);

  useEffect(() => {
    if (!authLoading) loadAdmin();
  }, [authLoading, loadAdmin]);

  if (!authLoading && !user) {
    return (
      <SignedOutGate
        eyebrow="Administration"
        title="Sign in with an administrator account"
        description="Moderator tools are strictly role-protected on the server."
      />
    );
  }

  if (!authLoading && user && user.role !== 'admin') {
    return (
      <div className="container feature-page">
        <div className="paper-panel" style={{ padding: 32, maxWidth: 540, margin: '24px auto', display: 'flex', gap: 14 }}>
          <AlertCircle size={22} color="#943D36" style={{ flexShrink: 0 }} />
          <div>
            <h1 className="display-md">Administrator access required</h1>
            <p style={{ margin: '6px 0 0', fontSize: 14, color: 'var(--ink-secondary)' }}>
              Your account ({user.email}) has standard student permissions. Moderation endpoints are enforced on the
              backend.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const toggleUserStatus = async (u: User) => {
    const next = u.status === 'suspended' ? 'active' : 'suspended';
    await api(`/api/admin/users/${u.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next, reason: `Moderator set account ${next}` }),
    });
    notify(`Account ${next}`);
    loadAdmin();
  };

  const toggleListing = async (l: { id: number; status: string }) => {
    const next = l.status === 'paused' ? 'available' : 'paused';
    await api(`/api/admin/listings/${l.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next, reason: `Moderator set listing ${next}` }),
    });
    notify(`Listing ${next}`);
    loadAdmin();
  };

  const handleResolveDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveTarget) return;
    await api(`/api/admin/disputes/${resolveTarget.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: resStatus,
        escrow_decision: escrowDecision,
        resolution_notes: resNotes,
      }),
    });
    setResolveTarget(null);
    setResNotes('');
    notify('Dispute decision saved and logged');
    loadAdmin();
  };

  const handleAdjustCredits = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/admin/credits/adjust', {
        method: 'POST',
        body: JSON.stringify({ user_id: adjUserId, delta_amount: adjDelta, reason: adjReason }),
      });
      setAdjReason('');
      notify('Credit adjustment posted to ledger');
      loadAdmin();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Adjustment failed', 'error');
    }
  };

  return (
    <div className="container feature-page">
      <header className="feature-head">
        <div>
          <span className="eyebrow eyebrow--terracotta">
            <Shield size={12} style={{ display: 'inline', marginRight: 4 }} /> SIT Moderation Console
          </span>
          <h1 className="display-lg">Admin &amp; Moderation</h1>
        </div>

        <div className="type-segmented">
          <button type="button" className={`seg-btn ${tab === 'disputes' ? 'is-active' : ''}`} onClick={() => setTab('disputes')}>
            Disputes ({data?.disputes.length ?? 0})
          </button>
          <button type="button" className={`seg-btn ${tab === 'users' ? 'is-active' : ''}`} onClick={() => setTab('users')}>
            Students ({data?.users.length ?? 0})
          </button>
          <button type="button" className={`seg-btn ${tab === 'listings' ? 'is-active' : ''}`} onClick={() => setTab('listings')}>
            Listings
          </button>
          <button type="button" className={`seg-btn ${tab === 'ledger' ? 'is-active' : ''}`} onClick={() => setTab('ledger')}>
            Ledger
          </button>
          <button type="button" className={`seg-btn ${tab === 'audit' ? 'is-active' : ''}`} onClick={() => setTab('audit')}>
            Audit Log
          </button>
        </div>
      </header>

      {loading || !data ? (
        <div className="desk-loading" />
      ) : (
        <>
          {data.overdueExchanges.length > 0 && (
            <div className="care-callout" style={{ marginBottom: 20 }}>
              <AlertCircle size={17} />
              <div>
                <strong>{data.overdueExchanges.length} overdue resource exchange(s)</strong>
                <p>
                  {data.overdueExchanges.map((o) => `${o.handoff_code} (${o.listing_title} · ${o.requester_name})`).join('; ')}
                </p>
              </div>
            </div>
          )}

          {tab === 'disputes' && (
            <div className="paper-panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {data.disputes.length === 0 ? (
                <p style={{ margin: 0, color: 'var(--ink-muted)' }}>No disputes submitted.</p>
              ) : (
                data.disputes.map((d) => (
                  <div key={d.id} style={{ paddingBottom: 12, borderBottom: '1px solid var(--border-hairline)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                    <div>
                      <strong>DISP-{d.id} · {d.category}</strong> <span className="tag tag--pending">{d.status}</span>
                      <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', marginTop: 4 }}>{d.description}</div>
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{d.reporter_name} vs {d.against_name}</div>
                    </div>
                    <button type="button" className="btn btn--primary btn--sm" onClick={() => setResolveTarget(d)}>
                      Review / Decide
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'users' && (
            <div className="paper-panel" style={{ overflow: 'hidden' }}>
              {data.users.map((u) => (
                <div key={u.id} style={{ padding: '14px 20px', borderBottom: '1px solid var(--border-hairline)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div>
                    <strong>{u.name}</strong> <span className="font-mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>({u.email})</span>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                      {u.major} · Role: {u.role} · Status: <strong>{u.status}</strong>
                    </div>
                  </div>
                  {u.role !== 'admin' && (
                    <button
                      type="button"
                      className={`btn btn--sm ${u.status === 'suspended' ? 'btn--primary' : 'btn--danger-outline'}`}
                      onClick={() => toggleUserStatus(u)}
                    >
                      {u.status === 'suspended' ? 'Restore' : 'Suspend'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === 'listings' && (
            <div className="paper-panel" style={{ overflow: 'hidden' }}>
              {data.listings.map((l) => (
                <div key={l.id} style={{ padding: '14px 20px', borderBottom: '1px solid var(--border-hairline)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div>
                    <strong>{l.title}</strong> <span className="tag tag--neutral">{l.type}</span>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                      By {l.owner_name} · {l.category} · Status: <strong>{l.status}</strong>
                    </div>
                  </div>
                  <button type="button" className="btn btn--secondary btn--sm" onClick={() => toggleListing(l)}>
                    {l.status === 'paused' ? 'Restore' : 'Pause'}
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === 'ledger' && (
            <div className="two-col-wide">
              <div className="paper-panel" style={{ overflow: 'hidden' }}>
                {data.recentLedger.map((tx) => (
                  <div key={tx.id} style={{ padding: '12px 18px', borderBottom: '1px solid var(--border-hairline)', display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                    <div>
                      <strong>{tx.user_name}</strong> · <span className="font-mono">{tx.tx_type}</span>
                      <div style={{ color: 'var(--ink-secondary)' }}>{tx.description}</div>
                    </div>
                    <strong className="font-mono">{tx.amount} cr</strong>
                  </div>
                ))}
              </div>

              <form onSubmit={handleAdjustCredits} className="linen-panel modal-form" style={{ padding: 20 }}>
                <h2 className="display-md">Authorized Credit Adjustment</h2>
                <div className="field">
                  <label className="field__label" htmlFor="adj-u">Student</label>
                  <select id="adj-u" className="select" value={adjUserId} onChange={(e) => setAdjUserId(Number(e.target.value))}>
                    {data.users.filter((u) => u.role === 'student').map((u) => (
                      <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="adj-d">Delta amount (+ or -)</label>
                  <input id="adj-d" type="number" className="input" value={adjDelta} onChange={(e) => setAdjDelta(Number(e.target.value))} required />
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="adj-r">Audit reason</label>
                  <input id="adj-r" className="input" value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="Recorded in admin audit log" required />
                </div>
                <button type="submit" className="btn btn--primary">Apply Adjustment</button>
              </form>
            </div>
          )}

          {tab === 'audit' && (
            <div className="paper-panel" style={{ overflow: 'hidden' }}>
              {data.auditLogs.length === 0 ? (
                <div style={{ padding: 24, color: 'var(--ink-muted)' }}>No administrative actions recorded yet.</div>
              ) : (
                data.auditLogs.map((a) => (
                  <div key={a.id} style={{ padding: '12px 18px', borderBottom: '1px solid var(--border-hairline)', fontSize: 13 }}>
                    <span className="font-mono">{a.action}</span> on {a.target_type} #{a.target_id} by{' '}
                    <strong>{a.admin_name}</strong> · {formatCampusTime(a.created_at)}
                    <div style={{ color: 'var(--ink-secondary)' }}>Reason: {a.reason}</div>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}

      <Modal open={Boolean(resolveTarget)} onClose={() => setResolveTarget(null)} title={`Resolve DISP-${resolveTarget?.id}`} subtitle={resolveTarget?.category}>
        <form onSubmit={handleResolveDispute} className="modal-form">
          <div className="field">
            <label className="field__label" htmlFor="mod-st">Decision Status</label>
            <select id="mod-st" className="select" value={resStatus} onChange={(e) => setResStatus(e.target.value)}>
              <option value="UNDER_REVIEW">UNDER_REVIEW</option>
              <option value="AWAITING_INFORMATION">AWAITING_INFORMATION</option>
              <option value="RESOLVED">RESOLVED</option>
              <option value="REJECTED">REJECTED</option>
              <option value="CLOSED">CLOSED</option>
            </select>
          </div>
          {resolveTarget?.reference_type === 'exchange' && (
            <div className="field">
              <label className="field__label" htmlFor="mod-esc">Escrow Action</label>
              <select id="mod-esc" className="select" value={escrowDecision} onChange={(e) => setEscrowDecision(e.target.value)}>
                <option value="none">No escrow change yet</option>
                <option value="refund_borrower">Refund held credits to borrower</option>
                <option value="release_to_owner">Release held credits to resource owner</option>
              </select>
            </div>
          )}
          <div className="field">
            <label className="field__label" htmlFor="mod-notes">Resolution notes</label>
            <textarea id="mod-notes" className="textarea" value={resNotes} onChange={(e) => setResNotes(e.target.value)} required />
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn--secondary" onClick={() => setResolveTarget(null)}>Cancel</button>
            <button type="submit" className="btn btn--primary">Save Decision</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
