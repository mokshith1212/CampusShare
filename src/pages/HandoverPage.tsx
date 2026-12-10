import React, { useEffect, useState, useCallback } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  QrCode,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  ClipboardCheck,
  ShieldAlert,
} from 'lucide-react';
import { api } from '../api/client';
import { ConditionRecord, HandoverToken } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { SignedOutGate } from '../components/SignedOutGate';
import { formatCampusTime } from '../utils/format';
import '../styles/features.css';

interface LookupExchange {
  id: number;
  listing_id: number;
  listing_title: string;
  listing_category: string;
  requester_id: number;
  owner_id: number;
  requester_name: string;
  owner_name: string;
  gear_state: string;
  handoff_code: string;
  handoff_spot: string;
  proposed_window: string;
  due_at: string | null;
  checked_out_at: string | null;
  returned_at: string | null;
  escrow_amount: number;
}

export function HandoverPage() {
  const { requestId } = useParams();
  const [searchParams] = useSearchParams();
  const tokenParam = searchParams.get('token');
  const { user, loading: authLoading } = useAuth();
  const { notify } = useToast();

  const [exchange, setExchange] = useState<LookupExchange | null>(null);
  const [activeTokens, setActiveTokens] = useState<HandoverToken[]>([]);
  const [conditions, setConditions] = useState<ConditionRecord[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [verifying, setVerifying] = useState(false);

  // Condition checklist form
  const [pinInput, setPinInput] = useState('');
  const [grade, setGrade] = useState<'Excellent' | 'Good' | 'Fair' | 'Damaged'>('Good');
  const [scratches, setScratches] = useState('');
  const [missing, setMissing] = useState('None');
  const [compCount, setCompCount] = useState(1);
  const [accessories, setAccessories] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');

  const loadHandover = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const qs = tokenParam ? `token=${encodeURIComponent(tokenParam)}` : `requestId=${requestId}`;
      const res = await api<{
        exchange: LookupExchange;
        matchedToken: HandoverToken | null;
        activeTokens: HandoverToken[];
        conditions: ConditionRecord[];
      }>(`/api/handover/lookup?${qs}`);
      setExchange(res.exchange);
      setActiveTokens(res.activeTokens);
      setConditions(res.conditions);

      const expectedAction = res.exchange.gear_state === 'ESCROWED' ? 'pickup' : 'return';
      const currentToken = res.activeTokens.find((t) => t.action_type === expectedAction && !t.used_at);
      if (currentToken) {
        const verifyUrl = `${window.location.origin}/handover/verify?token=${currentToken.token}`;
        const url = await QRCode.toDataURL(verifyUrl, { width: 220, margin: 1, color: { dark: '#252720', light: '#FFFEFA' } });
        setQrDataUrl(url);
      } else {
        setQrDataUrl('');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load handover details', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, requestId, tokenParam, notify]);

  useEffect(() => {
    if (!authLoading) loadHandover();
  }, [authLoading, loadHandover]);

  if (!authLoading && !user) {
    return (
      <SignedOutGate
        eyebrow="Verified Handover"
        title="Sign in to verify pickup or return"
        description="QR and 6-digit PIN verification is restricted to the lender and borrower of this exchange."
      />
    );
  }

  if (loading) {
    return (
      <div className="container feature-page">
        <div className="desk-loading" />
      </div>
    );
  }

  if (!exchange) {
    return (
      <div className="container feature-page">
        <div className="paper-panel" style={{ padding: 28 }}>
          <h1 className="display-md">Exchange not found</h1>
          <Link to="/exchanges" className="btn btn--secondary" style={{ marginTop: 12 }}>
            Back to Exchanges
          </Link>
        </div>
      </div>
    );
  }

  const isBorrower = user?.id === exchange.requester_id;
  const isOwner = user?.id === exchange.owner_id;
  const actionType: 'pickup' | 'return' | null =
    exchange.gear_state === 'ESCROWED'
      ? 'pickup'
      : ['CHECKED_OUT', 'OVERDUE'].includes(exchange.gear_state)
      ? 'return'
      : null;

  const activeCred = actionType
    ? activeTokens.find((t) => t.action_type === actionType && !t.used_at) || null
    : null;

  const canSubmitVerification =
    (actionType === 'pickup' && isBorrower) || (actionType === 'return' && isOwner);

  const pickupRecord = conditions.find((c) => c.stage === 'pickup');
  const returnRecord = conditions.find((c) => c.stage === 'return');

  const handleGenerate = async () => {
    if (!actionType) return;
    setGenerating(true);
    try {
      await api(`/api/handover/${exchange.id}/generate`, {
        method: 'POST',
        body: JSON.stringify({ action_type: actionType }),
      });
      notify(`${actionType === 'pickup' ? 'Pickup' : 'Return'} QR & PIN generated`);
      await loadHandover();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not generate credential', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent, useQrToken = false) => {
    e.preventDefault();
    if (!actionType) return;
    setFormError('');
    setVerifying(true);
    try {
      await api('/api/handover/verify', {
        method: 'POST',
        body: JSON.stringify({
          request_id: exchange.id,
          action_type: actionType,
          token: useQrToken ? tokenParam || activeCred?.token : undefined,
          pin_code: useQrToken ? undefined : pinInput,
          condition_grade: grade,
          scratches_notes: scratches,
          missing_components: missing,
          component_count: compCount,
          accessories,
          notes,
        }),
      });
      notify(
        actionType === 'pickup'
          ? 'Pickup verified and condition logged! Borrow period is now active.'
          : 'Return verified, condition saved, and escrow credits released!'
      );
      setPinInput('');
      await loadHandover();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Verification failed';
      setFormError(msg);
      notify(msg, 'error');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="container feature-page">
      <div className="detail-breadcrumb">
        <Link to="/exchanges" className="back-link">
          <ArrowLeft size={15} />
          Back to Exchanges
        </Link>
        <span className="crumb-sep">/</span>
        <span className="font-mono">{exchange.handoff_code}</span>
        <span className="crumb-sep">/</span>
        <span>{exchange.gear_state}</span>
      </div>

      <header className="feature-head">
        <div>
          <span className="eyebrow eyebrow--forest">QR &amp; PIN Verified Handover</span>
          <h1 className="display-lg">{exchange.listing_title}</h1>
          <p className="feature-sub">
            Lender: <strong>{exchange.owner_name}</strong> · Borrower: <strong>{exchange.requester_name}</strong> ·
            Landmark: {exchange.handoff_spot}
          </p>
        </div>

        <Link
          to={`/disputes?refType=exchange&refId=${exchange.id}`}
          className="btn btn--secondary btn--sm"
        >
          <ShieldAlert size={14} />
          Report issue / Dispute
        </Link>
      </header>

      <div className="two-col-split">
        {/* Left: QR / PIN Credential Panel + Instructions */}
        <div className="handover-qr-box paper-panel">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <h2 className="display-md">
              {actionType === 'pickup'
                ? 'Step 1: Pickup Verification'
                : actionType === 'return'
                ? 'Step 2: Return Verification'
                : `Exchange Status: ${exchange.gear_state}`}
            </h2>
            <span className="tag tag--available">{exchange.gear_state}</span>
          </div>

          {actionType ? (
            <>
              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                {actionType === 'pickup'
                  ? 'Meet at the agreed SIT landmark. Either student can generate the single-use QR/PIN below; the borrower inspects the item, submits the pickup checklist, and confirms with the PIN or QR scan.'
                  : 'When returning the item, generate a fresh return QR/PIN. The lender verifies the returned condition against the pickup checklist and confirms receipt to release escrow credits.'}
              </p>

              {activeCred ? (
                <div className="qr-frame">
                  {qrDataUrl ? <img src={qrDataUrl} alt="Single-use handover verification QR code" /> : <QrCode size={64} />}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div>
                      <span className="spec-lbl">6-Digit Fallback PIN</span>
                      <div className="pin-display">{activeCred.pin_code}</div>
                    </div>
                    <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                      Single-use · Expires {new Date(activeCred.expires_at).toLocaleString()} ·{' '}
                      {activeCred.max_attempts - activeCred.attempts} PIN attempts left
                    </span>
                  </div>
                </div>
              ) : (
                <div className="linen-panel" style={{ padding: 18 }}>
                  <p style={{ margin: '0 0 12px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                    No active {actionType} credential generated yet.
                  </p>
                  <button type="button" className="btn btn--primary" onClick={handleGenerate} disabled={generating}>
                    <QrCode size={15} />
                    {generating ? 'Generating…' : `Generate ${actionType} QR & PIN`}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="linen-panel" style={{ padding: 18, display: 'flex', alignItems: 'center', gap: 10 }}>
              <CheckCircle2 size={18} color="#405B43" />
              <div>
                <strong>
                  {exchange.gear_state === 'RETURNED'
                    ? 'Handover and return completed.'
                    : `Current state: ${exchange.gear_state}`}
                </strong>
                <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
                  {exchange.returned_at && `Returned ${formatCampusTime(exchange.returned_at)}`}
                </div>
              </div>
            </div>
          )}

          {/* Recorded Condition History */}
          {conditions.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <h3 className="display-md" style={{ fontSize: '1.1rem', marginBottom: 10 }}>
                Saved Condition Checklists
              </h3>
              <div className="condition-compare">
                {pickupRecord && (
                  <div className="condition-snapshot">
                    <span className="eyebrow eyebrow--forest">Pickup Snapshot</span>
                    <strong>Grade: {pickupRecord.condition_grade}</strong>
                    <span>Components: {pickupRecord.component_count}</span>
                    <span>Missing: {pickupRecord.missing_components || 'None'}</span>
                    {pickupRecord.scratches_notes && <span>Wear: {pickupRecord.scratches_notes}</span>}
                    {pickupRecord.accessories && <span>Included: {pickupRecord.accessories}</span>}
                    {pickupRecord.notes && <span>Notes: {pickupRecord.notes}</span>}
                    <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                      Logged by {pickupRecord.submitter_name} · {formatCampusTime(pickupRecord.created_at)}
                    </span>
                  </div>
                )}

                {returnRecord && (
                  <div className="condition-snapshot">
                    <span className="eyebrow eyebrow--terracotta">Return Snapshot</span>
                    <strong>Grade: {returnRecord.condition_grade}</strong>
                    <span>Components: {returnRecord.component_count}</span>
                    <span>Missing: {returnRecord.missing_components || 'None'}</span>
                    {returnRecord.scratches_notes && <span>New wear: {returnRecord.scratches_notes}</span>}
                    {returnRecord.accessories && <span>Returned: {returnRecord.accessories}</span>}
                    {returnRecord.notes && <span>Notes: {returnRecord.notes}</span>}
                    <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                      Logged by {returnRecord.submitter_name} · {formatCampusTime(returnRecord.created_at)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Checklist + Verification Form */}
        <div className="paper-panel" style={{ padding: 22 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <ClipboardCheck size={18} color="#405B43" />
            <h2 className="display-md">
              {actionType === 'return' ? 'Return Condition Checklist' : 'Pickup Condition Checklist'}
            </h2>
          </div>

          {!actionType ? (
            <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-secondary)' }}>
              No pending handover verification for this exchange. Saved condition logs are preserved on the left.
            </p>
          ) : !canSubmitVerification ? (
            <div className="linen-panel" style={{ padding: 16 }}>
              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                {actionType === 'pickup'
                  ? `Waiting for the borrower (${exchange.requester_name}) to inspect the item and confirm pickup using the QR code or 6-digit PIN.`
                  : `Waiting for the resource owner (${exchange.owner_name}) to inspect the returned item and confirm receipt.`}
              </p>
            </div>
          ) : (
            <form onSubmit={(e) => handleVerifySubmit(e, false)} className="modal-form">
              <div className="field">
                <label className="field__label" htmlFor="cond-grade">
                  Overall physical condition
                </label>
                <select
                  id="cond-grade"
                  className="select"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value as 'Excellent' | 'Good' | 'Fair' | 'Damaged')}
                >
                  <option value="Excellent">Excellent</option>
                  <option value="Good">Good</option>
                  <option value="Fair">Fair</option>
                  <option value="Damaged">Damaged</option>
                </select>
              </div>

              <div className="profile-two-col">
                <div className="field">
                  <label className="field__label" htmlFor="comp-count">
                    Component count
                  </label>
                  <input
                    id="comp-count"
                    type="number"
                    min={1}
                    max={50}
                    className="input"
                    value={compCount}
                    onChange={(e) => setCompCount(Number(e.target.value))}
                  />
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="cond-missing">
                    Missing components
                  </label>
                  <input
                    id="cond-missing"
                    className="input"
                    value={missing}
                    onChange={(e) => setMissing(e.target.value)}
                    placeholder="None"
                  />
                </div>
              </div>

              <div className="field">
                <label className="field__label" htmlFor="cond-scratch">
                  {actionType === 'return' ? 'Newly observed damage or wear' : 'Existing scratches or wear'}
                </label>
                <input
                  id="cond-scratch"
                  className="input"
                  value={scratches}
                  onChange={(e) => setScratches(e.target.value)}
                  placeholder="e.g., Minor scuff on corner, screen clean"
                />
              </div>

              <div className="field">
                <label className="field__label" htmlFor="cond-acc">
                  Accessories included
                </label>
                <input
                  id="cond-acc"
                  className="input"
                  value={accessories}
                  onChange={(e) => setAccessories(e.target.value)}
                  placeholder="e.g., USB-B cable, protective cover, jumper strip"
                />
              </div>

              <div className="field">
                <label className="field__label" htmlFor="cond-notes">
                  Condition notes
                </label>
                <textarea
                  id="cond-notes"
                  className="textarea"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional inspection observations"
                />
              </div>

              {!tokenParam && (
                <div className="field">
                  <label className="field__label" htmlFor="pin-entry">
                    6-digit handover PIN
                  </label>
                  <input
                    id="pin-entry"
                    className="input font-mono"
                    maxLength={6}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 6-digit PIN"
                    required={!tokenParam}
                  />
                </div>
              )}

              {grade === 'Damaged' && actionType === 'return' && (
                <div className="care-callout">
                  <AlertTriangle size={16} />
                  <div>
                    <strong>Condition differs from pickup?</strong>
                    <p>You can still log this return record and immediately open a dispute for moderator review.</p>
                  </div>
                </div>
              )}

              {formError && (
                <div className="form-error-note" role="alert">
                  {formError}
                </div>
              )}

              {tokenParam && activeCred?.token === tokenParam ? (
                <button
                  type="button"
                  className="btn btn--primary btn--lg"
                  disabled={verifying}
                  onClick={(e) => handleVerifySubmit(e, true)}
                >
                  <ShieldCheck size={16} />
                  {verifying ? 'Verifying QR…' : `Confirm ${actionType} via QR Token`}
                </button>
              ) : (
                <button type="submit" className="btn btn--primary btn--lg" disabled={verifying || !activeCred}>
                  {verifying && <span className="btn__spinner" aria-hidden="true" />}
                  {verifying ? 'Verifying…' : `Verify PIN & Confirm ${actionType}`}
                </button>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
