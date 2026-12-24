// The recruiter's survey, spending no tokens: each query of the plan (survey.json) against the Hugging Face models API,
// every MLX repo it lists, its raw response kept with its sha256, then one deterministic filter to the repos worth a
// shortlist: tagged mlx, not gated, a chat template that takes tools, weights known and at most `fraction` of the host's
// memory (the rest is the KV cache, the walker and the machine's own work), and no ledger row at that revision.
import {
  type Infer,
  boolean,
  enums,
  float,
  int,
  list,
  object,
  optional,
  parse,
  refine,
  string,
  union,
  unknown,
} from 'verax';
import { nameOf } from '#shown';

// a plan's bounds: queries, rows a query, milliseconds a request, bytes a response (32 MiB)
const QUERIES = 8;
const ROWS = 100;
const TIMEOUT_MS = 30_000;
const BYTES = 33_554_432;
const EXPAND = [
  'cardData',
  'config',
  'downloads',
  'gated',
  'lastModified',
  'safetensors',
  'sha',
  'tags',
];
// a template that renders tools names them inside a Jinja tag: each stretch from a tag's opening to the next `}`, then the
// word sought in it, so a stretch is read twice however many openings it holds, where one expression reads on from each
// ⁅measured 2026-12-24 · 160 KiB of `{{` in one expression: 13.7 s⁆
const TAG = /\{[%\{][^\}]*/gv;
const TOOLS = /\btools\b/v;
// a fixed, generic client name: nothing about the owner reaches the API
const AGENT = 'model-survey/1';
// the candidates the summary lists before it cuts
const SHOWN = 10;
const GIB = 1_073_741_824;

const queryShape = object('Query', {
  author: optional(string()),
  search: optional(string()),
  sort: enums('Sort', ['downloads', 'trendingScore']),
});
const queriesShape = refine(
  list(queryShape),
  `1 to ${QUERIES} queries`,
  (queries) => queries.length > 0 && queries.length <= QUERIES,
);
const planShape = object('Plan', {
  fraction: refine(float(), 'a fraction in (0, 1]', (fraction) => fraction > 0 && fraction <= 1),
  limit: refine(int(), `1 to ${ROWS} rows`, (limit) => limit >= 1 && limit <= ROWS),
  queries: queriesShape,
});
// a card's licence is one id or several
const licenseShape = union([string(), list(string())]);
const rowShape = object({
  bytes: optional(float()),
  downloads: float(),
  gated: union([boolean(), string()]),
  id: string(),
  lastModified: string(),
  license: optional(licenseShape),
  licenseName: optional(string()),
  revision: string(),
  tags: list(string()),
  templates: list(string()),
});
const ledgerShape = object({ model: string(), revision: string() });
type Query = Infer<typeof queryShape>;
type Row = Infer<typeof rowShape>;
type Fetched = { query: Query; raw: Uint8Array; rows: Row[]; sha256: string; url: string };
type Candidate = {
  bytes: number;
  downloads: number;
  id: string;
  lastModified: string;
  license: string;
  queries: number[];
  revision: string;
};
type Snapshot = {
  candidates: Candidate[];
  fraction: number;
  limitBytes: number;
  memsize: number;
  queries: { query: Query; rows: number; sha256: string; url: string }[];
  rejected: Record<string, number>;
};
const fs = process.getBuiltinModule('node:fs/promises');

/**
`value` read down `keys`: undefined where a step is not an object, and for null
*/
const at = (value: unknown, ...keys: readonly string[]): unknown => {
  let inner = value;
  for (const key of keys) {
    inner = typeof inner === 'object' && inner !== null ? Reflect.get(inner, key) : undefined;
  }
  return inner ?? undefined;
};
/**
the chat templates a row's config carries, each as text: a template is a string, or a list of named ones
*/
const templatesOf = (raw: unknown): string[] =>
  [at(raw, 'config', 'chat_template_jinja'), at(raw, 'config', 'tokenizer_config', 'chat_template')]
    .filter((template) => template !== undefined)
    .map((template) => (typeof template === 'string' ? template : JSON.stringify(template)));
/**
one listed repo, only the fields the filter reads: the API's row is open-ended, so these are taken, then checked
*/
const rowOf = (raw: unknown): Row =>
  parse(
    {
      bytes: at(raw, 'safetensors', 'totalFileSize'),
      downloads: at(raw, 'downloads'),
      gated: at(raw, 'gated'),
      id: at(raw, 'id'),
      lastModified: at(raw, 'lastModified'),
      license: at(raw, 'cardData', 'license'),
      licenseName: at(raw, 'cardData', 'license_name'),
      revision: at(raw, 'sha'),
      tags: at(raw, 'tags'),
      templates: templatesOf(raw),
    },
    rowShape,
  );
const urlOf = (api: string, { author, search, sort }: Query, limit: number): string => {
  const parameters = new URLSearchParams({
    direction: '-1',
    filter: 'mlx',
    limit: String(limit),
    sort,
  });
  const named = Object.entries({ author, search });
  for (const [key, value] of named) {
    if (value !== undefined) {
      parameters.set(key, value);
    }
  }
  for (const field of EXPAND) {
    parameters.append('expand[]', field);
  }
  return `${api}/api/models?${parameters.toString()}`;
};
const sha256 = (data: Uint8Array): string => {
  const hasher = new Bun.CryptoHasher('sha256');
  return hasher.update(data).digest('hex');
};
/**
one query's response, refused on an HTTP error, past its time, its bytes or its rows
*/
const fetched = async (api: string, query: Query, limit: number): Promise<Fetched> => {
  const url = urlOf(api, query, limit);
  const response = await fetch(url, {
    headers: { 'User-Agent': AGENT },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const raw = await response.bytes();
  if (!response.ok || raw.length > BYTES) {
    throw new Error(
      `${url}: ${response.ok ? `${raw.length} bytes, over ${BYTES}` : `HTTP ${response.status}`}`,
    );
  }
  const decoder = new TextDecoder();
  const rowsShape = refine(
    list(unknown()),
    `at most ${limit} rows`,
    (rows) => rows.length <= limit,
  );
  const listed = parse(JSON.parse(decoder.decode(raw)), rowsShape);
  return { query, raw, rows: listed.map((row) => rowOf(row)), sha256: sha256(raw), url };
};
/**
whether `template` renders tools
*/
const isTooled = (template: string): boolean =>
  template.matchAll(TAG).some(([tag]) => TOOLS.test(tag));
/**
why `row` is no candidate, the first reason in alphabetical order, or undefined when it is one
*/
const reasonOf = (row: Row, limitBytes: number, known: ReadonlySet<string>): string | undefined =>
  (
    [
      ['gated', row.gated !== false],
      ['in the ledger', known.has(`${row.id}@${row.revision}`)],
      ['no chat template', row.templates.length === 0],
      ['no tool calling', row.templates.every((template) => !isTooled(template))],
      ['not tagged mlx', !row.tags.includes('mlx')],
      ['over the memory limit', (row.bytes ?? 0) > limitBytes],
      ['weights unknown', row.bytes === undefined],
    ] as const
  ).find(([, isOut]) => isOut)?.[0];
const candidateOf = (
  { bytes = 0, downloads, id, lastModified, license = 'unknown', licenseName, revision }: Row,
  queries: number[],
): Candidate => ({
  bytes,
  downloads,
  id,
  lastModified,
  license: [[license].flat().join(', '), licenseName]
    .filter((part) => part !== undefined)
    .join(' · '),
  queries,
  revision,
});
/**
every repo the queries listed, once, with the queries that listed it
*/
const reposOf = (
  responses: readonly Fetched[],
): Map<string, { queries: Set<number>; row: Row }> => {
  const repos = new Map<string, { queries: Set<number>; row: Row }>();
  for (const [query, { rows }] of responses.entries()) {
    for (const row of rows) {
      const listed = repos.get(row.id) ?? { queries: new Set<number>(), row };
      listed.queries.add(query);
      repos.set(row.id, listed);
    }
  }
  return repos;
};
/**
every repo filtered: the candidates by downloads then id, the rest counted by reason
*/
const filtered = (
  responses: readonly Fetched[],
  limitBytes: number,
  known: ReadonlySet<string>,
): Pick<Snapshot, 'candidates' | 'rejected'> => {
  const repos = reposOf(responses)
    .values()
    .map(({ queries, row }) => ({ queries, reason: reasonOf(row, limitBytes, known), row }))
    .toArray();
  const rejected = Map.groupBy(
    repos.filter(({ reason }) => reason !== undefined),
    ({ reason }) => String(reason),
  );
  return {
    candidates: repos
      .filter(({ reason }) => reason === undefined)
      .map(({ queries, row }) => candidateOf(row, [...queries]))
      .toSorted(
        (left, right) => right.downloads - left.downloads || left.id.localeCompare(right.id),
      ),
    rejected: Object.fromEntries(
      rejected
        .entries()
        .map(([reason, rows]) => [reason, rows.length] as const)
        .toArray()
        .toSorted(([left], [right]) => left.localeCompare(right)),
    ),
  };
};
/**
the model@revision pairs the ledger holds, from its JSONL text
*/
const knownOf = (text: string): Set<string> =>
  new Set(
    text
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => {
        const row: unknown = JSON.parse(line);
        const { model, revision } = parse(
          { model: at(row, 'model'), revision: at(row, 'revision') },
          ledgerShape,
        );
        return `${model}@${revision}`;
      }),
  );
/**
the snapshot's raw responses and snapshot.json, written beside `out`, then renamed onto it whole
*/
const write = async (
  out: string,
  responses: readonly Fetched[],
  snapshot: Snapshot,
): Promise<void> => {
  const part = `${out}.part`;
  await fs.rm(part, { force: true, recursive: true });
  await Promise.all(
    responses.map(async ({ raw }, index) => Bun.write(`${part}/raw/${index}.json`, raw)),
  );
  await Bun.write(`${part}/snapshot.json`, `${JSON.stringify(snapshot, undefined, 2)}\n`);
  await fs.rename(part, out);
};
const gib = (bytes: number): string => `${(bytes / GIB).toFixed(1)} GiB`;
/**
the summary an agent reads: counts first, the top candidates, the cut and where the rest is
*/
const summaryOf = ({ candidates, limitBytes, rejected }: Snapshot, out: string): string => {
  let rejects = 0;
  for (const count of Object.values(rejected)) {
    rejects += count;
  }
  return [
    `survey: ${candidates.length} candidates · ${rejects} rejected · weights ≤ ${gib(limitBytes)}`,
    ...candidates
      .slice(0, SHOWN)
      .map(({ bytes, id, license }) => `${nameOf(id)} · ${gib(bytes)} · ${nameOf(license)}`),
    ...(candidates.length > SHOWN ? [`… ${candidates.length - SHOWN} more`] : []),
    nameOf(`${out}/snapshot.json`),
  ].join('\n');
};
/**
every query's response, at once; any that failed fail the survey together, each named
*/
const fetchedAll = async (
  api: string,
  queries: readonly Query[],
  limit: number,
): Promise<Fetched[]> => {
  const settled = await Promise.allSettled(
    queries.map(async (query) => fetched(api, query, limit)),
  );
  const failures = settled.flatMap((result) =>
    result.status === 'rejected' ? [String(result.reason)] : [],
  );
  if (failures.length > 0) {
    throw new Error(failures.join('\n'));
  }
  return settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
};
const argvShape = object({
  api: string(),
  ledger: string(),
  memsize: refine(string(), 'a byte count', (memsize) => /^[1-9]\d*$/v.test(memsize)),
  out: string(),
  plan: string(),
});
/**
`survey.ts`'s run: `--plan` against `--api`, filtered by `--ledger` and the host's `--memsize`, into `--out`; its summary
*/
const survey = async (argv: readonly string[]): Promise<string> => {
  const option = { type: 'string' } as const;
  const { values } = process.getBuiltinModule('node:util').parseArgs({
    args: [...argv],
    options: { api: option, ledger: option, memsize: option, out: option, plan: option },
  });
  const { api, ledger, memsize, out, plan } = parse(values, argvShape);
  const { fraction, limit, queries } = parse(await Bun.file(plan).json(), planShape);
  const responses = await fetchedAll(api, queries, limit);
  const limitBytes = Math.floor(Number(memsize) * fraction);
  const { candidates, rejected } = filtered(
    responses,
    limitBytes,
    knownOf(await Bun.file(ledger).text()),
  );
  const snapshot: Snapshot = {
    candidates,
    fraction,
    limitBytes,
    memsize: Number(memsize),
    queries: responses.map(({ query, rows, url, ...rest }) => ({
      query,
      rows: rows.length,
      sha256: rest.sha256,
      url,
    })),
    rejected,
  };
  await write(out, responses, snapshot);
  return summaryOf(snapshot, out);
};

export { survey };
