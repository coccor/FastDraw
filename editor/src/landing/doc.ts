// A diagram in the home page's small editor: `body` is its text without the look line, `orig` the text it started as.
export type Doc = { name: string; kind: string | null; look: string; body: string; orig: string };
export const docText = (d: Doc) => (d.look ? `look ${d.look}\n` : '') + d.body;
export const isChanged = (d: Doc) => d.body !== d.orig || !!d.look;
