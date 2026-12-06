// Starting points for a new diagram, all drawn in the built-in look: the checked examples in
// examples/trial plus the three classics in examples/test. A picker shows the drawing and the name.

const trial = import.meta.glob('../../examples/trial/*.fdraw', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const classic = import.meta.glob(['../../examples/test/architecture.fdraw', '../../examples/test/flowchart.fdraw', '../../examples/test/sequence.fdraw'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export type Template = { kind: string; title: string; text: string };

const kindOf = (path: string) => path.replace(/^.*\//, '').replace(/\.\w+$/, '');
const FIRST = ['architecture', 'flowchart', 'sequence'];

// a new file in examples/trial without an entry here is named after its file
const TITLES: Record<string, string> = {
  architecture: 'Architecture diagram',
  'architecture-delta': 'Architecture delta diagram',
  'axonometric-plan': 'Axonometric plan',
  bar: 'Bar chart',
  'data-flow': 'Data flow diagram',
  'db-schema': 'Database schema diagram',
  dependency: 'Dependency graph',
  deployment: 'Deployment diagram',
  er: 'ER diagram',
  exploded: 'Exploded view',
  fishbone: 'Fishbone diagram',
  flowchart: 'Flowchart',
  gantt: 'Gantt chart',
  heatmap: 'Heatmap',
  'high-level': 'High-level diagram',
  integration: 'Integration diagram',
  'it-state': 'IT current-state diagram',
  journey: 'User journey',
  kanban: 'Kanban board',
  layers: 'Layer stack',
  line: 'Line chart',
  loop: 'Loop diagram',
  medallion: 'Medallion diagram',
  nested: 'Nested diagram',
  'org-chart': 'Org chart',
  polar: 'Polar chart',
  process: 'Process diagram',
  pyramid: 'Pyramids and funnels',
  quadrant: 'Quadrant diagram',
  radar: 'Radar chart',
  sankey: 'Sankey diagram',
  scatter: 'Scatter plot',
  'security-matrix': 'Security matrix',
  sequence: 'Sequence diagram',
  state: 'State machine',
  'story-map': 'Story map',
  swimlane: 'Swimlane diagram',
  timeline: 'Timeline',
  tree: 'Tree diagram',
  treemap: 'Treemap',
  'uml-class': 'UML class diagram',
  venn: 'Venn diagram',
  wardley: 'Wardley map',
  waterfall: 'Waterfall chart',
};

export const TEMPLATES: Template[] = Object.entries({ ...classic, ...trial })
  .map(([path, text]) => ({ kind: kindOf(path), text: text.replace(/^look .*\n/m, '') }))
  .map((t) => ({ ...t, title: TITLES[t.kind] ?? t.kind }))
  .sort((a, b) => {
    const ia = FIRST.indexOf(a.kind), ib = FIRST.indexOf(b.kind);
    if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    return a.title.localeCompare(b.title);
  });
