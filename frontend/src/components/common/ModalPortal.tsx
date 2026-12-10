'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Draws a full-screen dialog directly under document.body. Pages (and the app shell) create stacking contexts, so a
 * dialog rendered in place can end up underneath the fixed sidebar and get cut off at its left edge. A portal avoids
 * that: the dialog always sits above the whole app, and its overlay covers the sidebar too.
 */
export function ModalPortal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  if (!mounted || typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}
