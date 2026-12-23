// The survey end to end against a fixture Hugging Face API on port 0 (fixtures/models.json: its rows keep the API's
// notation): what it asks, what it keeps, what it filters and what it refuses; then the filter over every combination
// of the fields it reads.
import { afterAll, expect, onTestFinished, test } from 'bun:test';
import { list, object, parse, record, string, unknown } from 'verax';
import { HOSTILE } from '#characters';
import { survey } from './snapshot';

type Fixture = Record<string, unknown>;
type Route = () => Response;
const fixtureShape = record(unknown());
const fixtureRowsShape = list(fixtureShape);
const valuesShape = list(unknown());
const fixturesShape = object('Fixtures', {
  axes: record(valuesShape),
  base: fixtureShape,
  expected: fixtureShape,
  ledger: string(),
  plans: fixtureShape,
  responses: record(fixtureRowsShape),
});
const FIXTURES = parse(
  await Bun.file(`${import.meta.dir}/fixtures/models.json`).json(),
  fixturesShape,
);
// what may not reach a terminal raw, the line breaks between a stream's own lines aside
const CONTROLS = /[^\P{Cc}\n]|\p{Bidi_Control}/u;
const MEMSIZE = '68719476736';
const NOT_FOUND = 404;
const UNAVAILABLE = 503;
// one byte over the survey's 32 MiB bound
const HUGE = 33_554_433;
// the filter test's rows a query
const FILTER_ROWS = 5;
// the cut test's candidates, two past the ten the summary lists, and the summary's last two lines
const MANY = 12;
const TAIL = 2;
// the order test's rows: every combination of the axes, twice, their downloads spread over four values so ties occur
const COPIES = 2;
const SPREAD = 4;

const fixture = (id: string, over: Fixture = {}): Fixture => ({
  ...FIXTURES.base,
  id,
  sha: `${id}-sha`,
  ...over,
});
const json =
  (rows: readonly Fixture[]): Route =>
  () =>
    Response.json(rows.map(({ id, ...over }) => fixture(String(id), over)));
const routes = new Map<string, Route>(
  Object.entries(FIXTURES.responses).map(([name, rows]) => [name, json(rows)] as const),
);
const asked: { agent: string | null; url: URL }[] = [];
const server = Bun.serve({
  fetch: (request) => {
    const url = new URL(request.url);
    asked.push({ agent: request.headers.get('User-Agent'), url });
    const route = routes.get(
      url.searchParams.get('search') ?? url.searchParams.get('author') ?? '',
    );
    return route === undefined ? new Response('not found', { status: NOT_FOUND }) : route();
  },
  port: 0,
});
afterAll(async () => server.stop(true));
const api = `http://127.0.0.1:${server.port}`;
/**
a scratch directory holding the named plan and the ledger, removed as its test ends, and the argv that names them
*/
const rig = async (plan: string, ledger = ''): Promise<{ argv: string[]; out: string }> => {
  const root = await process
    .getBuiltinModule('node:fs/promises')
    .mkdtemp(`${Bun.env['TMPDIR'] ?? '/tmp'}/survey-`);
  onTestFinished(async () => {
    await Bun.$`rm -rf ${root}`;
  });
  await Bun.write(`${root}/plan.json`, JSON.stringify(FIXTURES.plans[plan]));
  await Bun.write(`${root}/ledger.jsonl`, ledger);
  const out = `${root}/snapshot`;
  const argv = [
    '--api',
    api,
    '--ledger',
    `${root}/ledger.jsonl`,
    '--memsize',
    MEMSIZE,
    '--out',
    out,
  ];
  return { argv: [...argv, '--plan', `${root}/plan.json`], out };
};
const sha256 = (data: Uint8Array): string => {
  const hasher = new Bun.CryptoHasher('sha256');
  return hasher.update(data).digest('hex');
};
const read = async (out: string): Promise<Fixture> =>
  parse(await Bun.file(`${out}/snapshot.json`).json(), fixtureShape);
/**
the message `promise` failed with; a promise that resolved fails the test
*/
const failureOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return String(error);
  }
};
const hrefOf = (search: string): string | undefined =>
  asked.find(({ url }) => url.searchParams.get('search') === search)?.url.href;

test('keeps each raw response with its sha256 and filters every repo once, the candidates by downloads', async () => {
  const { argv, out } = await rig('filter', FIXTURES.ledger);
  asked.length = 0;
  const summary = await survey(argv);
  const searches = ['one', 'two'];
  const raws = await Promise.all(
    searches.map(async (_search, index) => Bun.file(`${out}/raw/${index}.json`).bytes()),
  );
  const { summary: lines, ...expected } = FIXTURES.expected;
  expect(await read(out)).toEqual({
    ...expected,
    queries: searches.map((search, index) => ({
      query: { search, sort: 'downloads' },
      rows: FILTER_ROWS,
      sha256: sha256(raws[index] ?? new Uint8Array()),
      url: hrefOf(search),
    })),
  });
  expect(summary).toBe([lines, `${out}/snapshot.json`].flat().join('\n'));
  expect(asked.map(({ agent }) => agent)).toEqual(['model-survey/1', 'model-survey/1']);
  const { url } = asked[0] ?? { url: new URL(api) };
  const { searchParams } = url;
  const sent = ['filter', 'limit', 'direction'].map((name) => searchParams.get(name));
  expect([url.pathname, ...sent, searchParams.has('author')]).toEqual([
    '/api/models',
    'mlx',
    String(FILTER_ROWS),
    '-1',
    false,
  ]);
  expect(searchParams.getAll('expand[]')).toEqual([
    'cardData',
    'config',
    'downloads',
    'gated',
    'lastModified',
    'safetensors',
    'sha',
    'tags',
  ]);
});

test('a killed run’s part is replaced; past ten candidates the summary cuts', async () => {
  const ids = Array.from(Array.from({ length: MANY }).keys(), (index) => ({
    id: `org/m${String(index).padStart(2, '0')}`,
  }));
  routes.set('mlx-community', json(ids));
  const { argv, out } = await rig('cut');
  await Bun.write(`${out}.part/raw/7.json`, 'stale');
  const summary = await survey(argv);
  expect(summary.split('\n').slice(-TAIL)).toEqual(['… 2 more', `${out}/snapshot.json`]);
  expect(await Bun.file(`${out}/raw/7.json`).exists()).toBe(false);
  expect(asked.at(-1)?.url.searchParams.get('author')).toBe('mlx-community');
});

test('a card forging lines or driving the terminal is printed as text, by its summary and by its failure', async () => {
  const forged = [
    { cardData: Object.fromEntries([['license_name', HOSTILE]]), id: 'org/named' },
    { id: `org/${HOSTILE}` },
  ];
  routes.set('mlx-community', json(forged));
  const { argv, out } = await rig('cut');
  const summary = await survey(argv);
  expect(summary.split('\n')).toHaveLength(forged.length + 2);
  expect(summary).not.toMatch(CONTROLS);
  // the entry, its directory named by the same text and already there, so it refuses naming it
  const named = argv.with(argv.indexOf('--out') + 1, `${out}/${HOSTILE}`);
  await Bun.write(`${out}/${HOSTILE}/kept`, '');
  const entry = Bun.spawn([process.execPath, `${import.meta.dir}/survey.ts`, ...named], {
    stderr: 'pipe',
  });
  const [code, stderr] = await Promise.all([entry.exited, entry.stderr.text()]);
  expect([code, stderr.split('\n').length]).toEqual([2, 2]);
  expect(stderr).toStartWith('survey: ');
  expect(stderr).toContain('forged');
  expect(stderr).not.toMatch(CONTROLS);
});

test('every failed query fails the survey together, each named, and nothing is written', async () => {
  routes.set('broken', () => new Response('down', { status: UNAVAILABLE }));
  routes.set('huge', () => new Response(new Uint8Array(HUGE)));
  const { argv, out } = await rig('failing');
  const failure = await failureOf(survey(argv));
  expect(failure).toMatch(/search=broken.*HTTP 503/v);
  expect(failure).toContain('at most 1 rows');
  expect(failure).toContain('33554433 bytes, over 33554432');
  expect(await Bun.file(`${out}/snapshot.json`).exists()).toBe(false);
});

test('refuses a bad argv or a plan past its bounds before asking anything', async () => {
  const { argv } = await rig('many');
  const bounds = await rig('bounds');
  const badMemsize = argv.with(argv.indexOf('--memsize') + 1, '64G');
  asked.length = 0;
  const failures = await Promise.all(
    [argv, badMemsize, argv.slice(TAIL), [...argv, '--extra', 'x'], bounds.argv].map(async (each) =>
      failureOf(survey(each)),
    ),
  );
  const [queries, memsize, missing, extra, bounded] = failures;
  expect(queries).toContain('1 to 8 queries');
  expect(memsize).toContain('a byte count');
  expect(missing).toContain('api');
  expect(extra).toContain('--extra');
  expect(bounded).toMatch(/fraction in \(0, 1\][\s\S]*1 to 100 rows[\s\S]*1 to 8 queries/v);
  expect(asked).toHaveLength(0);
});

/**
every combination of the axes' values, each a row's overrides
*/
const combinations = (): Fixture[] => {
  let rows: Fixture[] = [{}];
  for (const [field, values] of Object.entries(FIXTURES.axes)) {
    rows = rows.flatMap((row) =>
      values.map((value) => Object.fromEntries([...Object.entries(row), [field, value]])),
    );
  }
  return rows;
};
/**
the filter restated independently: a candidate takes tools, is open, fits in half of MEMSIZE and is tagged mlx
*/
const isPassing = (row: Fixture): boolean =>
  JSON.stringify(row).includes('if tools') &&
  row['gated'] === false &&
  JSON.stringify(row['safetensors']).includes('21474836480') &&
  JSON.stringify(row['tags']).includes('mlx');

test('the filter reads every combination, listed in two orders, the same way: candidates sorted, each passing every check', async () => {
  const rows: Fixture[] = [];
  const overs = Array.from({ length: COPIES }, () => combinations()).flat();
  for (const over of overs) {
    rows.push(Object.assign(over, { downloads: rows.length % SPREAD, id: `org/r${rows.length}` }));
  }
  routes.set('forward', json(rows));
  routes.set('backward', json(rows.toReversed()));
  const { argv, out } = await rig('orders');
  await survey(argv);
  const snapshot = await read(out);
  const candidates = parse(snapshot['candidates'], fixtureRowsShape);
  const ids = candidates.map(({ id }) => String(id));
  const expected = rows.filter((row) => isPassing(fixture(String(row['id']), row)));
  expect(ids.toSorted((left, right) => left.localeCompare(right))).toEqual(
    expected.map(({ id }) => String(id)).toSorted((left, right) => left.localeCompare(right)),
  );
  const downloads = candidates.map((candidate) => Number(candidate['downloads']));
  expect(downloads).toEqual(downloads.toSorted((left, right) => right - left));
  let total = ids.length;
  const counts = Object.values(parse(snapshot['rejected'], fixtureShape));
  for (const count of counts) {
    total += Number(count);
  }
  expect(total).toBe(rows.length);
});
