#!/usr/bin/env bun
//MISE description="What the saved runs of our workflows cost and found, by version of each flow's script (runs [<flow>])"
// What the saved runs of our workflows cost and found, as an agent reads it: every version of a flow with a whole run, or one flow's runs.
import { type Cost, flowsIn, readRuns, versionsOf } from '#runs';

const FIELDS = 'agents · cost · time · size · found · died · dearest phase';
const HELP = `runs [<flow>]
  none    every version of a flow with a whole run, each number the middle of those; left out are runs resumed, killed, ended early or short of a tenth of their agents, but died counts theirs too
  <flow>  that flow's runs, newest last: mise run runs gigareview`;

const costs = (cost: Cost & { unit: string }): string =>
  [
    cost.agents,
    cost.dollars === undefined ? '-' : `$${cost.dollars.toFixed(2)}`,
    `${cost.minutes}m`,
    cost.size === undefined ? '-' : `${cost.size} ${cost.unit}`,
    cost.found ?? '-',
    cost.died,
    cost.dearest || '-',
  ].join(' · ');

const [flow] = Bun.argv.slice(2);
const flows = flowsIn(`${import.meta.dir}/../..`);
const isKnown = flow === undefined || flow === '--help' || flows.includes(flow);
const answer = async (): Promise<string[]> => {
  if (flow === '--help') {
    return [HELP];
  }
  const { runs, unread } = await readRuns(Bun.env['HOME'] ?? '', flows);
  process.stderr.write(unread.map((why) => `runs: ${why}\n`).join(''));
  if (flow === undefined) {
    const versions = versionsOf(runs);
    const all = Map.groupBy(runs, (run) => `${run.flow} ${run.version}`).size;
    return [
      `versions ${versions.length} · ${all - versions.length} more without a whole run · of ${runs.length} runs · flow · version · from · runs · left out · ${FIELDS}`,
      ...versions.map((each) =>
        [each.flow, each.version, each.from, each.runs, each.left, costs(each)].join(' · '),
      ),
      'mise run runs <flow>',
    ];
  }
  const mine = runs.filter((run) => run.flow === flow);
  return [
    `runs ${mine.length} · id · version · at · ${FIELDS}`,
    ...mine.map((run) =>
      [
        run.id,
        run.version,
        run.at,
        costs(run),
        ...(run.short ? ['not whole: killed, ended early or short of its agents'] : []),
        ...(run.resumed ? ['resumed: the time is its last part’s alone'] : []),
      ].join(' · '),
    ),
  ];
};

if (isKnown) {
  const lines = await answer();
  process.stdout.write(`${lines.join('\n')}\n`);
} else {
  process.stderr.write(`runs: no workflow ${flow}; there are ${flows.join(', ')}\n`);
  process.exitCode = 2;
}
