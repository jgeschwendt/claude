// The ladder: the containment rungs stacked micro (bottom) to macro (top), the unit kind that walks each bracketed beside
// them, and every walk a column crossing them all. Read from the page's own #ladder tables, which scripts/charts.ts
// holds to SKILL.md's, so the figure and the tables cannot drift apart.
import { d3, hover, mount, redraw, widthOf } from "/charts.js";

const root = document.getElementById("ladder-figure");
const cells = (table) => [...table.tBodies[0].rows].map((tr) => [...tr.cells].map((td) => td.textContent.trim()));
const [rungTable, walkTable] = document.querySelectorAll("#ladder table");
const rungs = cells(rungTable).map(([name, alone, together]) => ({ alone, name, together }));
const walks = cells(walkTable).map(([name, asks]) => ({ asks, name }));

const BAND = 30;
const LABEL = 96;
const BRACKET = 124;
const HEAD = 104;
const FOOT = 28;
const MIN_COL = 26;

const { frame, hide, show } = mount(root, {
  head: ["kind", "name", "asks"],
  legend: [
    { color: "var(--ui-fg-faint)", label: "containment rung" },
    { color: "var(--kind-1)", label: "unit kind", mark: "line" },
    { color: "var(--kind-2)", label: "walk, over the whole target", mark: "line" },
  ],
  rows: [
    ...rungs.map((r) => ["rung", r.name, r.together === "—" ? r.alone : `${r.alone}; ${r.together}`]),
    ...walks.map((w) => ["walk", w.name, w.asks]),
  ],
  view: "figure",
});

const draw = () => {
  frame.selectAll("*").remove();
  hide();
  const width = widthOf(frame, LABEL + BRACKET + walks.length * MIN_COL);
  const col = (width - LABEL - BRACKET) / walks.length;
  const height = HEAD + rungs.length * BAND + FOOT;
  // directory on top, expression at the bottom
  const y = (i) => HEAD + (rungs.length - 1 - i) * BAND;
  const x = (j) => LABEL + BRACKET + j * col + col / 2;
  const svg = frame.append("svg").attr("width", width).attr("height", height).attr("role", "img").attr("aria-label", `the ladder: ${rungs.length} containment rungs from expression to directory, crossed by ${walks.length} walks`);

  const heads = svg.append("g").attr("class", "chart-heads");
  heads.append("text").attr("x", 0).attr("y", HEAD - 12).text("rung");
  heads.append("text").attr("x", LABEL).attr("y", HEAD - 12).text("walked by");

  const bands = svg.append("g").selectAll("g").data(rungs).join("g").attr("class", "chart-row").attr("tabindex", 0).attr("transform", (r, i) => `translate(0,${y(i)})`);
  bands.append("rect").attr("class", "chart-band lw-band").attr("width", width).attr("height", BAND - 2).attr("rx", 4);
  bands.append("text").attr("class", "chart-name").attr("x", 8).attr("y", BAND / 2 + 3).text((r) => r.name);

  // the unit kinds: a file unit walks every rung below directory in one pass, a directory unit its own rung
  const fileTop = y(rungs.length - 2);
  const units = [
    { label: "file unit", y0: fileTop, y1: y(0) + BAND - 2 },
    { label: "directory unit", y0: y(rungs.length - 1), y1: y(rungs.length - 1) + BAND - 2 },
  ];
  const brackets = svg.append("g");
  for (const u of units) {
    brackets.append("path").attr("class", "lw-bracket").attr("d", `M${LABEL + 6},${u.y0 + 3}h-4v${u.y1 - u.y0 - 6}h4`);
    brackets.append("text").attr("class", "chart-halo is-small").attr("x", LABEL + 10).attr("y", (u.y0 + u.y1) / 2 + 4).text(u.label);
  }

  const cols = svg.append("g").selectAll("g").data(walks).join("g").attr("class", "chart-col").attr("tabindex", 0).attr("transform", (w, j) => `translate(${x(j)},0)`);
  cols.append("rect").attr("class", "chart-colband").attr("x", -col / 2 + 1).attr("y", HEAD - 4).attr("width", col - 2).attr("height", rungs.length * BAND + 6).attr("rx", 4);
  cols.append("line").attr("class", "lw-walk").attr("y1", HEAD - 2).attr("y2", HEAD + rungs.length * BAND);
  cols.append("rect").attr("class", "chart-hit").attr("x", -col / 2).attr("y", 0).attr("width", col).attr("height", HEAD + rungs.length * BAND);
  cols.append("text").attr("class", "chart-colhead").attr("transform", `translate(4,${HEAD - 10}) rotate(-55)`).text((w) => w.name);

  svg.append("text").attr("class", "chart-halo is-small").attr("x", LABEL + BRACKET).attr("y", height - 8).text(`${walks.length} walk units, one per walk, each a column across every rung · micro at the bottom, macro at the top`);

  const off = () => {
    svg.classed("is-focus", false);
    bands.classed("is-lit", false);
    cols.classed("is-lit", false);
    hide();
  };
  hover(
    bands,
    (event, r) => {
      svg.classed("is-focus", true);
      bands.classed("is-lit", (d) => d === r);
      cols.classed("is-lit", true);
      show(event.currentTarget, r.name, [["as good as it can be", r.alone], ["together, and home", r.together]]);
    },
    off,
  );
  hover(
    cols,
    (event, w) => {
      svg.classed("is-focus", true);
      cols.classed("is-lit", (d) => d === w);
      bands.classed("is-lit", true);
      show(event.currentTarget.querySelector("text"), w.name, [["asks", w.asks]]);
    },
    off,
  );
};

redraw(root, draw);
