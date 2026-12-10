import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

// Tracks active stacked drawers so body scroll stays locked and Escape closes only the topmost drawer.
const drawerStack = [];

function syncBodyScrollLock() {
  if (typeof document === 'undefined') return;
  document.body.style.overflow = drawerStack.length > 0 ? 'hidden' : '';
}

/**
 * Unified right-edge slide-over drawer rendered into document.body via React Portal.
 * Provides GPU-accelerated open & close slide transitions, nested stacking,
 * Escape/backdrop dismissal, iOS/Android safe-area support, and a consistent top-right Close (X) button.
 */
const RightDrawer = ({
  isOpen = true,
  onClose,
  title,
  subtitle,
  icon,
  headerActions,
  headerStyle,
  closeBtnClassName = 'crm-drawer-close-btn',
  hideDefaultHeader = false,
  footer,
  wide = false,
  zIndex = 1000000,
  closeOnBackdrop = true,
  disableClose = false,
  panelClassName = '',
  panelStyle,
  bodyClassName = 'crm-drawer-body',
  bodyStyle,
  children,
}) => {
  const [shouldRender, setShouldRender] = useState(Boolean(isOpen));
  const [entered, setEntered] = useState(false);
  const closeTimerRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Handle open -> enter transition and prop-driven close -> exit transition
  useEffect(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    if (isOpen) {
      setShouldRender(true);
      let raf1 = 0;
      let raf2 = 0;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setEntered(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    } else if (shouldRender) {
      setEntered(false);
      closeTimerRef.current = setTimeout(() => {
        setShouldRender(false);
      }, 260);
      return () => {
        if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      };
    }
    return undefined;
  }, [isOpen, shouldRender]);

  // Smooth exit animation before invoking caller's onClose
  const handleRequestClose = useCallback(() => {
    if (disableClose) return;
    setEntered(false);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      onCloseRef.current?.();
    }, 240);
  }, [disableClose]);

  useEffect(() => {
    if (!shouldRender) return undefined;

    const entry = { close: handleRequestClose };
    drawerStack.push(entry);
    syncBodyScrollLock();

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && drawerStack[drawerStack.length - 1] === entry) {
        handleRequestClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      const idx = drawerStack.indexOf(entry);
      if (idx !== -1) drawerStack.splice(idx, 1);
      syncBodyScrollLock();
    };
  }, [shouldRender, handleRequestClose]);

  useEffect(() => () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
  }, []);

  if (!shouldRender) return null;

  return createPortal(
    <div
      className={`crm-drawer-overlay ${entered ? 'is-open' : ''}`}
      style={{ zIndex }}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) handleRequestClose();
      }}
      onWheel={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
    >
      <div
        className={`crm-drawer-panel ${wide ? 'crm-drawer-panel--wide' : ''} ${entered ? 'is-open' : ''} ${panelClassName}`}
        style={panelStyle}
        onClick={(e) => e.stopPropagation()}
      >
        {!hideDefaultHeader && (
          <div className="crm-drawer-header" style={headerStyle}>
            <div className="crm-drawer-header-left">
              {icon ? <div className="crm-drawer-header-icon">{icon}</div> : null}
              <div style={{ minWidth: 0 }}>
                {title ? <h2 className="crm-drawer-title">{title}</h2> : null}
                {subtitle ? <p className="crm-drawer-subtitle">{subtitle}</p> : null}
              </div>
            </div>
            <div className="crm-drawer-header-right">
              {headerActions}
              <button
                type="button"
                className={closeBtnClassName}
                onClick={handleRequestClose}
                disabled={disableClose}
                aria-label="Close drawer"
                title="Close (Esc)"
              >
                <X size={18} />
              </button>
            </div>
          </div>
        )}

        {hideDefaultHeader ? (
          children
        ) : (
          <div className={bodyClassName} style={bodyStyle}>
            {children}
          </div>
        )}

        {footer ? <div className="crm-drawer-footer">{footer}</div> : null}
      </div>
    </div>,
    document.body
  );
};

export default RightDrawer;
