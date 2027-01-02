// summarize: a batch's `summary.md`, its table per task and arm, B against A, and the verdict under the spec's rule.
import { COLUMNS, type Row, SIDES, type Side, type Spec, mean, signed, sum } from './rows.ts';

const PERCENT = 100;
// the digits a double keeps of any decimal: rounded to them, 0.07 × 100 is 7, not 7.000000000000001
const DIGITS = 15;

type Batch = { planned: number; rows: readonly Row[]; spec: Spec };
/**
the summary of `rows`, `planned` runs having been planned
*/
const summarize = ({ planned, rows, spec }: Batch): string => {
  const of = (side: Side, task?: string): Row[] =>
    rows.filter((row) => row.arm === side && (task === undefined || row.task === task));
  const [allA, allB] = [of('A'), of('B')];
  const delta = (pick: (row: Row) => number): number => {
    const base = mean(allA, pick);
    return base === 0 ? 0 : ((mean(allB, pick) - base) / base) * PERCENT;
  };
  const percent = (fraction: number): string => `${(fraction * PERCENT).toFixed(0)} %`;
  const exact = (fraction: number): string =>
    `${Number((fraction * PERCENT).toPrecision(DIGITS))} %`;
  const change = delta((row) => row.total);
  const [rateA, rateB] = [
    mean(allA, (row) => Number(row.success)),
    mean(allB, (row) => Number(row.success)),
  ];
  const { rule } = spec;
  const { isPass, ruleText } =
    rule.kind === 'tokens'
      ? {
          isPass: -change >= rule.cut * PERCENT && rateB >= rateA,
          ruleText: `B cuts mean total tokens per task by at least ${exact(rule.cut)} with no success loss`,
        }
      : {
          isPass: rateB > rateA && change <= rule.rise * PERCENT,
          ruleText: `B raises success with mean total tokens per task at most ${exact(rule.rise)} higher`,
        };
  const missing = planned - rows.length;
  const verdict = (): string => {
    if (missing > 0) {
      return `INCOMPLETE: ${missing} of ${planned} runs have no result; rerun the same command to resume`;
    }
    return isPass ? 'PASS' : 'FAIL';
  };
  const stray = sum(rows, (row) => row.stray);
  const groups = [...spec.tasks.map((task) => task.id), undefined];
  const table = groups.flatMap((task) =>
    SIDES.map((side) => {
      const group = of(side, task);
      return `| ${task ?? 'all'} | ${side} | ${COLUMNS.map(({ cell }) => cell(group)).join(' | ')} |`;
    }),
  );
  const turns = signed(delta((row) => row.turns));
  const cost = signed(delta((row) => row.cost));
  const success = `${percent(rateA)} → ${percent(rateB)}`;
  const isolation = `isolation: ${stray} tool uses outside --allowedTools, run or denied`;
  return [
    `# ab: ${spec.name}`,
    '',
    `rule: ${ruleText}`,
    '',
    `| task | arm | ${COLUMNS.map(({ label }) => label).join(' | ')} |`,
    `| --- | --- |${' --- |'.repeat(COLUMNS.length)}`,
    ...table,
    '',
    `B vs A: total ${signed(change)}, turns ${turns}, cost ${cost}, success ${success}`,
    '',
    `verdict: ${verdict()}`,
    ...(stray > 0 ? ['', isolation] : []),
    '',
  ].join('\n');
};

export { type Batch, summarize };
