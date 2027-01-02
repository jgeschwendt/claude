// Draws a flow of flows.json: columns left to right under their stage titles, a circle an agent, a dashed circle one that
// tries to break what another made, a diamond a decision, a bar where all wait, a filled box what comes out.
const NS = 'http://www.w3.org/2000/svg';
const GAP = 30;
const HEAD = 46;
const R = 15;
// what each kind takes of its column, and how far from its middle an arrow leaves or lands
const KINDS = {
  agent: { reach: R, tall: 74, wide: 82 },
  ask: { reach: 30, tall: 84, wide: 84 },
  bar: { reach: 4, tall: 0, wide: 8 },
  end: { reach: 60, tall: 60, wide: 120 },
  flow: { reach: 76, tall: 72, wide: 152 },
  // room kept free, for an arrow that passes its column by
  gap: { reach: 0, tall: 72, wide: 0 },
  skeptic: { reach: R, tall: 74, wide: 76 },
};
const isBox = (n) => n.kind === 'end' || n.kind === 'flow';
const reach = (n) => KINDS[n.kind].reach;

const el = (name, attrs, ...kids) => {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  node.append(...kids);
  return node;
};
const text = (x, y, cls, words) => el('text', { class: cls, x, y }, words);

const shape = (n) => {
  const cls = `flow-${n.kind}`;
  if (n.kind === 'ask') return el('path', { class: cls, d: `M${n.x - 30},${n.y}l30,-30l30,30l-30,30z` });
  if (n.kind === 'bar')
    return el('rect', { class: cls, height: n.h, rx: 2, width: 8, x: n.x - 4, y: n.y - n.h / 2 });
  if (!isBox(n)) return el('circle', { class: cls, cx: n.x, cy: n.y, r: R });
  const { wide } = KINDS[n.kind];
  return el('rect', { class: cls, height: 48, rx: 6, width: wide, x: n.x - wide / 2, y: n.y - 24 });
};
const words = (n) => {
  if (n.kind === 'bar') return [];
  const on = n.kind === 'end' ? ' is-on-end' : '';
  let y = n.y + reach(n) + 15;
  if (isBox(n)) y = n.y + (n.note ? -3 : 5);
  return [
    text(n.x, y, `flow-name${on}`, n.name),
    ...(n.note ? [text(n.x, y + (isBox(n) ? 17 : 14), `flow-note${on}`, n.note)] : []),
  ];
};
// where the way out of a node that can stop the flow begins: under its words
const out = (n) => n.y + reach(n) + (n.note ? 36 : 22);
const stop = (n) => [
  el('path', { class: 'flow-arrow no', d: `M${n.x},${out(n)}v20`, 'marker-end': 'url(#flow-head-no)' }),
  ...n.no.map((line, row) => text(n.x, out(n) + 36 + row * 14, 'flow-note', line)),
];

const arrow = (from, to) => {
  const tone = to.kind === 'skeptic' ? 'skeptic' : '';
  // beside a bar an arrow runs level
  const y = from.kind === 'bar' ? to.y : from.y;
  const end = to.kind === 'bar' ? y : to.y;
  const x = from.x + reach(from) + 3;
  const land = to.x - reach(to) - 3;
  const mid = (x + land) / 2;
  return el('path', {
    class: `flow-arrow ${tone}`,
    d: y === end ? `M${x},${y}H${land}` : `M${x},${y}C${mid},${y} ${mid},${end} ${land},${end}`,
    'marker-end': `url(#flow-head${tone ? '-skeptic' : ''})`,
  });
};
const loop = (from, to, label) => {
  const y = Math.min(from.y, to.y) - 34;
  return [
    el('path', {
      class: 'flow-arrow loop',
      d: `M${from.x},${from.y - reach(from) - 3}C${from.x},${y - 26} ${to.x},${y - 26} ${to.x},${to.y - reach(to) - 4}`,
      'marker-end': 'url(#flow-head-loop)',
    }),
    text((from.x + to.x) / 2, y - 26, 'flow-note loop', label),
  ];
};
const head = (tone) =>
  el(
    'marker',
    {
      id: `flow-head${tone && `-${tone}`}`,
      markerHeight: 8,
      markerUnits: 'userSpaceOnUse',
      markerWidth: 8,
      orient: 'auto',
      refX: 7,
      refY: 4,
      viewBox: '0 0 8 8',
    },
    el('path', { class: `flow-head ${tone}`, d: 'M0,0L8,4L0,8Z' }),
  );

/** Places every node: `{columns, stages, height, width}`, a lone node on the one line that runs through the flow. */
const place = ({ columns, loops = [] }) => {
  const tall = (nodes) => nodes.reduce((sum, n) => sum + KINDS[n.kind].tall, 0);
  const tallest = Math.max(150, ...columns.map(([, ...nodes]) => tall(nodes)));
  const top = HEAD + (loops.length ? 46 : 8);
  const middle = top + tallest / 2;
  const stages = [];
  let x = 8;
  const placed = columns.map(([stage, ...nodes]) => {
    const wide = Math.max(...nodes.map((n) => KINDS[n.kind].wide));
    if (stage) stages.push({ stage, x });
    stages.at(-1).end = x + wide;
    let y = middle - tall(nodes) / 2;
    const column = nodes.map((n) => {
      const at = { ...n, h: tallest - 16, x: x + wide / 2, y: y + KINDS[n.kind].tall / 2 - 12 };
      y += KINDS[n.kind].tall;
      return nodes.length === 1 ? { ...at, y: middle - 12 } : at;
    });
    x += wide + GAP;
    return column;
  });
  const stops = placed
    .flat()
    .filter((n) => n.no)
    .map((n) => out(n) + 36 + n.no.length * 14);
  return { columns: placed, height: Math.max(top + tallest, ...stops), stages, width: x - GAP + 8 };
};

/** Draws `flow` into `frame`: `columns`, each `[stage, ...nodes]`, the stage '' where it goes on; `loops`, each `[from, to, label]`, and `edges`, each `[from, to]`, by node name; without `edges` each column leads to the next. */
export const draw = (frame, flow) => {
  const { columns, height, stages, width } = place(flow);
  const all = columns.flat().filter((n) => n.kind !== 'gap');
  const named = (name) => all.find((n) => n.name === name);
  // row to row where as many stand on both sides, else each to each
  const next = (column, i) => {
    const after = columns[i + 1] ?? [];
    return column.flatMap((from, row) =>
      (column.length === after.length ? [after[row]] : after).map((to) => [from, to]),
    );
  };
  const edges = flow.edges?.map((edge) => edge.map(named)) ?? columns.flatMap(next);
  const svg = el('svg', { 'aria-label': flow.label, role: 'img', viewBox: `0 0 ${width} ${height}` });
  // one scale for every flow: none grows past its own size, and a narrow screen scrolls
  Object.assign(svg.style, { maxWidth: `${width}px`, minWidth: `${Math.round(width * 0.82)}px` });
  svg.append(
    el('defs', {}, ...['', 'loop', 'no', 'skeptic'].map(head)),
    ...stages.flatMap((s) => [
      text(s.x, 18, 'flow-stage', s.stage),
      el('path', { class: 'flow-rule', d: `M${s.x},28H${s.end}` }),
    ]),
    ...edges.map(([from, to]) => arrow(from, to)),
    ...all.flatMap((n) => [shape(n), ...words(n), ...(n.no ? stop(n) : [])]),
    ...all.filter((n) => n.yes).map((n) => text(n.x + reach(n) + 14, n.y - 7, 'flow-note', n.yes)),
    ...(flow.loops ?? []).flatMap(([from, to, label]) => loop(named(from), named(to), label)),
  );
  frame.replaceChildren(svg);
};
