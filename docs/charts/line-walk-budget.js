// The thinking-budget bench as small multiples: one row per walker variant, grouped by sample, and three panels on a
// shared row axis — distinct issues accepted, precision (accepted ÷ proposals), average seconds per walk — each its own
// scale from zero. From docs/data/line-walk-budget.json.
import { d3, hover, load, mount, redraw, widthOf } from "./lib.js";

const root = document.getElementById("budget-chart");
const data = await load("line-walk-budget.json");

const ROW = 26;
const GROUP = 30;
const HEAD = 40;
const LABEL = 232;
const GAP = 24;
const MIN_PANEL = 150;
const BAR = 14;

const COLOR = { oMLX: "var(--kind-2)", opus: "var(--kind-1)" };
const precisionOf = (v) => v.accepted / v.proposals;
const pct = (n) => `${Math.round(n * 100)} %`;
const panels = [
  { label: "distinct issues", max: d3.max(data.samples.flatMap((s) => s.variants), (v) => v.issues), text: (v) => String(v.issues), value: (v) => v.issues },
  { label: "precision", max: 1, text: (v) => pct(precisionOf(v)), value: precisionOf },
  { label: "avg s per walk", max: d3.max(data.samples.flatMap((s) => s.variants), (v) => v.seconds ?? 0), text: (v) => (v.seconds === null ? "not timed" : `${v.seconds} s`), value: (v) => v.seconds },
];
const rows = data.samples.flatMap((s) => [{ sample: s }, ...s.variants.map((v) => ({ sample: s, v }))]);
const labelOf = (v) => `${v.variant}${v.chosen ? "  ◆ chosen" : ""}`;

const { frame, hide, show } = mount(root, {
  head: ["sample", "walker", "variant", "distinct issues", "accepted / proposals", "precision", "avg s", "invalid"],
  legend: [
    { color: COLOR.opus, label: "opus" },
    { color: COLOR.oMLX, label: "oMLX, by thinking budget" },
  ],
  rows: data.samples.flatMap((s) => s.variants.map((v) => [s.name, v.walker, v.variant, v.issues, `${v.accepted} / ${v.proposals}`, pct(precisionOf(v)), v.seconds ?? "—", v.invalid ?? 0])),
});

const draw = () => {
  frame.selectAll("*").remove();
  hide();
  const width = widthOf(frame, LABEL + 3 * MIN_PANEL + 2 * GAP);
  const panel = (width - LABEL - 2 * GAP) / 3;
  let at = HEAD;
  const placed = rows.map((r) => {
    const top = at;
    at += r.v === undefined ? GROUP : ROW;
    return { ...r, top };
  });
  const height = at + 4;
  const svg = frame.append("svg").attr("width", width).attr("height", height).attr("role", "img").attr("aria-label", "thinking budget bench: distinct issues, precision and seconds per walk for opus and each oMLX budget, two samples");

  const heads = svg.append("g").attr("class", "chart-heads");
  panels.forEach((p, i) => {
    const x0 = LABEL + i * (panel + GAP);
    heads.append("text").attr("x", x0).attr("y", 14).text(p.label);
    heads.append("line").attr("class", "chart-rule").attr("x1", x0).attr("x2", x0).attr("y1", HEAD - 8).attr("y2", height);
  });

  svg.append("g").selectAll("text").data(placed.filter((r) => r.v === undefined)).join("text").attr("class", "lw-group").attr("x", 0).attr("y", (r) => r.top + GROUP - 10).text((r) => `${r.sample.name} sample · ${r.sample.note}`);

  const variantRows = svg.append("g").selectAll("g").data(placed.filter((r) => r.v !== undefined)).join("g").attr("class", "chart-row chart-mark").attr("tabindex", 0).attr("transform", (r) => `translate(0,${r.top})`);
  variantRows.append("rect").attr("class", "chart-band").attr("width", width).attr("height", ROW - 2).attr("rx", 4);
  variantRows.append("text").attr("class", "chart-name").classed("lw-chosen", (r) => r.v.chosen === true).attr("x", 8).attr("y", ROW / 2 + 3).text((r) => labelOf(r.v));
  panels.forEach((p, i) => {
    const x0 = LABEL + i * (panel + GAP);
    const scale = d3.scaleLinear().domain([0, p.max]).range([0, panel - 56]);
    const valued = variantRows.filter((r) => p.value(r.v) !== null);
    valued.append("path").attr("d", (r) => {
      const w = Math.max(scale(p.value(r.v)), 2);
      const y0 = (ROW - 2 - BAR) / 2;
      const rr = Math.min(4, w);
      return `M${x0},${y0}h${w - rr}a${rr},${rr} 0 0 1 ${rr},${rr}v${BAR - 2 * rr}a${rr},${rr} 0 0 1 -${rr},${rr}h-${w - rr}z`;
    }).style("fill", (r) => COLOR[r.v.walker]);
    variantRows.append("text").attr("class", "chart-dim").attr("x", (r) => x0 + (p.value(r.v) === null ? 0 : scale(p.value(r.v))) + 6).attr("y", ROW / 2 + 3).text((r) => p.text(r.v));
  });

  hover(
    variantRows,
    (event, r) => {
      svg.classed("is-focus", true);
      variantRows.classed("is-lit", (d) => d === r);
      const pairs = [
        ["walker", r.v.walker],
        ["distinct issues", String(r.v.issues)],
        ["accepted / proposals", `${r.v.accepted} / ${r.v.proposals} · ${pct(precisionOf(r.v))}`],
        ["avg s per walk", r.v.seconds === null ? "not timed in the bench" : `${r.v.seconds} s`],
      ];
      if (r.v.invalid) pairs.push(["invalid answers", String(r.v.invalid)]);
      show(event.currentTarget.querySelector("text"), `${r.sample.name} sample · ${r.v.variant}`, pairs);
    },
    () => {
      svg.classed("is-focus", false);
      variantRows.classed("is-lit", false);
      hide();
    },
  );
};

redraw(root, draw);
