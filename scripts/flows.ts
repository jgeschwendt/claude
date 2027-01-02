// The workflows page against the scripts it draws: a figure for each, its stages the script's own phases in order, every arrow between nodes that are there.
import { enums, list, optional, parse, record, string, union } from 'verax';
import { loose } from '#loose';

const kind = enums(['agent', 'ask', 'bar', 'end', 'flow', 'gap', 'skeptic']);
const nodeShape = loose('node', { kind, name: optional(string()) });
const cell = union([string(), nodeShape]);
const column = list(cell);
// its ends by name, then a loop's label
const arrow = list(string());
const arrows = optional(list(arrow));
const flowShape = loose('flow', { columns: list(column), edges: arrows, loops: arrows });
const flows = parse(await Bun.file('docs/flows.json').json(), record(flowShape));
const page = await Bun.file('docs/workflows.html').text();
const glob = new Bun.Glob('*.js');
const scripts = new Set(
  Array.from(glob.scanSync('workflows'), (file) => file.replace(/\.js$/u, '')),
);

const errorsOf = async (name: string): Promise<string[]> => {
  const source = await Bun.file(`workflows/${name}.js`).text();
  const [, meta = ''] = /phases: \[(?<phases>[\s\S]*?)\n {2}\],/u.exec(source) ?? [];
  const run = Array.from(meta.matchAll(/title: '(?<title>[^']+)'/gu), ([, title]) => title);
  const columns = flows[name]?.columns ?? [];
  // a column that goes on with the stage before it has an empty title
  const drawn = columns.flatMap(([stage]) => (typeof stage === 'string' && stage ? [stage] : []));
  const isShown = page.includes(`data-flow="${name}"`) && page.includes(`id="${name}"`);
  return [
    ...(drawn.join(' → ') === run.join(' → ')
      ? []
      : [`docs/flows.json draws ${drawn.join(' → ')}, the script runs ${run.join(' → ')}`]),
    ...(isShown ? [] : ['docs/workflows.html has no section with its figure']),
  ].map((error) => `${name}: ${error}`);
};

const scriptErrors = await Promise.all(Array.from(scripts, errorsOf));
const arrowErrors = Object.entries(flows).flatMap(([name, { columns, edges = [], loops = [] }]) => {
  const names = new Set(
    columns.flat().map((node) => (typeof node === 'string' ? undefined : node.name)),
  );
  return [...edges, ...loops]
    .flatMap((each) => each.slice(0, 2))
    .filter((end) => !names.has(end))
    .map((end) => `${name}: an arrow meets ${end}, which is not drawn`);
});
const mapped = (flows['map']?.columns ?? [])
  .flat()
  .flatMap((node) => (typeof node === 'string' ? [] : [node.name ?? '']))
  .filter(Boolean);
const goneErrors = [...Object.keys(flows), ...mapped]
  .filter((name) => name !== 'map' && !scripts.has(name))
  .map((name) => `${name}: docs/flows.json draws it, workflows/ has no such script`);
if (mapped.length === 0) {
  goneErrors.push('map: docs/flows.json draws none');
}

/**
what the page says of the workflows that is not so, a line each
*/
const flowErrors = [...scriptErrors.flat(), ...arrowErrors, ...goneErrors];

export { flowErrors, flows };
