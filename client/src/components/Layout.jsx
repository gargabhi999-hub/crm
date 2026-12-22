import React, { useState, useEffect } from 'react';
import { Outlet, NavLink } from 'react-router-dom';
import Sidebar from './Sidebar';
import NotificationBell from './NotificationBell';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import {
  Menu,
  LayoutDashboard, PhoneCall, Star, Calendar, MoreHorizontal
} from 'lucide-react';

const Layout = () => {
  const [sidebarOpen, setSidebarOpen]     = useState(false);
  const [isCollapsed, setIsCollapsed]     = useState(true);
  const { user, refreshUser, hasFeature } = useAuth();
  const { socket } = useSocket();

  useEffect(() => {
    if (!socket || !user) return;
    const onConfigUpdated = (payload) => {
      const myAdminId = user.role === 'admin' ? (user._id || user.id) : user.adminId;
      if (!payload?.adminId || payload.adminId === myAdminId) {
        refreshUser();
      }
    };
    socket.on('feature_config_updated', onConfigUpdated);
    return () => socket.off('feature_config_updated', onConfigUpdated);
  }, [socket, user, refreshUser]);

  const role = user?.role || 'agent';

  /* Mobile bottom-nav items per role */
  const mobileNav = (role === 'agent'
    ? [
        { path: '/dashboard',    icon: LayoutDashboard, label: 'Home' },
        { path: '/workflow',     icon: PhoneCall,       label: 'Workflow', featureKey: 'agentWorkflow' },
        { path: '/leads',        icon: Star,            label: 'Leads', featureKey: 'leadTracking' },
        { path: '/appointments', icon: Calendar,        label: 'Appts', featureKey: 'appointments' },
      ]
    : [
        { path: '/dashboard',    icon: LayoutDashboard, label: 'Home' },
        { path: '/contacts',     icon: Star,            label: 'Contacts', featureKey: 'allContacts' },
        { path: '/leads',        icon: Star,            label: 'Leads', featureKey: 'leadTracking' },
        { path: '/reports',      icon: MoreHorizontal,  label: 'More', featureKey: 'reports' },
      ]
  ).filter((item) => role === 'superadmin' || !item.featureKey || hasFeature(item.featureKey));

  return (
    <div className="layout-root">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        isCollapsed={isCollapsed}
        setIsCollapsed={setIsCollapsed}
      />

      {/* Main wrapper — shifts right on desktop */}
      <div
        className="layout-main"
        style={{
          '--sidebar-offset': isCollapsed
            ? '74px'
            : '260px',
        }}
      >
        {/* ── Page content ── */}
        <header className="pinned-page-topbar">
          <div className="pinned-page-topbar-left">
            <button
              className="btn btn-ghost btn-icon topbar-hamburger"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="hamburger-icon-responsive" />
            </button>
            <div id="pinned-page-title-slot" className="pinned-page-title-slot" />
          </div>

          <div className="pinned-page-topbar-right">
            <div id="pinned-page-actions-slot" className="pinned-page-actions-slot" />
            <div className="pinned-bell-wrap">
              <NotificationBell />
            </div>
          </div>
        </header>

        <main className="layout-content">
          <div className="layout-content-inner animate-fade-up">
            <Outlet />
          </div>
        </main>

        {/* ── Mobile Bottom Navigation ── */}
        <nav className="bottom-nav">
          {mobileNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) =>
                  `bottom-nav-item${isActive ? ' active' : ''}`
                }
              >
                <Icon size={22} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <style>{`
        .layout-root {
          display: flex;
          min-height: 100vh;
          min-height: 100dvh;
          background: linear-gradient(180deg, #f5f9ff 0%, #eaf3ff 55%, #f2f7ff 100%);
        }

        /* Main area */
        .layout-main {
          flex: 1;
          display: flex;
          flex-direction: column;
          min-width: 0;
          height: 100vh;
          height: 100dvh;
          overflow: hidden;
        }

        /* Desktop: offset for sidebar */
        @media (min-width: 1025px) {
          .layout-main {
            margin-left: var(--sidebar-offset);
            transition: margin-left var(--t-base) var(--ease);
          }
        }

        /* ── Pinned Page Header Row (stays fixed above scroll area, no dark bar) ── */
        .pinned-page-topbar {
          flex-shrink: 0;
          z-index: 1000;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          flex-wrap: wrap;
          padding: 14px var(--page-px) 10px;
          background: transparent;
        }
        .pinned-page-topbar-left {
          display: flex;
          align-items: center;
          gap: 12px;
          flex: 1 1 220px;
          min-width: 0;
        }
        .pinned-page-title-slot {
          flex: 1;
          min-width: 0;
        }
        .pinned-title-block {
          min-width: 0;
        }
        .pinned-title-row {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }
        .pinned-page-title {
          font-size: var(--h1);
          font-weight: 900;
          color: var(--text-primary);
          margin: 0;
          letter-spacing: -0.03em;
          line-height: 1.15;
        }
        .pinned-page-subtitle {
          font-size: 0.8rem;
          color: var(--text-muted);
          margin: 2px 0 0;
          font-weight: 500;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .pinned-page-topbar-right {
          display: flex;
          align-items: center;
          justify-content: flex-end;
          gap: 10px;
          flex-wrap: wrap;
          flex-shrink: 0;
        }
        .pinned-page-actions-slot,
        .pinned-actions-row {
          display: flex;
          align-items: center;
          justify-content: flex-end;
          gap: 10px;
          flex-wrap: wrap;
        }
        .pinned-bell-wrap {
          display: flex;
          align-items: center;
          flex-shrink: 0;
        }

        .topbar-hamburger {
          display: none;
          background: rgba(255, 255, 255, 0.92) !important;
          border: 1px solid rgba(37, 99, 235, 0.18) !important;
          box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
          color: #0f172a !important;
          flex-shrink: 0;
        }
        .topbar-hamburger:hover {
          background: #ffffff !important;
          color: var(--primary) !important;
        }
        .hamburger-icon-responsive { width: 22px; height: 22px; color: #0f172a; }
        @media (max-width: 1024px) {
          .topbar-hamburger { display: flex; }
        }
        @media (max-width: 640px) {
          .pinned-page-topbar { padding: calc(10px + env(safe-area-inset-top, 0px)) 14px 8px; gap: 10px; }
          .pinned-page-topbar-left { flex: 1 1 auto; }
          .pinned-page-subtitle { white-space: normal; font-size: 0.75rem; }
          .topbar-hamburger { width: 40px!important; height: 40px!important; }
          .hamburger-icon-responsive { width: 22px!important; height: 22px!important; }
        }

        /* ── Content area ── */
        .layout-content {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          overscroll-behavior-y: contain;
          -webkit-overflow-scrolling: touch;
          padding-bottom: 0;
        }
        /* Pad bottom on mobile for bottom nav + iOS/Android safe area */
        @media (max-width: 1024px) {
          .layout-content { padding-bottom: calc(var(--bottom-nav-height) + env(safe-area-inset-bottom, 0px)); }
        }
        .layout-content-inner {
          max-width: 1600px;
          margin: 0 auto;
          padding: 6px var(--page-px) var(--page-py);
          animation: revealUp var(--t-slow) var(--ease) forwards;
        }

        /* ── Bottom Navigation (mobile only) ── */
        .bottom-nav {
          display: none;
          position: fixed;
          bottom: 0; left: 0; right: 0;
          height: calc(var(--bottom-nav-height) + env(safe-area-inset-bottom, 0px));
          padding-bottom: env(safe-area-inset-bottom, 0px);
          background: rgba(255,255,255,0.94);
          backdrop-filter: blur(20px) saturate(180%);
          -webkit-backdrop-filter: blur(20px) saturate(180%);
          border-top: 1px solid var(--border);
          box-shadow: 0 -4px 20px rgba(37,99,235,0.08);
          z-index: 900;
        }
        @media (max-width: 1024px) {
          .bottom-nav {
            display: flex;
            align-items: stretch;
          }
        }
        .bottom-nav-item {
          flex: 1;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 3px;
          text-decoration: none;
          color: var(--text-muted);
          font-size: 0.62rem;
          font-weight: 700;
          transition: color var(--t-fast);
          padding: 6px 4px;
        }
        .bottom-nav-item.active { color: var(--primary); }
        .bottom-nav-item:hover  { color: var(--text-secondary); }
      `}</style>
    </div>
  );
};

export default Layout;
