import React, { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Portals the active page's title, optional badge, and header actions into Layout's
 * non-scrolling top row so the heading and action buttons stay pinned aligned
 * horizontally in front of the notification bell without scrolling out of view.
 */
const PageHeader = ({ title, badge, actions }) => {
  const [slots, setSlots] = useState({ left: null, right: null });

  useLayoutEffect(() => {
    setSlots({
      left: document.getElementById('pinned-page-title-slot'),
      right: document.getElementById('pinned-page-actions-slot'),
    });
  }, []);

  const titleEl = (
    <div className="pinned-title-block">
      <div className="pinned-title-row">
        <h1 className="pinned-page-title">{title}</h1>
        {badge}
      </div>
    </div>
  );

  if (slots.left && slots.right) {
    return (
      <>
        {createPortal(titleEl, slots.left)}
        {actions ? createPortal(<>{actions}</>, slots.right) : null}
      </>
    );
  }

  return (
    <div className="page-header">
      {titleEl}
      {actions ? <div className="pinned-actions-row">{actions}</div> : null}
    </div>
  );
};

export default PageHeader;
