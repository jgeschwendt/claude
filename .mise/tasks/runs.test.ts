// End-to-end checks on the runs task, over a scratch home with runs of this repo's own workflows in it.
import { expect, test } from 'bun:test';

const AGENTS = 3;
const LINES = 900;
const TWO_MINUTES = 120_000;

const run = (id: string, day: string, more: object): string =>
  JSON.stringify({
    agentCount: AGENTS,
    durationMs: TWO_MINUTES,
    runId: id,
    script: `the script of ${day}`,
    status: 'completed',
    timestamp: `${day}T00:00:00.000Z`,
    workflowName: 'gigahunt',
    workflowProgress: [
      { title: 'Hunt', type: 'workflow_phase' },
      { agentId: 'h', phaseTitle: 'Hunt', state: 'done', type: 'workflow_agent' },
      { agentId: 'v', phaseTitle: 'Verify', state: 'done', type: 'workflow_agent' },
    ],
    ...more,
  });
// one request as a transcript holds it: what was read from the cache, and what came out
const asked = (id: string, model: string, out: number): string =>
  `{"message":{"id":"${id}","model":"${model}","usage":{"cache_creation_input_tokens":0,"cache_read_input_tokens":1000000,"input_tokens":0,"output_tokens":${out}}},"type":"assistant"}\n`;
const OUT = 10_000;
const TWICE = 240_000;
// 40 cents, its one request on two lines and the first of them unfinished; then 20 cents, and a line nothing was asked for
const transcripts = (session: string): Record<string, string> => ({
  [`${session}/subagents/workflows/wf_b/agent-h.jsonl`]:
    asked('m', 'claude-opus-5-6', 1) + asked('m', 'claude-opus-5-6', OUT),
  [`${session}/subagents/workflows/wf_b/agent-v.jsonl`]:
    asked('m', 'claude-sonnet-5-6', OUT) + asked('n', '<synthetic>', OUT),
});
const scaled = { result: { scale: { found: 2, size: LINES, unit: 'lines' } } };
const files = {
  '.claude/projects/p/s1/workflows/wf_a.json': run('wf_a', '2026-01-03', { result: 'text' }),
  '.claude/projects/p/s2/workflows/wf_b.json': run('wf_b', '2026-01-05', scaled),
  '.claude/projects/p/s2/workflows/wf_c.json': run('wf_c', '2026-01-05', { workflowName: 'other' }),
  // ended early, resumed, half dead: none tells what a whole run costs
  '.claude/projects/p/s2/workflows/wf_d.json': run('wf_d', '2026-01-05', {
    result: { ...scaled.result, stopped: 'why' },
  }),
  '.claude/projects/p/s2/workflows/wf_e.json': run('wf_e', '2026-01-05', {
    ...scaled,
    workflowProgress: [{ cached: true, state: 'done', type: 'workflow_agent' }],
  }),
  '.claude/projects/p/s2/workflows/wf_f.json': '{"cut off',
  '.claude/projects/p/s2/workflows/wf_g.json': run('wf_g', '2026-01-05', {
    ...scaled,
    workflowProgress: [{ state: 'error', type: 'workflow_agent' }],
  }),
  // the older script, gone back to: in use again, so it stands last
  '.claude/projects/p/s2/workflows/wf_h.json': run('wf_h', '2026-01-06', {
    // twice the other's two minutes: of two runs the middle is halfway
    durationMs: TWICE,
    script: 'the script of 2026-01-03',
  }),
  // killed while its last agent worked, then a version with no whole run
  '.claude/projects/p/s2/workflows/wf_i.json': run('wf_i', '2026-01-05', {
    status: 'killed',
  }),
  '.claude/projects/p/s2/workflows/wf_j.json': run('wf_j', '2026-01-04', { status: 'failed' }),
  // the same run again, its session archived meanwhile
  '.sandman/.archive/claude/2026/01/05/s2-dir/workflows/wf_b.json': run(
    'wf_b',
    '2026-01-05',
    scaled,
  ),
  ...transcripts('.claude/projects/p/s2'),
  ...transcripts('.sandman/.archive/claude/2026/01/05/s2-dir'),
};

test('each version of a flow in a row, one flow run by run, and a flow it does not know refused', async () => {
  const root = await Bun.$`mktemp -d`.text();
  const home = root.trim();
  await Promise.all(
    Object.entries(files).map(async ([path, text]) => Bun.write(`${home}/${path}`, text)),
  );
  const runs = async (...argv: string[]): Promise<string> => {
    const { exitCode, stderr, stdout } = await Bun.$`${import.meta.dir}/runs.ts ${argv}`
      .env({ ...process.env, HOME: home })
      .nothrow()
      .quiet();
    const text = `${exitCode} ${stdout.toString()}${stderr.toString()}`;
    return text.replaceAll(/\b[\da-f]{6}\b/gu, '<version>');
  };
  expect(await runs()).toStartWith(
    `0 versions 2 · 1 more without a whole run · of 8 runs · flow · version · from · runs · left out · agents · cost · time · size · found · died · dearest phase
gigahunt · <version> · 2026-01-05 · 1 · 4 · 3 · $0.60 · 2m · 900 lines · 2 · 1 · Hunt 67 %
gigahunt · <version> · 2026-01-03 · 2 · 0 · 3 · - · 3m · - · - · 0 · -
mise run runs <flow>
runs: ${home}/.claude/projects/p/s2/workflows/wf_f.json: SyntaxError`,
  );
  const one = await runs('gigahunt');
  // whole, not whole or resumed, each told apart
  const marks = one.matchAll(/^(?<id>wf_\w).*?(?<mark>not whole|resumed|$)/gmu);
  expect(new Set(marks.map(([, id, mark]) => `${id} ${mark}`))).toEqual(
    new Set([
      'wf_a ',
      'wf_b ',
      'wf_d not whole',
      'wf_e resumed',
      'wf_g not whole',
      'wf_h ',
      'wf_i not whole',
      'wf_j not whole',
    ]),
  );
  expect(await runs('--help')).toStartWith('0 runs [<flow>]');
  expect(await runs('nope')).toStartWith('2 runs: no workflow nope; there are execute-plan, ');
  await Bun.$`rm -rf ${home}`;
});
