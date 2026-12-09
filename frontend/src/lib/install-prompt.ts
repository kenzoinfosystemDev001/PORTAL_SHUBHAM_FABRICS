/**
 * "Download App" (install as an app) support.
 *
 * Chrome, Edge, Samsung Internet and other Chromium browsers announce that the site can be installed with a
 * `beforeinstallprompt` event, and only while it is NOT installed on that device: once installed the event stops,
 * and after the app is uninstalled it comes back. The Download App button follows that event, so it shows only on
 * devices where the app is not installed.
 *
 * The event can fire before React has loaded, so INSTALL_CAPTURE_SCRIPT (in the root layout's <head>) catches it
 * early, keeps it on `window`, and tells the button through window events.
 */

/** Window event: the browser says the app can be installed (the saved prompt is on window.__mesInstallPrompt). */
export const INSTALL_AVAILABLE_EVENT = 'mes-install-available';
/** Window event: the app was just installed on this device. */
export const APP_INSTALLED_EVENT = 'mes-app-installed';

/** The browser's install prompt event (not in TypeScript's DOM types). */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

declare global {
  interface Window {
    __mesInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

/** Runs in <head> before the page's JavaScript. preventDefault keeps the browser's one-time banner away. */
export const INSTALL_CAPTURE_SCRIPT = `(function(){
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    window.__mesInstallPrompt = e;
    window.dispatchEvent(new Event('${INSTALL_AVAILABLE_EVENT}'));
  });
  window.addEventListener('appinstalled', function () {
    window.__mesInstallPrompt = null;
    window.dispatchEvent(new Event('${APP_INSTALLED_EVENT}'));
  });
})();`;

/** True when the page is running inside the installed app (not a normal browser tab). */
export function isRunningAsInstalledApp(): boolean {
  if (typeof window === 'undefined') return false;
  const modes = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];
  if (modes.some((mode) => window.matchMedia?.(`(display-mode: ${mode})`).matches)) return true;
  // iPhone / iPad home-screen apps.
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** iPhone and iPad: Safari has no install event; the app is added from the Share menu instead. */
export function isAppleMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
