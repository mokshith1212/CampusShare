import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ShieldAlert, Plus, FileText } from 'lucide-react';
import { api } from '../api/client';
import { Dispute, ExchangeRequest, SosTicket } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { SignedOutGate } from '../components/SignedOutGate';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { formatCampusTime } from '../utils/format';
import '../styles/features.css';

export function DisputesPage() {
  const { user, loading: authLoading } = useAuth();
  const { notify } = useToast();
  const [searchParams] = useSearchParams();

  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [exchanges, setExchanges] = useState<ExchangeRequest[]>([]);
  const [sosList, setSosList] = useState<SosTicket[]>([]);
  const [loading, setLoading] = useState(true);

  const [openCreate, setOpenCreate] = useState(Boolean(searchParams.get('refId')));
  const [refType, setRefType] = useState<'exchange' | 'sos'>(
    searchParams.get('refType') === 'sos' ? 'sos' : 'exchange'
  );
  const [refId, setRefId] = useState<number>(Number(searchParams.get('refId')) || 0);
  const [category, setCategory] = useState('Resource returned in a different condition');
  const [desc, setDesc] = useState('');
  const [evNote, setEvNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [evidenceTarget, setEvidenceTarget] = useState<Dispute | null>(null);
  const [addEvNote, setAddEvNote] = useState('');

  const loadData = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [dispRes, reqRes, sosRes] = await Promise.all([
        api<{ disputes: Dispute[]; categories: string[] }>('/api/disputes'),
        api<{ requests: ExchangeRequest[] }>('/api/requests'),
        api<{ tickets: SosTicket[] }>('/api/sos'),
      ]);
      setDisputes(dispRes.disputes);
      setCategories(dispRes.categories);
      setExchanges(reqRes.requests);
      setSosList(sosRes.tickets.filter((t) => t.requester_id === user.id || t.tutor_id === user.id));
      if (!refId && reqRes.requests[0]) {
        setRefId(reqRes.requests[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [user, refId]);

  useEffect(() => {
    if (!authLoading) loadData();
  }, [authLoading, loadData]);

  if (!authLoading && !user) {
    return (
      <SignedOutGate
        eyebrow="Dispute & Resolution Centre"
        title="Sign in to view or submit a dispute"
        description="Fair, evidence-backed review for overdue returns, condition differences, or SOS session issues."
      />
    );
  }

  const handleSubmitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api('/api/disputes', {
        method: 'POST',
        body: JSON.stringify({
          reference_type: refType,
          reference_id: refId,
          category,
          description: desc,
          evidence_note: evNote,
        }),
      });
      setOpenCreate(false);
      setDesc('');
      setEvNote('');
      notify('Dispute submitted. Held escrow remains protected pending review.');
      loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not submit dispute', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evidenceTarget) return;
    try {
      await api(`/api/disputes/${evidenceTarget.id}/evidence`, {
        method: 'POST',
        body: JSON.stringify({ note: addEvNote }),
      });
      setEvidenceTarget(null);
      setAddEvNote('');
      notify('Evidence added to dispute');
      loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to add evidence', 'error');
    }
  };

  return (
    <div className="container feature-page">
      <header className="feature-head">
        <div>
          <span className="eyebrow eyebrow--terracotta">Fair Resolution</span>
          <h1 className="display-lg">Dispute &amp; Resolution Centre</h1>
          <p className="feature-sub">
            Disputes preserve pickup/return condition checklists and freeze escrow until an SIT moderator reviews
            both sides.
          </p>
        </div>
        <button type="button" className="btn btn--secondary" onClick={() => setOpenCreate(true)}>
          <Plus size={15} /> Open Dispute
        </button>
      </header>

      {loading ? (
        <div className="desk-loading" />
      ) : disputes.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="No open or past disputes"
          description="If an item comes back damaged, missing parts, or an exchange cannot be settled directly, submit a dispute here."
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {disputes.map((d) => (
            <article key={d.id} className="paper-panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="font-mono handoff-code">DISP-{d.id}</span>
                  <span className="tag tag--resource">{d.category}</span>
                  <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                    {d.reference_type} #{d.reference_id} · {formatCampusTime(d.created_at)}
                  </span>
                </div>
                <span className={`tag ${d.status === 'RESOLVED' ? 'tag--available' : 'tag--pending'}`}>
                  {d.status}
                </span>
              </div>

              <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-primary)' }}>{d.description}</p>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                Reported by <strong>{d.reporter_name}</strong> regarding <strong>{d.against_name}</strong>
              </div>

              {d.resolution_notes && (
                <div className="linen-panel" style={{ padding: 12, fontSize: 13 }}>
                  <strong>Moderator outcome ({d.escrow_decision || 'reviewed'}):</strong> {d.resolution_notes}
                </div>
              )}

              {d.evidence && d.evidence.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 8, borderTop: '1px solid var(--border-hairline)' }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-muted)' }}>Submitted Evidence</span>
                  {d.evidence.map((ev) => (
                    <div key={ev.id} style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
                      <FileText size={12} style={{ display: 'inline', marginRight: 6 }} />
                      <strong>{ev.submitter_name}:</strong> {ev.note}
                    </div>
                  ))}
                </div>
              )}

              {['OPEN', 'UNDER_REVIEW', 'AWAITING_INFORMATION'].includes(d.status) && (
                <div>
                  <button type="button" className="btn btn--secondary btn--sm" onClick={() => setEvidenceTarget(d)}>
                    Add evidence / context
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <Modal open={openCreate} onClose={() => setOpenCreate(false)} title="Submit a Dispute" subtitle="Select the related exchange or SOS sprint and describe what happened.">
        <form onSubmit={handleSubmitDispute} className="modal-form">
          <div className="profile-two-col">
            <div className="field">
              <label className="field__label" htmlFor="dp-type">Type</label>
              <select id="dp-type" className="select" value={refType} onChange={(e) => setRefType(e.target.value as 'exchange' | 'sos')}>
                <option value="exchange">Resource / Skill Exchange</option>
                <option value="sos">SOS Doubt Sprint</option>
              </select>
            </div>
            <div className="field">
              <label className="field__label" htmlFor="dp-ref">Record</label>
              <select id="dp-ref" className="select" value={refId} onChange={(e) => setRefId(Number(e.target.value))}>
                {(refType === 'exchange' ? exchanges : sosList).map((item: ExchangeRequest | SosTicket) => (
                  <option key={item.id} value={item.id}>
                    #{item.id} · {'listing_title' in item ? item.listing_title : item.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="dp-cat">Category</label>
            <select id="dp-cat" className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="dp-desc">Issue description</label>
            <textarea id="dp-desc" className="textarea" value={desc} onChange={(e) => setDesc(e.target.value)} required />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="dp-ev">Supporting evidence note <span className="field__hint">Optional</span></label>
            <input id="dp-ev" className="input" value={evNote} onChange={(e) => setEvNote(e.target.value)} placeholder="e.g., Missing jumper wire bundle compared to pickup log" />
          </div>

          <div className="modal-actions">
            <button type="button" className="btn btn--secondary" onClick={() => setOpenCreate(false)}>Cancel</button>
            <button type="submit" className="btn btn--terracotta" disabled={submitting || !refId}>
              {submitting ? 'Submitting…' : 'Submit Dispute'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(evidenceTarget)} onClose={() => setEvidenceTarget(null)} title="Add Dispute Evidence" subtitle={`DISP-${evidenceTarget?.id}`}>
        <form onSubmit={handleAddEvidence} className="modal-form">
          <div className="field">
            <label className="field__label" htmlFor="ev-note">Details or observation</label>
            <textarea id="ev-note" className="textarea" value={addEvNote} onChange={(e) => setAddEvNote(e.target.value)} required />
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn--secondary" onClick={() => setEvidenceTarget(null)}>Cancel</button>
            <button type="submit" className="btn btn--primary">Submit Evidence</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
