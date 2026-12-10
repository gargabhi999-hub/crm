import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';

// Tracks stacked drawers so body scroll stays locked and Escape closes only the topmost drawer.
const drawerStack = [];

function syncBodyScrollLock() {
  if (typeof document === 'undefined') return;
  document.body.style.overflow = drawerStack.length > 0 ? 'hidden' : '';
}

/**
 * Reusable right-edge slide-over drawer rendered via React portal.
 * Supports nested/stacked drawers, Escape-key closing of only the topmost drawer,
 * iOS/Android safe areas, and 30%-40% desktop width alignment.
 */
const RightDrawer = ({
  isOpen = true,
  onClose,
  wide = false,
  zIndex = 1000000,
  closeOnBackdrop = true,
  panelClassName = '',
  panelStyle,
  children,
}) => {
  useEffect(() => {
    if (!isOpen) return undefined;

    const entry = { onClose };
    drawerStack.push(entry);
    syncBodyScrollLock();

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && drawerStack[drawerStack.length - 1] === entry) {
        onClose?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      const idx = drawerStack.indexOf(entry);
      if (idx !== -1) drawerStack.splice(idx, 1);
      syncBodyScrollLock();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="crm-drawer-overlay"
      style={{ zIndex }}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose?.();
      }}
      onWheel={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
    >
      <div
        className={`crm-drawer-panel ${wide ? 'crm-drawer-panel--wide' : ''} ${panelClassName}`}
        style={panelStyle}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};

export default RightDrawer;
