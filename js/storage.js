/** Autosave and export. Storage can be blocked or full, and the app must work regardless. */
const KEY = 'gatecraft:board';

export function saveBoard(circuit) {
  try {
    localStorage.setItem(KEY, JSON.stringify(circuit));
    return true;
  } catch {
    return false;
  }
}

export function loadBoard() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function downloadJSON(circuit, filename) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(circuit, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
