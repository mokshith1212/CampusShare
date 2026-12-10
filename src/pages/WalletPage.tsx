import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Wallet, ArrowUpRight, ArrowDownLeft, Lock, Unlock } from 'lucide-react';
import { api } from '../api/client';
import { CreditAccount, LedgerTransaction } from '../types';
import { useAuth } from '../context/AuthContext';
import { SignedOutGate } from '../components/SignedOutGate';
import { formatCampusTime } from '../utils/format';
import '../styles/features.css';

export function WalletPage() {
  const { user, loading: authLoading } = useAuth();
  const [account, setAccount] = useState<CreditAccount | null>(null);
  const [txs, setTxs] = useState<LedgerTransaction[]>([]);
  const [filter, setFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    api<{ account: CreditAccount; transactions: LedgerTransaction[] }>('/api/wallet')
      .then((res) => {
        setAccount(res.account);
        setTxs(res.transactions);
      })
      .finally(() => setLoading(false));
  }, [user]);

  if (!authLoading && !user) {
    return (
      <SignedOutGate
        eyebrow="Campus Credits"
        title="Sign in to open your Credit Wallet"
        description="Track earned credits, escrow holds on active borrows, and your complete transaction ledger."
      />
    );
  }

  const filteredTxs = filter === 'ALL' ? txs : txs.filter((t) => t.tx_type === filter);

  return (
    <div className="container feature-page">
      <header className="feature-head">
        <div>
          <span className="eyebrow eyebrow--forest">Internal Points Only · Non-Monetary</span>
          <h1 className="display-lg">Campus Credits Wallet</h1>
          <p className="feature-sub">
            Campus Credits circulate strictly inside SIT CampusShare to keep equipment borrows fair and recognize peer
            tutors. Credits cannot be bought or exchanged for money.
          </p>
        </div>

        <Link to="/sos" className="btn btn--primary btn--sm">
          Earn credits via SOS Doubts
        </Link>
      </header>

      <div className="stat-strip">
        <div className="stat-cell">
          <span className="stat-cell__label">Available Balance</span>
          <span className="stat-cell__value">{account?.available_balance ?? 0}</span>
          <span className="stat-cell__hint">Ready for requests</span>
        </div>
        <div className="stat-cell">
          <span className="stat-cell__label">Held in Escrow</span>
          <span className="stat-cell__value" style={{ color: 'var(--terracotta-hover)' }}>
            {account?.held_balance ?? 0}
          </span>
          <span className="stat-cell__hint">Released on return</span>
        </div>
        <div className="stat-cell">
          <span className="stat-cell__label">Total Earned</span>
          <span className="stat-cell__value" style={{ color: 'var(--forest)' }}>
            {account?.total_earned ?? 0}
          </span>
          <span className="stat-cell__hint">Including 100 initial credits</span>
        </div>
        <div className="stat-cell">
          <span className="stat-cell__label">Total Spent</span>
          <span className="stat-cell__value">{account?.total_spent ?? 0}</span>
          <span className="stat-cell__hint">Completed borrows &amp; priority SOS</span>
        </div>
      </div>

      <div className="two-col-wide">
        <section className="paper-panel" style={{ overflow: 'hidden' }}>
          <div
            style={{
              padding: '15px 20px',
              backgroundColor: 'var(--bg-canvas)',
              borderBottom: '1px solid var(--border-hairline)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <h2 className="display-md">Transaction Ledger</h2>
            <select
              aria-label="Filter transactions by type"
              className="select select--compact"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="ALL">All entries</option>
              <option value="EARN">Earned</option>
              <option value="ESCROW_HOLD">Escrow hold</option>
              <option value="ESCROW_RELEASE">Escrow release</option>
              <option value="REFUND">Refunds</option>
              <option value="SPEND">Spent</option>
              <option value="ADJUSTMENT">Adjustments</option>
            </select>
          </div>

          {loading ? (
            <div className="desk-loading" />
          ) : filteredTxs.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--ink-muted)' }}>
              No ledger transactions match this filter.
            </div>
          ) : (
            <div>
              {filteredTxs.map((tx) => {
                const isCredit = tx.direction === 'CREDIT';
                const isHold = tx.direction === 'HOLD';
                return (
                  <div
                    key={tx.id}
                    style={{
                      padding: '14px 20px',
                      borderBottom: '1px solid var(--border-hairline)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 14,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                      <span
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: '50%',
                          backgroundColor: isCredit
                            ? 'var(--forest-tint)'
                            : isHold
                            ? 'var(--status-amber-bg)'
                            : 'var(--bg-linen)',
                          color: isCredit ? 'var(--forest)' : isHold ? 'var(--status-amber)' : 'var(--ink-secondary)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {isCredit ? (
                          <ArrowDownLeft size={15} />
                        ) : isHold ? (
                          <Lock size={14} />
                        ) : tx.direction === 'RELEASE' ? (
                          <Unlock size={14} />
                        ) : (
                          <ArrowUpRight size={15} />
                        )}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink-primary)' }}>
                          {tx.description}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                          <span className="font-mono">{tx.tx_type}</span> · {formatCampusTime(tx.created_at)}
                        </div>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div
                        className="font-mono"
                        style={{
                          fontSize: 14,
                          fontWeight: 600,
                          color: isCredit ? 'var(--forest)' : isHold ? 'var(--status-amber)' : 'var(--ink-primary)',
                        }}
                      >
                        {isCredit ? '+' : tx.direction === 'RELEASE' ? '' : '-'}
                        {tx.amount} cr
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Bal: {tx.balance_after}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <aside className="linen-panel" style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Wallet size={17} color="#405B43" />
            <h2 className="display-md">How Campus Credits Work</h2>
          </div>

          <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <strong>100 Initial Credits</strong> — Allocated once when your SIT account is created.
            </div>
            <div>
              <strong>Lending Academic Gear</strong> — Earn +10 reward credits plus the borrower’s escrow when return is
              confirmed.
            </div>
            <div>
              <strong>Resolving SOS Doubts</strong> — Earn 15–30 credits once the requester confirms your help.
            </div>
            <div>
              <strong>Escrow Holds</strong> — Borrowing deposits stay safely on hold until pickup and return checks
              complete. Cancelled requests refund automatically.
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
