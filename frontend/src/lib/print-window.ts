/** Longest a document may take to load before the user is told (Amplify cuts requests off at about 30 s). */
export const DOCUMENT_LOAD_TIMEOUT_MS = 25_000;

/** Escapes text for HTML, for messages written into a document window. */
function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
}

/**
 * Opens a window straight away with a visible message, so the user never sees a blank tab while the
 * document loads. Returns null when the browser blocked the popup.
 */
export function openDocumentWindow(title: string): Window | null {
  const win = window.open('', '_blank');
  if (win) showDocumentWindowMessage(win, title, 'Loading…');
  return win;
}

/** Replaces the window's content with a plain message (used for loading and for errors). */
export function showDocumentWindowMessage(win: Window, title: string, message: string): void {
  try {
    win.document.open();
    win.document.write(
      `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>` +
        `<body style="font-family:system-ui,sans-serif;padding:32px;color:#262626"><p>${escapeHtml(message)}</p></body></html>`,
    );
    win.document.close();
  } catch {
    // The window was closed by the user.
  }
}

/**
 * Prints a window whose document was just written, once it can actually be printed: after its images
 * have loaded (or failed) and the page has been laid out. Printing straight after document.write()
 * gives a blank page in Chrome, because nothing has been rendered yet. Gives up waiting after 8 s.
 */
export function printWhenReady(printWindow: Window): void {
  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    try {
      printWindow.focus();
      printWindow.print();
    } catch {
      // The window was closed before it could print.
    }
  };
  // One more frame after loading, so the layout is painted before the print dialog snapshots it.
  const printAfterLayout = () => setTimeout(triggerPrint, 300);

  const images = Array.from(printWindow.document.images || []);
  const pending = images.filter((img) => !img.complete);
  if (pending.length === 0) {
    printAfterLayout();
    return;
  }
  let remaining = pending.length;
  const onDone = () => {
    remaining -= 1;
    if (remaining <= 0) printAfterLayout();
  };
  pending.forEach((img) => {
    img.addEventListener('load', onDone, { once: true });
    img.addEventListener('error', onDone, { once: true });
  });
  setTimeout(triggerPrint, 8000);
}
