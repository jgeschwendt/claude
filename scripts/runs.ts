// What each saved run of our workflows spent and found, from the files Claude Code writes of every run: read by `mise run runs` and by the workflows page's cost table.
import { boolean, float, int, is, list, optional, parse, record, string, unknown } from 'verax';
import { loose } from '#loose';
import { spentIn } from './spent.ts';

// a live session's runs, and those sandman archived when their session ended
const SAVED = [
  '.claude/projects/*/*/workflows/wf_*.json',
  '.sandman/.archive/claude/*/*/*/*/workflows/wf_*.json',
];
const DAY = 10;
const HALF = 2;
const HEX = 16;
const MINUTE = 60_000;
const PERCENT = 100;
const TENTH = 10;
const VERSION = 6;

const agentShape = loose('agent', {
  agentId: optional(string()),
  cached: optional(boolean()),
  phaseTitle: optional(string()),
  state: optional(string()),
  type: string(),
});
const named = loose('named', { workflowName: string() });
const runShape = loose('run', {
  agentCount: int(),
  durationMs: float(),
  result: optional(unknown()),
  runId: string(),
  script: string(),
  status: string(),
  timestamp: string(),
  workflowName: string(),
  workflowProgress: optional(list(agentShape)),
});
// what a flow says of the ask it was given: how large, in what, and how much it found or did there
const scale = loose('scale', { found: float(), size: float(), unit: string() });
const sized = loose('result', { scale });
// a flow says so when it ends before its work is done; one from before they gave a scale said `stopped` at any end, beside its ledger
const isCut = (result: unknown): boolean => {
  const said = is(result, record(unknown())) ? result : {};
  const isOld = 'ledger' in said && !('scale' in said);
  return ('stopped' in said && !isOld) || typeof said['stoppedAt'] === 'string';
};

type Cost = {
  agents: number;
  // the phase that cost most, and its share
  dearest: string;
  died: number;
  // absent where its agents' transcripts are gone
  dollars?: number | undefined;
  // absent in a run from before the flows said it
  found?: number | undefined;
  minutes: number;
  size?: number | undefined;
};
type Run = Cost & {
  at: string;
  flow: string;
  id: string;
  // its time is its last part's alone, and its cost holds what was run twice
  resumed: boolean;
  // it was killed, failed or stopped before its work was done, or lost more than a tenth of its agents
  short: boolean;
  unit: string;
  version: string;
};
type Version = Cost & {
  flow: string;
  from: string;
  // the runs its numbers leave out: resumed, or ended before the work was done
  left: number;
  runs: number;
  // its newest run, by which versions stand in order: one gone back to is in use, not the one undone
  to: string;
  unit: string;
  version: string;
};

const dearestOf = (
  agents: { agentId?: string; phaseTitle?: string }[],
  spent: Map<string, number>,
): string => {
  const phases = new Map<string, number>();
  let all = 0;
  for (const { agentId = '', phaseTitle = '' } of agents) {
    const dollars = spent.get(agentId) ?? 0;
    phases.set(phaseTitle, (phases.get(phaseTitle) ?? 0) + dollars);
    all += dollars;
  }
  const [top] = [...phases].toSorted(([, left], [, right]) => right - left);
  return top && all > 0 ? `${top[0]} ${Math.round((top[1] / all) * PERCENT)} %` : '';
};

const runOf = async (value: unknown, path: string): Promise<Run> => {
  const run = parse(value, runShape);
  const session = path.slice(0, path.lastIndexOf('/workflows/'));
  const spent = await spentIn(`${session}/subagents/workflows/${run.runId}`);
  const agents = (run.workflowProgress ?? []).filter(({ type }) => type === 'workflow_agent');
  const ask = is(run.result, sized) ? run.result.scale : undefined;
  const died = agents.filter(({ state }) => state !== 'done').length;
  return {
    agents: run.agentCount,
    at: run.timestamp,
    dearest: dearestOf(agents, spent),
    died,
    dollars: spent.size > 0 ? spent.values().reduce((sum, each) => sum + each, 0) : undefined,
    flow: run.workflowName,
    found: ask?.found,
    id: run.runId,
    minutes: Math.round(run.durationMs / MINUTE),
    resumed: agents.some(({ cached }) => cached === true),
    short: run.status !== 'completed' || isCut(run.result) || died * TENTH > agents.length,
    size: ask?.size,
    unit: ask?.unit ?? '',
    version: Bun.hash(run.script).toString(HEX).slice(0, VERSION),
  };
};

/**
the workflows this repo has, by name
*/
const flowsIn = (root: string): string[] => {
  const glob = new Bun.Glob('*.js');
  return Array.from(glob.scanSync(`${root}/workflows`), (file) =>
    file.replace(/\.js$/u, ''),
  ).toSorted((left, right) => left.localeCompare(right));
};

/**
the saved runs, oldest first, and a line for each file that could not be read, which hides no other
*/
type Saved = { runs: Run[]; unread: string[] };
/**
every saved run of `flows` under `home`
*/
const readRuns = async (home: string, flows: string[]): Promise<Saved> => {
  const paths: string[] = [];
  for (const place of SAVED) {
    const glob = new Bun.Glob(place);
    paths.push(...glob.scanSync({ absolute: true, cwd: home, dot: true }));
  }
  // one by its id: it stands in both places while its session is being archived
  const runs = new Map<string, Run>();
  const unread: string[] = [];
  const read = async (path: string): Promise<void> => {
    const value: unknown = await Bun.file(path).json();
    if (!is(value, named) || !flows.includes(value.workflowName)) {
      return;
    }
    const run = await runOf(value, path);
    runs.set(run.id, run);
  };
  // one after another: a run's transcripts can be hundreds of megabytes, and all at once took 4 GB
  await Array.fromAsync(paths, async (path) => {
    try {
      await read(path);
    } catch (error) {
      unread.push(`${path}: ${String(error)}`);
    }
  });
  const found = runs.values().toArray();
  return { runs: found.toSorted((left, right) => left.at.localeCompare(right.at)), unread };
};

const middle = (runs: Run[], pick: (run: Run) => number | undefined): number | undefined => {
  const numbers = runs.flatMap((run) => pick(run) ?? []).toSorted((left, right) => left - right);
  const upper = numbers[Math.floor(numbers.length / HALF)];
  const lower = numbers[Math.ceil(numbers.length / HALF) - 1];
  // of an even number, halfway between the two in the middle
  return upper === undefined || lower === undefined ? undefined : (lower + upper) / HALF;
};

/**
one row for each version of each flow's script, the middle of its whole runs, so that a change shows as before and after
*/
const versionsOf = (runs: Run[]): Version[] =>
  Array.from(
    Map.groupBy(runs, ({ flow, version }) => `${flow} ${version}`).values(),
    (mine): Version => {
      const whole = mine.filter((run) => !run.short && !run.resumed);
      const last = whole.at(-1);
      return {
        agents: middle(whole, ({ agents }) => agents) ?? 0,
        dearest: last?.dearest ?? '',
        died: mine.reduce((sum, { died }) => sum + died, 0),
        dollars: middle(whole, ({ dollars }) => dollars),
        flow: last?.flow ?? '',
        found: middle(whole, ({ found }) => found),
        from: mine[0]?.at.slice(0, DAY) ?? '',
        left: mine.length - whole.length,
        minutes: middle(whole, ({ minutes }) => minutes) ?? 0,
        runs: whole.length,
        size: middle(whole, ({ size }) => size),
        to: mine.at(-1)?.at ?? '',
        unit: last?.unit ?? '',
        version: last?.version ?? '',
      };
    },
  )
    .filter((version) => version.runs > 0)
    .toSorted(
      (left, right) => left.flow.localeCompare(right.flow) || left.to.localeCompare(right.to),
    );

export { type Cost, type Run, type Saved, type Version, flowsIn, readRuns, versionsOf };
