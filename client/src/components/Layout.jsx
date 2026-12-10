import React, { useState } from 'react';
import { Outlet, NavLink } from 'react-router-dom';
import Sidebar from './Sidebar';
import NotificationBell from './NotificationBell';
import { useAuth } from '../contexts/AuthContext';
import {
  Menu,
  LayoutDashboard, PhoneCall, Star, Calendar, MoreHorizontal
} from 'lucide-react';

const Layout = () => {
  const [sidebarOpen, setSidebarOpen]     = useState(false);
  const [isCollapsed, setIsCollapsed]     = useState(true);
  const { user } = useAuth();

  const role = user?.role || 'agent';

  /* Mobile bottom-nav items per role */
  const mobileNav = role === 'agent'
    ? [
        { path: '/dashboard',    icon: LayoutDashboard, label: 'Home' },
        { path: '/workflow',     icon: PhoneCall,       label: 'Workflow' },
        { path: '/leads',        icon: Star,            label: 'Leads' },
        { path: '/appointments', icon: Calendar,        label: 'Appts' },
      ]
    : [
        { path: '/dashboard',    icon: LayoutDashboard, label: 'Home' },
        { path: '/contacts',     icon: Star,            label: 'Contacts' },
        { path: '/leads',        icon: Star,            label: 'Leads' },
        { path: '/reports',      icon: MoreHorizontal,  label: 'More' },
      ];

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
        <main className="layout-content">
          {/* Floating top-right Notification Bell (and mobile menu toggle) without any top bar */}
          <div className="floating-top-actions">
            <button
              className="btn btn-ghost btn-icon topbar-hamburger"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="hamburger-icon-responsive" />
            </button>
            <div className="floating-bell-wrap">
              <NotificationBell />
            </div>
          </div>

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
          background: linear-gradient(180deg, #f5f9ff 0%, #eaf3ff 55%, #f2f7ff 100%);
        }

        /* Main area */
        .layout-main {
          flex: 1;
          display: flex;
          flex-direction: column;
          min-width: 0;
          height: 100vh;
          overflow: hidden;
        }

        /* Desktop: offset for sidebar */
        @media (min-width: 1025px) {
          .layout-main {
            margin-left: var(--sidebar-offset);
            transition: margin-left var(--t-base) var(--ease);
          }
        }

        /* ── Floating Top Actions (no topbar background or strip) ── */
        .floating-top-actions {
          position: sticky;
          top: 0;
          z-index: 1000;
          display: flex;
          align-items: center;
          justify-content: flex-end;
          padding: 14px var(--page-px) 0;
          background: transparent;
          pointer-events: none;
        }
        .floating-bell-wrap {
          pointer-events: auto;
        }

        .topbar-hamburger {
          display: none;
          pointer-events: auto;
          background: rgba(255, 255, 255, 0.92) !important;
          border: 1px solid rgba(37, 99, 235, 0.18) !important;
          box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
          color: #0f172a !important;
        }
        .topbar-hamburger:hover {
          background: #ffffff !important;
          color: var(--primary) !important;
        }
        .hamburger-icon-responsive { width: 22px; height: 22px; color: #0f172a; }
        @media (max-width: 1024px) {
          .floating-top-actions { justify-content: space-between; }
          .topbar-hamburger { display: flex; }
        }
        @media (max-width: 640px) {
          .floating-top-actions { padding: 12px 16px 0; }
          .topbar-hamburger { width: 44px!important; height: 44px!important; }
          .hamburger-icon-responsive { width: 26px!important; height: 26px!important; }
        }

        /* ── Content area ── */
        .layout-content {
          flex: 1;
          overflow-y: auto;
          padding-bottom: 0;
        }
        /* Pad bottom on mobile for bottom nav */
        @media (max-width: 1024px) {
          .layout-content { padding-bottom: var(--bottom-nav-height); }
        }
        .layout-content-inner {
          max-width: 1600px;
          margin: 0 auto;
          padding: 8px var(--page-px) var(--page-py);
          animation: revealUp var(--t-slow) var(--ease) forwards;
        }

        /* ── Bottom Navigation (mobile only) ── */
        .bottom-nav {
          display: none;
          position: fixed;
          bottom: 0; left: 0; right: 0;
          height: var(--bottom-nav-height);
          background: rgba(255,255,255,0.92);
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
