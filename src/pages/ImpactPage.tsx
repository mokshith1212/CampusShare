import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import '../styles/features.css';

interface ImpactData {
  metrics: {
    totalResourcesShared: number;
    totalSkillListings: number;
    activeBorrows: number;
    completedBorrows: number;
    completedSkillExchanges: number;
    sosResolved: number;
    sosActive: number;
    studentsHelped: number;
    activeParticipants: number;
  };
  charts: {
    resourceCategoryBreakdown: { category: string; count: number }[];
    skillCategoryBreakdown: { category: string; count: number }[];
    sosBySubject: { subject: string; total: number; resolved: number }[];
    monthlyActivity: { month: string; exchanges: number; sos: number }[];
  };
}

export function ImpactPage() {
  const [data, setData] = useState<ImpactData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<ImpactData>('/api/impact')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return (
      <div className="container feature-page">
        <div className="desk-loading" />
      </div>
    );
  }

  const { metrics, charts } = data;
  const maxResCat = Math.max(1, ...charts.resourceCategoryBreakdown.map((c) => c.count));
  const maxSkillCat = Math.max(1, ...charts.skillCategoryBreakdown.map((c) => c.count));
  const maxMonthly = Math.max(1, ...charts.monthlyActivity.map((m) => m.exchanges + m.sos));

  return (
    <div className="container feature-page">
      <header className="feature-head">
        <div>
          <span className="eyebrow eyebrow--forest">Live SIT Valachil Records</span>
          <h1 className="display-lg">Campus Impact</h1>
          <p className="feature-sub">
            Aggregated directly from verified CampusShare database records—distinguishing active transactions from
            completed sharing across SIT.
          </p>
        </div>
      </header>

      <div className="stat-strip">
        <div className="stat-cell">
          <span className="stat-cell__label">Resources on Shelf</span>
          <span className="stat-cell__value">{metrics.totalResourcesShared}</span>
          <span className="stat-cell__hint">{metrics.activeBorrows} currently checked out</span>
        </div>
        <div className="stat-cell">
          <span className="stat-cell__label">Completed Borrows</span>
          <span className="stat-cell__value" style={{ color: 'var(--forest)' }}>{metrics.completedBorrows}</span>
          <span className="stat-cell__hint">Verified returns logged</span>
        </div>
        <div className="stat-cell">
          <span className="stat-cell__label">SOS Sprints Resolved</span>
          <span className="stat-cell__value" style={{ color: 'var(--terracotta-hover)' }}>{metrics.sosResolved}</span>
          <span className="stat-cell__hint">{metrics.sosActive} open or active now</span>
        </div>
        <div className="stat-cell">
          <span className="stat-cell__label">Students Helped</span>
          <span className="stat-cell__value">{metrics.studentsHelped}</span>
          <span className="stat-cell__hint">{metrics.activeParticipants} active SIT participants</span>
        </div>
      </div>

      <div className="two-col-split" style={{ marginBottom: 24 }}>
        <section className="paper-panel" style={{ padding: 22 }}>
          <h2 className="display-md" style={{ marginBottom: 14 }}>Resource Category Distribution</h2>
          <div className="bar-chart-list">
            {charts.resourceCategoryBreakdown.map((c) => (
              <div key={c.category} className="bar-row">
                <div className="bar-row__top">
                  <span>{c.category}</span>
                  <strong>{c.count}</strong>
                </div>
                <div className="bar-track">
                  <div className="bar-fill bar-fill--terracotta" style={{ width: `${(c.count / maxResCat) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="paper-panel" style={{ padding: 22 }}>
          <h2 className="display-md" style={{ marginBottom: 14 }}>Skill Exchange Activity by Topic</h2>
          <div className="bar-chart-list">
            {charts.skillCategoryBreakdown.map((c) => (
              <div key={c.category} className="bar-row">
                <div className="bar-row__top">
                  <span>{c.category}</span>
                  <strong>{c.count}</strong>
                </div>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${(c.count / maxSkillCat) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="two-col-split">
        <section className="paper-panel" style={{ padding: 22 }}>
          <h2 className="display-md" style={{ marginBottom: 14 }}>Monthly Exchange &amp; SOS Activity</h2>
          {charts.monthlyActivity.length === 0 ? (
            <p style={{ color: 'var(--ink-muted)', fontSize: 13.5 }}>No activity recorded yet.</p>
          ) : (
            <div className="bar-chart-list">
              {charts.monthlyActivity.map((m) => (
                <div key={m.month} className="bar-row">
                  <div className="bar-row__top">
                    <span className="font-mono">{m.month}</span>
                    <span>
                      {m.exchanges} exchanges · {m.sos} SOS
                    </span>
                  </div>
                  <div className="bar-track">
                    <div className="bar-fill" style={{ width: `${((m.exchanges + m.sos) / maxMonthly) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="linen-panel" style={{ padding: 22 }}>
          <h2 className="display-md" style={{ marginBottom: 14 }}>SOS Sessions by Subject</h2>
          <div className="bar-chart-list">
            {charts.sosBySubject.map((s) => (
              <div key={s.subject} style={{ display: 'flex', justifyContent: 'space-between', paddingBlock: 8, borderBottom: '1px solid var(--border-strong)', fontSize: 13.5 }}>
                <span>{s.subject}</span>
                <span>
                  <strong>{s.resolved}</strong> resolved / {s.total} total
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
