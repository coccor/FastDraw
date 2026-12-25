// The texts of diagrams the editor was handed by a link and has stored, for this tab. The home page reads them when the
// browser's Back returns to it, so it does not hand over again what the editor already keeps.
const KEY = 'fastdraw-received';
export function received(): string[] {
  try { const l = JSON.parse(sessionStorage.getItem(KEY) ?? '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
}
export function addReceived(text: string) {
  try { sessionStorage.setItem(KEY, JSON.stringify([...received(), text].slice(-20))); } catch { /* blocked: it is handed over again */ }
}
