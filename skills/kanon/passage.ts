// run(argv, io): the way from a source in docs/texts down to its text. It fetches the text once, keeps it as
// plain text in the cache, whole or not at all, and prints the lines around the quote. The cache holds one file for each
// address in docs/texts at most. Resolves 0, or 1 with one line on stderr that says what failed.
import { type Infer, list, optional, parse, record, string } from 'verax';
import { loose } from '#loose';
import { plainOf } from './plain';
import { type Marked, mark } from './quote';

/**
what a run reads of its process: `corpus` the directory of the texts' files, the environment (XDG_CACHE_HOME or HOME the cache),
where its two streams go, and what one text may take in bytes and milliseconds
*/
type Io = {
  corpus: string;
  env: Record<string, string | undefined>;
  limits?: { bytes: number; ms: number };
  stderr: (text: string) => void;
  stdout: (text: string) => void;
};
type Kept = { path: string; text: string; url: string };

const fs = process.getBuiltinModule('node:fs');
const { parseArgs } = process.getBuiltinModule('node:util');

const sourceShape = loose('source', {
  author: optional(string()),
  checked: string(),
  date: optional(string()),
  find: string(),
  place: string(),
  quote: optional(string()),
  source: optional(string()),
  work: string(),
});
type Source = Infer<typeof sourceShape>;
const corpusShape = record(list(sourceShape));

const MAX_BYTES = 33_554_432;
const MAX_MS = 60_000;
const LIMITS = { bytes: MAX_BYTES, ms: MAX_MS };
const NAME = 16;
const OPTIONS = {
  around: { default: '15', type: 'string' },
  place: { default: '', type: 'string' },
  whole: { default: false, type: 'boolean' },
} as const;
const USAGE = 'usage: text.ts <find id> [--place <text>] [--around <lines>] [--whole]';

// an address that is a cover or a page a script draws, and where its text is
const TEXTS: [RegExp, (id: string, by: string) => string][] = [
  [
    /^https:\/\/www\.gutenberg\.org\/ebooks\/(?<id>\d+)$/u,
    (id): string => `https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`,
  ],
  [
    /^https:\/\/archive\.org\/(?:details|download)\/(?<id>[^/]+)$/u,
    (id): string => `https://archive.org/download/${id}/${id}_djvu.txt`,
  ],
  [
    /^https:\/\/www\.sefaria\.org\/(?<id>[^/]+)$/u,
    (id): string => `https://www.sefaria.org/api/v3/texts/${id}?version=english`,
  ],
  [
    /^https:\/\/suttacentral\.net\/(?<id>[^/]+)\/en\/(?<by>[^/]+)$/u,
    (id, by): string => `https://suttacentral.net/api/bilarasuttas/${id}/${by}`,
  ],
];
/**
the addresses of a source's texts: it may name several, and say more after one
*/
const textsOf = ({ source = '' }: Source): string[] =>
  source
    .matchAll(/https?:\/\/[^\s;]+/gu)
    .map(([address]) => {
      const [pattern, to] = TEXTS.find(([each]) => each.test(address)) ?? [];
      const { by = '', id = '' } = pattern?.exec(address)?.groups ?? {};
      return to?.(id, by) ?? address;
    })
    .toArray();

const messageOf = (error: unknown): string =>
  Error.isError(error) ? error.message : String(error);

/**
all of a body, or none where it is over `max`
*/
const bytesOf = async (body: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array> => {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.length;
    if (size > max) {
      throw new Error(`over ${max} bytes`);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};
/**
fetches a text into the file at `path`: written beside, then renamed
*/
const write = async (path: string, url: string, { bytes, ms }: typeof LIMITS): Promise<void> => {
  // nothing of the machine or its owner goes out: a generic name, no cookie, no referrer
  const { body, headers, ok, status } = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; text-reader)' },
    signal: AbortSignal.timeout(ms),
  });
  if (!ok || body === null) {
    throw new Error(`refused with ${status}`);
  }
  const text = plainOf(await bytesOf(body, bytes), headers.get('content-type') ?? '');
  await Bun.write(`${path}.${process.pid}`, text);
  fs.renameSync(`${path}.${process.pid}`, path);
};
/**
a text from the cache, fetched into it the first time
*/
const keep = async (url: string, { env, limits = LIMITS }: Io): Promise<Kept> => {
  const { HOME = '', XDG_CACHE_HOME = `${HOME}/.cache` } = env;
  const { hostname } = new URL(url);
  const hasher = new Bun.CryptoHasher('sha256');
  const name = hasher.update(url).digest('hex').slice(0, NAME);
  const path = `${XDG_CACHE_HOME}/kanon/${hostname}-${name}.txt`;
  if (!fs.existsSync(path)) {
    try {
      await write(path, url, limits);
    } catch (error) {
      throw new Error(`${url}: ${messageOf(error)}`, { cause: error });
    }
  }
  return { path, text: await Bun.file(path).text(), url };
};
/**
the first of a source's texts that holds its quote
*/
const search = async (urls: string[], quote: string, io: Io): Promise<Kept & Marked> => {
  const [url, ...rest] = urls;
  if (url === undefined) {
    throw new Error('the quote is not in the text; --whole gives its path');
  }
  const kept = await keep(url, io);
  const marked = mark(kept.text, quote);
  return marked === undefined ? search(rest, quote, io) : { ...kept, ...marked };
};

const pick = (sources: Source[], find: string, place: string): Source => {
  const same = sources.filter((source) => source.find === find);
  // a place named whole is the one, though another holds its words too
  const exact = same.filter((source) => source.place === place);
  const near = exact.length > 0 ? exact : same.filter((source) => source.place.includes(place));
  const [only] = near;
  if (only === undefined || near.length > 1) {
    const places = same.map((source) => source.place).join(' | ');
    const how = near.length > 1 ? 'several places, --place names one' : `no place ${place}`;
    throw new Error(same.length > 0 ? `${find} has ${how}: ${places}` : `no source ${find}`);
  }
  return only;
};
const passage = async (source: Source, around: number, io: Io): Promise<string> => {
  const { author, date, place, quote, work } = source;
  if (quote === undefined) {
    throw new Error('no quote is kept to look for; --whole gives the path of the text');
  }
  const { count, from, lines, path, to, url } = await search(textsOf(source), quote, io);
  const top = Math.max(0, from - around);
  const shown = lines.slice(top, to + around + 1);
  const times = count > 1 ? ` · these words stand ${count} times, this is the first` : '';
  return [
    `${[work, author, date].filter((each) => each !== undefined).join(', ')} · ${place}`,
    url,
    `${path}:${top + 1}-${top + shown.length}${times}`,
    '',
    ...shown,
    '',
  ].join('\n');
};

/**
the source asked for, and the address of its text, or the first of them
*/
const sourceOf = async (find: string, place: string, io: Io): Promise<[Source, string]> => {
  const glob = new Bun.Glob('**/*.json');
  const paths = glob.scan({ absolute: true, cwd: io.corpus });
  const sources = await Array.fromAsync(paths, async (path) =>
    Object.values(parse(await Bun.file(path).json(), corpusShape)).flat(),
  );
  const source = pick(sources.flat(), find, place);
  const [first] = source.checked === 'recalled' ? [] : textsOf(source);
  if (first === undefined) {
    throw new Error(`${find} was only read about, not read: it has no text to open`);
  }
  return [source, first];
};
const answer = async (argv: string[], io: Io): Promise<string> => {
  const parsed = parseArgs({ allowPositionals: true, args: argv, options: OPTIONS });
  const { around, place, whole } = parsed.values;
  const [find, ...extra] = parsed.positionals;
  if (find === undefined || extra.length > 0 || !/^\d{1,4}$/u.test(around)) {
    throw new Error(USAGE);
  }
  const [source, first] = await sourceOf(find, place, io);
  if (!whole) {
    return passage(source, Number(around), io);
  }
  const { path } = await keep(first, io);
  return `${path}\n`;
};

const run = async (argv: string[], io: Io): Promise<number> => {
  try {
    io.stdout(await answer(argv, io));
    return 0;
  } catch (error) {
    io.stderr(`text: ${messageOf(error)}\n`);
    return 1;
  }
};

export { type Io, run };
