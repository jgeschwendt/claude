// Which walker found which issue in the second sample: rows the distinct accepted issues grouped by unit, columns the
// variants, a dot where a variant's proposal was accepted for it (two when both its walks found it); then each column's
// rejected count. From docs/data/line-walk-coverage.json, the blind judge's verdicts as they were recorded.
import { hover, load, mount, redraw, widthOf } from "./lib.js";

const root = document.getElementById("coverage-chart");
const data = await load("line-walk-coverage.json");

const ROW = 24;
const GROUP = 26;
const HEAD = 36;
const LABEL = 232;
const MIN_COL = 120;
const FOOT = 34;

const colorOf = (variant) => (variant === "opus" ? "var(--kind-1)" : "var(--kind-2)");
const accepted = data.verdicts.filter((v) => v.verdict === "accept");
const units = [...new Set(data.verdicts.map((v) => v.unit))].toSorted();
const issuesOf = (unit) => [...new Set(accepted.filter((v) => v.unit === unit).map((v) => v.issue))].toSorted();
const countOf = (issue, variant) => accepted.filter((v) => v.issue === issue && v.variant === variant).length;
const rejectedOf = (variant) => data.verdicts.filter((v) => v.variant === variant && v.verdict === "reject").length;
const foundBy = (issue) => data.variants.filter((variant) => countOf(issue, variant) > 0);
const isLocalOnly = (issue) => !foundBy(issue).includes("opus");
const all = units.flatMap(issuesOf);

const { frame, hide, show } = mount(root, {
  head: ["unit", "issue", ...data.variants],
  legend: [
    { color: "var(--kind-1)", label: "opus", mark: "dot" },
    { color: "var(--kind-2)", label: "oMLX", mark: "dot" },
    { label: "found by oMLX alone", mark: "stub" },
  ],
  rows: units.flatMap((unit) => issuesOf(unit).map((issue) => [unit, issue, ...data.variants.map((variant) => countOf(issue, variant) || "")])),
});

const draw = () => {
  frame.selectAll("*").remove();
  hide();
  const width = widthOf(frame, LABEL + data.variants.length * MIN_COL);
  const col = (width - LABEL) / data.variants.length;
  const cx = (i) => LABEL + i * col + col / 2;
  let at = HEAD;
  const placed = units.flatMap((unit) => {
    const head = { top: at, unit };
    at += GROUP;
    return [head, ...issuesOf(unit).map((issue) => ({ issue, top: (at += ROW) - ROW, unit }))];
  });
  const height = at + FOOT;
  const svg = frame.append("svg").attr("width", width).attr("height", height).attr("role", "img").attr("aria-label", `${all.length} distinct accepted issues by the variant that found them; ${all.filter(isLocalOnly).length} found by oMLX alone`);

  const heads = svg.append("g").attr("class", "chart-heads");
  data.variants.forEach((variant, i) => heads.append("text").attr("x", cx(i)).attr("y", HEAD - 12).attr("text-anchor", "middle").text(variant));

  svg.append("g").selectAll("text").data(placed.filter((p) => p.issue === undefined)).join("text").attr("class", "lw-group").attr("x", 0).attr("y", (p) => p.top + GROUP - 9).text((p) => `${p.unit}`);

  const rowSel = svg.append("g").selectAll("g").data(placed.filter((p) => p.issue !== undefined)).join("g").attr("class", "chart-row chart-mark").classed("is-stub", (p) => isLocalOnly(p.issue)).attr("tabindex", 0).attr("transform", (p) => `translate(0,${p.top})`);
  rowSel.append("rect").attr("class", "chart-band").attr("width", width).attr("height", ROW - 2).attr("rx", 4);
  rowSel.append("text").attr("class", "chart-name").attr("x", 8).attr("y", ROW / 2 + 3).text((p) => p.issue);
  data.variants.forEach((variant, i) => {
    const hit = rowSel.filter((p) => countOf(p.issue, variant) > 0);
    hit.append("circle").attr("cx", (p) => cx(i) - (countOf(p.issue, variant) > 1 ? 7 : 0)).attr("cy", (ROW - 2) / 2).attr("r", 5).style("fill", colorOf(variant));
    hit.filter((p) => countOf(p.issue, variant) > 1).append("circle").attr("cx", cx(i) + 7).attr("cy", (ROW - 2) / 2).attr("r", 5).style("fill", colorOf(variant));
  });

  const foot = svg.append("g").attr("transform", `translate(0,${at + 8})`);
  foot.append("text").attr("class", "chart-dim").attr("x", 8).attr("y", 14).text("rejected proposals");
  data.variants.forEach((variant, i) => foot.append("text").attr("class", "chart-dim").attr("x", cx(i)).attr("y", 14).attr("text-anchor", "middle").text(String(rejectedOf(variant))));

  hover(
    rowSel,
    (event, p) => {
      svg.classed("is-focus", true);
      rowSel.classed("is-lit", (d) => d === p);
      show(event.currentTarget.querySelector("text"), p.issue, [
        ["unit", p.unit],
        ["found by", foundBy(p.issue).map((variant) => `${variant}${countOf(p.issue, variant) > 1 ? " ×2" : ""}`).join(", ")],
      ]);
    },
    () => {
      svg.classed("is-focus", false);
      rowSel.classed("is-lit", false);
      hide();
    },
  );
};

redraw(root, draw);
