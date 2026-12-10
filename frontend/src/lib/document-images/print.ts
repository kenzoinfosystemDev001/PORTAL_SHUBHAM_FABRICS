/**
 * Prints one image in its own window. The image is the same authorised view URL the page uses, so the server's access
 * check still runs. Must be called directly from a user click: browsers block pop-ups opened any other way.
 */

export type PrintStart = 'started' | 'blocked' | 'failed';

export function printImage(url: string, title: string, openWindow: typeof window.open = window.open.bind(window)): PrintStart {
  const win = openWindow('', '_blank');
  if (!win) return 'blocked';
  try {
    win.opener = null;
    const doc = win.document;
    doc.title = title;
    const style = doc.createElement('style');
    style.textContent =
      '@page { margin: 10mm; } html, body { margin: 0; height: 100%; background: #fff; }' +
      ' img { display: block; max-width: 100%; max-height: 100vh; margin: 0 auto; object-fit: contain; }';
    doc.head.appendChild(style);

    const img = doc.createElement('img');
    img.alt = title;
    img.onload = () => {
      win.focus();
      win.print();
    };
    img.onerror = () => {
      doc.body.textContent = 'This image could not be loaded. Close this window and try again.';
    };
    img.src = url;
    doc.body.appendChild(img);
    return 'started';
  } catch {
    try {
      win.close();
    } catch {
      // The window is already unusable; nothing else to clean up.
    }
    return 'failed';
  }
}
