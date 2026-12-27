// The properties FastDraw reads on a diagram's elements, for check's "did you mean" hint on a key it does not know.
// `npm run rust:parity -- --coverage` fails when the code reads a key this list does not hold, so it keeps up.
const PROPS = new Set([
  'align', 'anchor', 'axis.color', 'axis.font', 'axis.italic', 'axis.size', 'axis.spacing', 'axis.weight', 'baseline',
  'bar.radius', 'bar.tint', 'bar.width', 'bend', 'blend', 'bottom', 'cap', 'caps', 'casing', 'casing.width', 'cell.color',
  'cell.font', 'cell.gap', 'cell.italic', 'cell.pad', 'cell.size', 'cell.spacing', 'cell.weight', 'chip', 'chip.border', 'chip.gap', 'chip.h', 'chip.min', 'chip.pad', 'chip.radius', 'chip.sw', 'color',
  'corners', 'corners.color', 'corners.size', 'dash', 'depth', 'depth.fill', 'depth.stroke', 'detail.color', 'dots',
  'double', 'double.sw', 'dy', 'echo', 'echo.dx', 'echo.dy', 'fill', 'font', 'from', 'ghost', 'ghost.color',
  'ghost.font', 'ghost.italic', 'ghost.size', 'ghost.spacing', 'ghost.weight', 'grid', 'group', 'grid.color', 'h', 'halftone',
  'halftone.gap', 'halftone.r', 'hatch', 'hatch.gap', 'hatch.sw', 'head', 'head.color', 'head.fill', 'head.h',
  'head.len', 'head.r', 'head.size', 'head.width', 'hop', 'icon', 'icon.bg', 'icon.bg.shadow', 'icon.bg.shadow.dx',
  'icon.bg.shadow.dy', 'icon.bg.shadow.size', 'icon.bg.shape', 'icon.bg.size', 'icon.block', 'icon.block.w',
  'icon.color', 'icon.dx', 'icon.dy', 'icon.fill', 'icon.pos', 'icon.size', 'icon.style', 'icon.width', 'inner',
  'inner.gap', 'inner.sw', 'italic', 'n', 'item.color', 'item.font', 'item.italic', 'item.size', 'item.spacing',
  'item.weight', 'key', 'kicker', 'kicker.caps', 'kicker.color', 'kicker.font', 'kicker.italic', 'kicker.size',
  'kicker.spacing', 'kicker.weight', 'label.border', 'label.caps', 'label.color', 'label.end', 'label.ends.side',
  'label.fill', 'label.font', 'label.italic', 'label.pad', 'label.radius', 'label.size', 'label.spacing',
  'label.start', 'label.sw', 'label.weight', 'labels', 'layer', 'list', 'list.color', 'loop', 'lpos', 'lside', 'mask', 'offset', 'opacity',
  'open', 'opens', 'overlap', 'path', 'points', 'prefix', 'r', 'radius', 'rotate', 'route', 'row.h', 'rule', 'rules',
  'series', 'shade', 'shade.gap', 'shade.size', 'shade.sw', 'shadow', 'shadow.dx', 'shadow.dy', 'shadow.size',
  'shape', 'side', 'side.w', 'size', 'sketch', 'smooth', 'spacing', 'stack', 'step', 'stop.color', 'stroke', 'style',
  'sub', 'sub.color', 'sub.font', 'sub.italic', 'sub.size', 'sub.spacing', 'sub.weight', 'sw', 'tag', 'tag.bl',
  'tag.border', 'tag.br', 'tag.color', 'tag.fill', 'tag.font', 'tag.italic', 'tag.size', 'tag.spacing', 'tag.tr',
  'tag.weight', 'tail', 'tick.color', 'tick.font', 'tick.italic', 'tick.size', 'tick.spacing', 'tick.weight',
  'title', 'title.align', 'title.caps', 'title.color', 'title.dy', 'title.fill', 'title.font', 'title.italic',
  'title.pos', 'title.size', 'title.spacing', 'title.weight', 'to', 'unit', 'value', 'value.color', 'value.font',
  'value.italic', 'value.size', 'value.spacing', 'value.weight', 'via', 'weight', 'width', 'x', 'xstep', 'xtitle',
  'xunit', 'y', 'yaxis', 'ytitle', 'zero',
]);
// keys with a number or a corner in them: fill.2= on a table row or chart series, tag.tr.fill= on one corner tag
const PATTERNS = [/^(fill|color)\.\d+$/, /^tag\.(tr|bl|br)\.(fill|border|color)$/];

export function knownProp(k: string): boolean {
  return PROPS.has(k) || PATTERNS.some((re) => re.test(k));
}

// edits (insert, delete, change, swap two neighbours) to turn a into b, up to max+1
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}

// The known key a misspelt one most likely meant: one or two edits away (one for a short key), or undefined. A key
// that is near nothing is left alone: it may be read where this list cannot see, such as by a look of one's own.
export function nearProp(k: string): string | undefined {
  if (knownProp(k) || k.length < 4) return undefined;
  const max = k.length < 7 ? 1 : 2;
  let best: string | undefined, bd = max + 1;
  for (const p of PROPS) {
    const dd = distance(k.toLowerCase(), p, max);
    if (dd < bd) { bd = dd; best = p; }
  }
  return bd <= max ? best : undefined;
}
