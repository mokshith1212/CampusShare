import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Save } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { SignedOutGate } from '../components/SignedOutGate';
import './SettingsPage.css';

export function SettingsPage() {
  const { user, refreshUser, loading } = useAuth();
  const { notify } = useToast();

  const [emailAlerts, setEmailAlerts] = useState(true);
  const [showMajor, setShowMajor] = useState(true);
  const [campusZone, setCampusZone] = useState('SIT Central Library');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setEmailAlerts(user.email_alerts !== 0 && user.email_alerts !== false);
      setShowMajor(user.show_major !== 0 && user.show_major !== false);
      setCampusZone(user.campus_zone || 'SIT Central Library');
    }
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          campus_zone: campusZone,
          email_alerts: emailAlerts,
          show_major: showMajor,
        }),
      });
      await refreshUser();
      notify('Settings saved');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!loading && !user) {
    return (
      <SignedOutGate
        eyebrow="Account Settings"
        title="Sign in to manage settings"
        description="Configure handoff notifications and campus visibility preferences."
      />
    );
  }

  return (
    <div className="container settings-page">
      <div className="settings-layout">
        <aside className="settings-nav">
          <h1 className="display-md">Settings</h1>
          <nav aria-label="Account sections" className="settings-nav__links">
            <Link to="/profile">Student profile</Link>
            <Link to="/settings" className="is-current">Preferences</Link>
            <Link to="/exchanges">Exchange history</Link>
          </nav>
        </aside>

        <form className="settings-list" onSubmit={handleSave}>
          <section className="settings-row">
            <div className="settings-row__info">
              <h2>Default campus handoff spot</h2>
              <p>Pre-selected when you post new items or propose a library meetup.</p>
            </div>
            <div className="settings-row__control">
              <select
                aria-label="Default campus handoff spot"
                className="select"
                value={campusZone}
                onChange={(e) => setCampusZone(e.target.value)}
              >
                <option value="SIT Central Library">SIT Central Library</option>
                <option value="CSE Block">CSE Block</option>
                <option value="ECE & Makerspace Lab">ECE &amp; Makerspace Lab</option>
                <option value="Main Academic Block">Main Academic Block</option>
                <option value="Valachil Campus">Valachil Campus</option>
              </select>
            </div>
          </section>

          <section className="settings-row">
            <div className="settings-row__info">
              <h2>Email notifications</h2>
              <p>
                Receive an email at <span className="font-mono">{user?.email}</span> when a classmate requests an
                item or confirms a meetup.
              </p>
            </div>
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={emailAlerts}
                onChange={(e) => setEmailAlerts(e.target.checked)}
              />
              <span>{emailAlerts ? 'Enabled' : 'Paused'}</span>
            </label>
          </section>

          <section className="settings-row">
            <div className="settings-row__info">
              <h2>Show department &amp; class year</h2>
              <p>Displays your major and graduation year alongside your listings and peer clinics.</p>
            </div>
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={showMajor}
                onChange={(e) => setShowMajor(e.target.checked)}
              />
              <span>{showMajor ? 'Visible to .edu peers' : 'Hidden on cards'}</span>
            </label>
          </section>

          <div className="settings-actions">
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? <span className="btn__spinner" aria-hidden="true" /> : <Save size={15} />}
              {saving ? 'Saving…' : 'Save preferences'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
