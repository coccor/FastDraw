// The renderer names its patterns the same in every drawing (fd-dots, fd-hatch-0), and url(#…) finds the first one
// on the page. With many drawings on one page each gets names of its own, so it keeps its own dots, and still has
// them when the first drawing is hidden.
export const ownIds = (body: string, key: string): string => body.replace(/(<(?:pattern|filter) id="|url\(#)fd-/g, `$1${key}-`);
