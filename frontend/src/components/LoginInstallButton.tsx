'use client';

import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import {
  APP_INSTALLED_EVENT,
  INSTALL_AVAILABLE_EVENT,
  isAppleMobile,
  isRunningAsInstalledApp,
} from '@/lib/install-prompt';

type Mode = 'hidden' | 'prompt' | 'ios';

/**
 * "Download App" button for the login page (the department navigation bars use the separate InstallAppButton placeholder). Shown only where the app can be installed and is not installed yet:
 * - Chrome / Edge / Samsung Internet: while the browser offers installation (it stops once installed, and offers
 *   it again after the app is uninstalled), so installed devices never see the button.
 * - iPhone / iPad Safari: always offered in the browser (Safari cannot tell whether it was added); tapping shows how
 *   to add it from the Share menu.
 * - Inside the installed app, and in browsers that cannot install apps: hidden.
 */
export function LoginInstallButton() {
  const [mode, setMode] = useState<Mode>('hidden');
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (isRunningAsInstalledApp()) return;
    if (isAppleMobile()) {
      setMode('ios');
      return;
    }
    if (window.__mesInstallPrompt) setMode('prompt');
    const onAvailable = () => setMode('prompt');
    const onInstalled = () => setMode('hidden');
    window.addEventListener(INSTALL_AVAILABLE_EVENT, onAvailable);
    window.addEventListener(APP_INSTALLED_EVENT, onInstalled);
    return () => {
      window.removeEventListener(INSTALL_AVAILABLE_EVENT, onAvailable);
      window.removeEventListener(APP_INSTALLED_EVENT, onInstalled);
    };
  }, []);

  const install = async () => {
    if (mode === 'ios') {
      setShowIosHelp((open) => !open);
      return;
    }
    const promptEvent = window.__mesInstallPrompt;
    if (!promptEvent) {
      setMode('hidden');
      return;
    }
    setInstalling(true);
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch {
      // The prompt can only be shown once; the browser offers it again on the next visit.
    } finally {
      // A prompt event works once. If the user said no, the browser offers it again on the next page load.
      window.__mesInstallPrompt = null;
      setMode('hidden');
      setInstalling(false);
    }
  };

  if (mode === 'hidden') return null;

  return (
    <div className="relative mt-3 flex flex-col items-center">
      <button
        type="button"
        onClick={install}
        disabled={installing}
        aria-expanded={mode === 'ios' ? showIosHelp : undefined}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-white/80 bg-white/80 backdrop-blur-md text-xs font-bold uppercase tracking-[0.12em] text-brand-700 shadow-sm shadow-neutral-900/10 hover:bg-white hover:border-brand-300 transition cursor-pointer disabled:opacity-60"
      >
        <Download className="w-4 h-4" />
        <span>{installing ? 'Opening…' : 'Download App'}</span>
      </button>

      {mode === 'ios' && showIosHelp && (
        <div
          role="dialog"
          aria-label="Install on iPhone or iPad"
          className="mt-2 w-full max-w-[320px] rounded-xl border border-white/80 bg-white/95 backdrop-blur-md p-3 text-[12px] text-neutral-800 shadow-md"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold text-neutral-900">Install on iPhone / iPad</p>
            <button
              type="button"
              onClick={() => setShowIosHelp(false)}
              className="p-0.5 rounded text-neutral-500 hover:text-neutral-900"
              aria-label="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <ol className="mt-1.5 space-y-1 list-decimal pl-4">
            <li>
              Open this page in <b>Safari</b> and tap <Share className="inline w-3.5 h-3.5 -mt-0.5" /> <b>Share</b>.
            </li>
            <li>
              Choose <b>Add to Home Screen</b>, then <b>Add</b>.
            </li>
          </ol>
        </div>
      )}
    </div>
  );
}
