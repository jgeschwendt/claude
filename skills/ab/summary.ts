// summarize: a batch's `summary.md`, its table per task and arm, B against A, and the verdict under the spec's rule.
import { type Row, SIDES, type Side, type Spec, cells, mean, signed } from './rows';

const PERCENT = 100;
const COLUMNS = [
  'n',
  'ok',
  'total',
  'cache read',
  'cache creation',
  'output',
  'turns',
  'cost $',
  'seconds',
  'stray',
];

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
  const change = delta((row) => row.total);
  const [rateA, rateB] = [
    mean(allA, (row) => Number(row.success)),
    mean(allB, (row) => Number(row.success)),
  ];
  const { rule } = spec;
  const isPass =
    rule.kind === 'tokens'
      ? -change >= rule.cut * PERCENT && rateB >= rateA
      : rateB > rateA && change <= rule.rise * PERCENT;
  const ruleText =
    rule.kind === 'tokens'
      ? `B cuts mean total tokens per task by at least ${(rule.cut * PERCENT).toFixed(0)} % with no success loss`
      : `B raises success with mean total tokens per task at most ${(rule.rise * PERCENT).toFixed(0)} % higher`;
  const missing = planned - rows.length;
  const verdict = (): string => {
    if (missing > 0) {
      return `INCOMPLETE: ${missing} of ${planned} runs have no result; rerun the same command to resume`;
    }
    return isPass ? 'PASS' : 'FAIL';
  };
  const stray = rows.reduce((sum, row) => sum + row.stray, 0);
  const groups = [...spec.tasks.map((task) => task.id), undefined];
  const table = groups.flatMap((task) =>
    SIDES.map((side) => `| ${task ?? 'all'} | ${side} | ${cells(of(side, task)).join(' | ')} |`),
  );
  const turns = signed(delta((row) => row.turns));
  const cost = signed(delta((row) => row.cost));
  const success = `${(rateA * PERCENT).toFixed(0)} % → ${(rateB * PERCENT).toFixed(0)} %`;
  const isolation = `isolation: ${stray} tool uses outside --allowedTools got through on the owner's own permissions`;
  return [
    `# ab: ${spec.name}`,
    '',
    `rule: ${ruleText}`,
    '',
    `| task | arm | ${COLUMNS.join(' | ')} |`,
    `|${' --- |'.repeat(COLUMNS.length + SIDES.length)}`,
    ...table,
    '',
    `B vs A: total ${signed(change)}, turns ${turns}, cost ${cost}, success ${success}`,
    '',
    `verdict: ${verdict()}`,
    ...(stray > 0 ? ['', isolation] : []),
    '',
  ].join('\n');
};

export { summarize };
