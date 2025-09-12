/* eslint-disable @typescript-eslint/no-explicit-any */

import React from 'react';
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ThemeProvider } from './lib/theme.tsx'

// ─────────────────────────────────────────────────────────────────────────────
// Debug popups for uncaught exceptions (opt-in)
// Enable with:
//   - add ?debugPopup=1 to the URL, OR
//   - localStorage.setItem('debugPopups','1') and reload
// Disable with:
//   - localStorage.removeItem('debugPopups')
// Notes:
//   - We throttle duplicates to avoid alert storms.
//   - We also mount an ErrorBoundary to catch React render errors.
// ─────────────────────────────────────────────────────────────────────────────
// const DEBUG_POPUPS =
//   /(^|[?#&])debugPopup(=1|&|$)/.test(location.href) ||
//   localStorage.getItem('debugPopups') === '1';
const DEBUG_POPUPS = true;

function installGlobalDebugPopups() {
  if (!DEBUG_POPUPS) return;
  let lastMsg = '';
  let lastTs = 0;
  const show = (title: string, body: string) => {
    const now = Date.now();
    const msg = `${title}${body}`;
    if (msg === lastMsg && now - lastTs < 1500) return; // throttle dupes
    lastMsg = msg; lastTs = now;
    try { alert(msg); } catch { }
  };

  // Sync errors and resource loading errors
  window.addEventListener('error', (e) => {
    // Some errors (e.g., script load) may not have message/lineno
    const where =
      (e.filename ? `${e.filename}:${e.lineno ?? '?'}:${e.colno ?? '?'}` : '')
      || (e.error?.stack || '').split('').slice(0, 3).join('');
    const msg = e.message || String(e.error || 'Unknown error');
    show('Uncaught Error', `${msg}${where}`);
  });

  // Async: unhandled promise rejections
  window.addEventListener('unhandledrejection', (e) => {
    const r: any = e.reason;
    const reason =
      (r && (r.stack || r.message)) ||
      (typeof r === 'string' ? r : JSON.stringify(r));
    show('Unhandled Promise Rejection', String(reason || 'Unknown reason'));
  });
}
installGlobalDebugPopups();

// React render/lifecycle errors
class PopupErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { err?: Error }
> {
  constructor(props: any) { super(props); this.state = { err: undefined }; }
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(error: Error, info: any) {
    if (DEBUG_POPUPS) {
      const stack = (error.stack || '').split('').slice(0, 6).join('');
      try { alert(`React render error (screenshot for me please!): ${error.message}${stack}`); } catch { }
    }
    console.error('Render error:', error, info);
  }
  render() { return this.state.err ? null : this.props.children; }
}

createRoot(document.getElementById('root')!).render(
  <PopupErrorBoundary>
    <ThemeProvider defaultTheme="light" storageKey="crossword-theme">
      <App />
    </ThemeProvider>
  </PopupErrorBoundary>,
)
