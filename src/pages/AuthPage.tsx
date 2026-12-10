import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import './AuthPage.css';

export function AuthPage() {
  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState<'login' | 'register'>(
    searchParams.get('mode') === 'register' ? 'register' : 'login'
  );
  const { user, demoUsers, login, register, switchDemoUser } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [major, setMajor] = useState('');
  const [gradYear, setGradYear] = useState('2nd Year · B.E.');
  const [campusZone, setCampusZone] = useState('SIT Central Library');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (user) {
      navigate('/dashboard');
    }
  }, [user, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (mode === 'register' && !email.toLowerCase().trim().endsWith('.edu')) {
      setFormError('Please enter a valid university .edu email address.');
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
        notify('Welcome back to CampusShare');
      } else {
        await register({ name, email, password, major, grad_year: gradYear, campus_zone: campusZone });
        notify('Campus account created and verified');
      }
      navigate('/dashboard');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed';
      setFormError(msg);
      notify(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async (id: number, studentName: string) => {
    try {
      await switchDemoUser(id);
      notify(`Signed in as ${studentName}`);
      navigate('/dashboard');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not switch student', 'error');
    }
  };

  return (
    <div className="container auth-page">
      <div className="auth-layout">
        <div className="auth-card paper-panel">
          <div className="auth-tabs">
            <button
              type="button"
              className={`auth-tab ${mode === 'login' ? 'is-active' : ''}`}
              onClick={() => setMode('login')}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`auth-tab ${mode === 'register' ? 'is-active' : ''}`}
              onClick={() => setMode('register')}
            >
              Join with .edu
            </button>
          </div>

          <div className="auth-card__body">
            <h1 className="display-md">
              {mode === 'login' ? 'Sign in to CampusShare' : 'Create your campus pass'}
            </h1>
            <p className="auth-sub">
              {mode === 'login'
                ? 'Sign in with your .edu demo account or choose an SIT student profile on the right.'
                : 'CampusShare is built for Srinivas Institute of Technology (SIT), Valachil. Registration requires a .edu email.'}
            </p>

            <form className="auth-form" onSubmit={handleSubmit}>
              {mode === 'register' && (
                <div className="field">
                  <label className="field__label" htmlFor="auth-name">
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    className="input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Elena Brooks"
                    required
                  />
                </div>
              )}

              <div className="field">
                <label className="field__label" htmlFor="auth-email">
                  University .edu email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  className="input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="arjun.shetty@sit-demo.edu"
                  required
                />
              </div>

              <div className="field">
                <label className="field__label" htmlFor="auth-pass">
                  Password
                </label>
                <input
                  id="auth-pass"
                  type="password"
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </div>

              {mode === 'register' && (
                <div className="auth-two-col">
                  <div className="field">
                    <label className="field__label" htmlFor="auth-major">
                      Major / Department
                    </label>
                    <input
                      id="auth-major"
                      className="input"
                      value={major}
                      onChange={(e) => setMajor(e.target.value)}
                      placeholder="Computer Science & Engineering"
                    />
                  </div>
                  <div className="field">
                    <label className="field__label" htmlFor="auth-zone">
                      Preferred SIT Campus Spot
                    </label>
                    <select
                      id="auth-zone"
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
                </div>
              )}

              {formError && (
                <div className="form-error-note" role="alert">
                  {formError}
                </div>
              )}

              <button type="submit" className="btn btn--primary btn--lg" disabled={submitting}>
                {submitting && <span className="btn__spinner" aria-hidden="true" />}
                {submitting ? 'Signing in…' : mode === 'login' ? 'Sign in' : 'Verify & Join'}
                {!submitting && <ArrowRight size={15} />}
              </button>
            </form>
          </div>
        </div>

        <aside className="auth-demo-panel linen-panel">
          <div className="auth-demo-panel__head">
            <ShieldCheck size={17} color="#405B43" />
            <span className="eyebrow eyebrow--forest">Demo student accounts</span>
          </div>
          <h2 className="display-md">SIT Valachil demo profiles</h2>
          <p className="auth-demo-panel__copy">
            Try CampusShare from any sample SIT student account (marked as @sit-demo.edu placeholders) to test
            borrowing requests, handoffs, and messages.
          </p>

          <div className="demo-roster">
            {demoUsers.map((d) => (
              <button
                key={d.id}
                type="button"
                className="demo-student-btn"
                onClick={() => handleDemo(d.id, d.name)}
              >
                <span className="demo-student-btn__avatar">{d.initials}</span>
                <span className="demo-student-btn__info">
                  <strong>{d.name}</strong>
                  <span>
                    {d.major} · {d.campus_zone}
                  </span>
                </span>
                <ArrowRight size={14} className="demo-student-btn__arrow" />
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
