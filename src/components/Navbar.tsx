import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Menu,
  X,
  Plus,
  ChevronDown,
  LogOut,
  User as UserIcon,
  LayoutDashboard,
  MessageSquare,
  Repeat,
  ArrowLeftRight,
  Settings,
  Bell,
  Wallet,
  Calendar,
  BarChart3,
  ShieldAlert,
  Shield,
} from 'lucide-react';
import { api } from '../api/client';
import { NotificationItem } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatCampusTime } from '../utils/format';
import './Navbar.css';

export function Navbar() {
  const { user, demoUsers, switchDemoUser, logout } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  const fetchHeaderStatus = useCallback(async () => {
    if (!user) {
      setBalance(null);
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    try {
      const [wRes, nRes] = await Promise.all([
        api<{ account: { available_balance: number } }>('/api/wallet'),
        api<{ notifications: NotificationItem[]; unreadCount: number }>('/api/notifications'),
      ]);
      setBalance(wRes.account.available_balance);
      setNotifications(nRes.notifications.slice(0, 6));
      setUnreadCount(nRes.unreadCount);
    } catch {
      // Non-blocking background header refresh
    }
  }, [user]);

  useEffect(() => {
    fetchHeaderStatus();
    if (!user) return;
    const timer = window.setInterval(fetchHeaderStatus, 25000);
    return () => window.clearInterval(timer);
  }, [user, fetchHeaderStatus]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setNotifOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  const handleDropdownKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);
    const nextIdx =
      e.key === 'ArrowDown' ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length;
    items[nextIdx]?.focus();
  };

  const handleMarkNotifRead = async (n: NotificationItem) => {
    try {
      await api(`/api/notifications/${n.id}/read`, { method: 'PATCH' });
      setNotifOpen(false);
      fetchHeaderStatus();
      navigate(n.link || '/dashboard');
    } catch {
      setNotifOpen(false);
      navigate(n.link || '/dashboard');
    }
  };

  const handleMarkAllRead = async () => {
    await api('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
    fetchHeaderStatus();
  };

  const handleDemoSwitch = async (id: number, name: string) => {
    try {
      await switchDemoUser(id);
      setMenuOpen(false);
      setMobileOpen(false);
      notify(`Signed in as ${name}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Switch failed', 'error');
    }
  };

  const handleLogout = async () => {
    await logout();
    setMenuOpen(false);
    setMobileOpen(false);
    notify('Signed out of CampusShare');
    navigate('/');
  };

  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Link to="/" className="brand-mark" onClick={() => setMobileOpen(false)}>
          <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <rect x="1.5" y="1.5" width="25" height="25" rx="5" fill="#405B43" />
            <path
              d="M8.5 20V12.5C8.5 9.46243 10.9624 7 14 7C17.0376 7 19.5 9.46243 19.5 12.5V20"
              stroke="#F7F5EF"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
            <path d="M11.5 20V14.5H16.5V20" stroke="#A8B49A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="14" cy="11" r="1.4" fill="#C77D59" />
          </svg>
          <span className="brand-mark__name">CampusShare</span>
        </Link>

        <nav className="desktop-nav" aria-label="Primary navigation">
          <NavLink to="/browse" className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}>
            Explore
          </NavLink>
          <NavLink to="/skills" className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}>
            Skills
          </NavLink>
          <NavLink to="/resources" className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}>
            Resources
          </NavLink>
          <NavLink to="/sos" className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}>
            SOS Doubts
          </NavLink>
          <NavLink to="/dashboard" className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}>
            Workspace
          </NavLink>
          <NavLink to="/exchanges" className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}>
            Exchanges
          </NavLink>
        </nav>

        <div className="header-actions">
          {user && balance !== null && (
            <Link to="/wallet" className="wallet-pill" title="Campus Credits Wallet">
              <Wallet size={14} />
              <span className="font-mono">{balance} cr</span>
            </Link>
          )}

          {user && (
            <div className="notif-menu" ref={notifRef}>
              <button
                type="button"
                className={`icon-nav-btn ${notifOpen ? 'is-active' : ''}`}
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setMenuOpen(false);
                }}
                aria-label={`Notifications${unreadCount ? ` (${unreadCount} unread)` : ''}`}
                title="Notifications"
              >
                <Bell size={17} />
                {unreadCount > 0 && <span className="notif-dot">{unreadCount > 9 ? '9+' : unreadCount}</span>}
              </button>

              {notifOpen && (
                <div className="notif-dropdown" role="dialog" aria-label="Notifications">
                  <div className="notif-dropdown__head">
                    <strong>Notifications</strong>
                    {unreadCount > 0 && (
                      <button type="button" className="notif-mark-all" onClick={handleMarkAllRead}>
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="notif-dropdown__list">
                    {notifications.length === 0 ? (
                      <div className="notif-empty">No notifications yet.</div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          className={`notif-row ${!n.is_read ? 'is-unread' : ''}`}
                          onClick={() => handleMarkNotifRead(n)}
                        >
                          <div className="notif-row__title">{n.title}</div>
                          <div className="notif-row__body">{n.body}</div>
                          <div className="notif-row__time">{formatCampusTime(n.created_at)}</div>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="notif-dropdown__foot">
                    <Link to="/notifications" onClick={() => setNotifOpen(false)}>
                      Open notification centre →
                    </Link>
                  </div>
                </div>
              )}
            </div>
          )}

          {user && (
            <NavLink
              to="/messages"
              className={({ isActive }) => `icon-nav-btn ${isActive ? 'is-active' : ''}`}
              aria-label="Messages"
              title="Messages"
            >
              <MessageSquare size={17} />
            </NavLink>
          )}

          <Link to="/post" className="btn btn--secondary btn--sm header-post-btn">
            <Plus size={15} />
            Post
          </Link>

          {user ? (
            <div className="user-menu" ref={dropdownRef}>
              <button
                type="button"
                className="user-menu__trigger"
                onClick={() => {
                  setMenuOpen((o) => !o);
                  setNotifOpen(false);
                }}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
              >
                <span className="user-menu__avatar">{user.initials}</span>
                <span className="user-menu__name">{user.name.split(' ')[0]}</span>
                <ChevronDown size={14} className={`chevron ${menuOpen ? 'is-open' : ''}`} />
              </button>

              {menuOpen && (
                <div className="user-dropdown" role="menu" onKeyDown={handleDropdownKeyDown}>
                  <div className="user-dropdown__head">
                    <div className="user-dropdown__full">{user.name}</div>
                    <div className="user-dropdown__meta">{user.email}</div>
                  </div>

                  <div className="user-dropdown__links">
                    <Link to="/dashboard" className="dropdown-item" role="menuitem" onClick={() => setMenuOpen(false)}>
                      <LayoutDashboard size={15} />
                      Workspace
                    </Link>
                    <Link to="/exchanges" className="dropdown-item" role="menuitem" onClick={() => setMenuOpen(false)}>
                      <ArrowLeftRight size={15} />
                      My Exchanges
                    </Link>
                    <Link to="/calendar" className="dropdown-item" role="menuitem" onClick={() => setMenuOpen(false)}>
                      <Calendar size={15} />
                      Calendar &amp; Slots
                    </Link>
                    <Link to="/wallet" className="dropdown-item" role="menuitem" onClick={() => setMenuOpen(false)}>
                      <Wallet size={15} />
                      Credits Wallet
                    </Link>
                    <Link to="/disputes" className="dropdown-item" role="menuitem" onClick={() => setMenuOpen(false)}>
                      <ShieldAlert size={15} />
                      Dispute Centre
                    </Link>
                    <Link to="/impact" className="dropdown-item" role="menuitem" onClick={() => setMenuOpen(false)}>
                      <BarChart3 size={15} />
                      Campus Impact
                    </Link>
                    <Link to="/profile" className="dropdown-item" role="menuitem" onClick={() => setMenuOpen(false)}>
                      <UserIcon size={15} />
                      Profile &amp; Badges
                    </Link>
                    <Link to="/settings" className="dropdown-item" role="menuitem" onClick={() => setMenuOpen(false)}>
                      <Settings size={15} />
                      Settings
                    </Link>
                    {user.role === 'admin' && (
                      <Link
                        to="/admin"
                        className="dropdown-item"
                        style={{ color: 'var(--terracotta-hover)', fontWeight: 600 }}
                        role="menuitem"
                        onClick={() => setMenuOpen(false)}
                      >
                        <Shield size={15} />
                        Admin Moderation
                      </Link>
                    )}
                  </div>

                  {demoUsers.length > 0 && (
                    <div className="user-dropdown__switcher">
                      <div className="dropdown-section-label">
                        <Repeat size={11} /> Switch student
                      </div>
                      {demoUsers.slice(0, 3).map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          role="menuitem"
                          className={`dropdown-item dropdown-item--compact ${d.id === user.id ? 'is-current' : ''}`}
                          onClick={() => handleDemoSwitch(d.id, d.name)}
                        >
                          <span className="mini-avatar">{d.initials}</span>
                          <span>{d.name}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="user-dropdown__foot">
                    <button
                      type="button"
                      role="menuitem"
                      className="dropdown-item dropdown-item--danger"
                      onClick={handleLogout}
                    >
                      <LogOut size={15} />
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="auth-cta-group">
              <Link to="/auth" className="btn btn--ghost btn--sm">
                Sign in
              </Link>
              <Link to="/auth?mode=register" className="btn btn--primary btn--sm">
                Join with .edu
              </Link>
            </div>
          )}

          <button
            type="button"
            className="mobile-menu-toggle"
            onClick={() => setMobileOpen((o) => !o)}
            aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="mobile-drawer animate-settle">
          <div className="container mobile-drawer__inner">
            <nav className="mobile-drawer__nav" aria-label="Mobile navigation">
              <NavLink to="/browse" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Explore All</NavLink>
              <NavLink to="/skills" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Skill Exchange</NavLink>
              <NavLink to="/resources" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Resource Lending</NavLink>
              <NavLink to="/sos" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>SOS Doubts</NavLink>
              <NavLink to="/dashboard" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Workspace</NavLink>
              <NavLink to="/exchanges" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>My Exchanges</NavLink>
              <NavLink to="/calendar" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Calendar &amp; Slots</NavLink>
              <NavLink to="/wallet" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Credits Wallet</NavLink>
              <NavLink to="/notifications" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Notifications</NavLink>
              <NavLink to="/messages" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Messages</NavLink>
              <NavLink to="/disputes" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Dispute Centre</NavLink>
              <NavLink to="/impact" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Campus Impact</NavLink>
              <NavLink to="/post" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Post a Listing</NavLink>
              {user && (
                <>
                  <NavLink to="/profile" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Profile ({user.name})</NavLink>
                  <NavLink to="/settings" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Settings</NavLink>
                  {user.role === 'admin' && (
                    <NavLink to="/admin" className="mobile-nav-item" onClick={() => setMobileOpen(false)}>Admin Moderation</NavLink>
                  )}
                </>
              )}
            </nav>

            <div className="mobile-drawer__auth">
              {user ? (
                <button type="button" className="btn btn--secondary" style={{ width: '100%' }} onClick={handleLogout}>
                  Sign out ({user.name.split(' ')[0]})
                </button>
              ) : (
                <div className="mobile-auth-pair">
                  <Link to="/auth" className="btn btn--secondary" onClick={() => setMobileOpen(false)}>Sign in</Link>
                  <Link to="/auth?mode=register" className="btn btn--primary" onClick={() => setMobileOpen(false)}>Join with .edu</Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
