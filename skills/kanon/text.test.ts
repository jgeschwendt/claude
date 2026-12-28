// text.ts's way from a source to its passage, against a server here that stands in for every host: `fetch` is led to it,
// so no test reaches the network. run is called in-process, its argv and io, so coverage reaches it; text.ts, the entry,
// runs as a user runs it.
import { afterAll, expect, spyOn, test } from 'bun:test';
import { type Io, run } from './passage';

const fs = process.getBuiltinModule('node:fs');
const os = process.getBuiltinModule('node:os');
const root = fs.realpathSync(fs.mkdtempSync(`${os.tmpdir()}/kanon-`));

const FEW_BYTES = 9000;
const SHORT_MS = 1000;
const REFUSED = 403;
const html = { 'content-type': 'text/html' };
const json = { 'content-type': 'application/json' };
const PAGE = `<!doctype html><head><meta charset="utf-8"><style>p { quote: none }</style></head><!-- The oath -->
<p><b>1</b> The o&#97;th &amp; the <a href="#1" class="notemark">†<span class="popup">a note</span></a><span class="pagenum"><a id="Page_vi">[Pg vi]</a></span><i>br&eacute;ak</i>&hellip;<br>was k&#x65;pt&mdash;&odd; &#99999999;</p><script>"the oath"</script>`;
const LINE = 'a word and one more';

/**
what each address answers: a text, or a response where its head matters
*/
const ANSWERS: Record<string, () => Response | string> = {
  'archive.org/download/scan/scan_djvu.txt': () => 'the scan-\r\nned line\rand more',
  'far.test/big': () => 'x'.repeat(FEW_BYTES + 1),
  'far.test/file.pdf': () => '%PDF-1.7',
  'far.test/file.zip': () =>
    new Response('PK\0\0', { headers: { 'content-type': 'application/zip' } }),
  'far.test/greek': () =>
    new Response('x', { headers: { 'content-type': 'text/plain; charset=iso-8859-7' } }),
  'far.test/latin': () =>
    new Response(Buffer.from('café', 'latin1'), {
      headers: { 'content-type': 'text/plain; charset=ISO-8859-1' },
    }),
  'far.test/long': () => `${LINE} `.repeat(FEW_BYTES / LINE.length / 2),
  'far.test/one': () => 'nothing of it',
  'far.test/page': () => new Response(PAGE, { headers: html }),
  'far.test/refused': () => new Response('no', { status: REFUSED }),
  'far.test/signs': () => 'before ॥੪॥\n੩੧॥ after',
  'far.test/two': () => 'the words here\nand the words there',
  'suttacentral.net/api/bilarasuttas/mn1/sujato': () =>
    new Response('{ "count": 1, "none": null, "text": ["So I have ", "heard."] }', {
      headers: json,
    }),
  'www.gutenberg.org/cache/epub/7/pg7.txt': () =>
    ['one', 'two', '  three four,', '', '', '', "  'five' six", 'seven', 'eight', ''].join('\n'),
  'www.sefaria.org/api/v3/texts/Peah.1.1?version=english': () =>
    Response.json({ versions: [{ text: '<b>These</b> are the things' }] }),
};
const requests: Headers[] = [];
const server = Bun.serve({
  fetch: async (request) => {
    requests.push(new Headers(request.headers));
    const { pathname, search } = new URL(request.url);
    if (pathname === '/far.test/never') {
      // the client's own limit ends it
      await new Promise((resolve) => {
        request.signal.addEventListener('abort', resolve);
      });
    }
    const answer = ANSWERS[`${pathname.slice(1)}${search}`]?.() ?? '';
    return typeof answer === 'string' ? new Response(answer) : answer;
  },
  hostname: '127.0.0.1',
  port: 0,
});
const direct = fetch;
const led = spyOn(globalThis, 'fetch').mockImplementation(
  Object.assign(
    async (input: Request | URL | string, init?: RequestInit) => {
      const { host, pathname, search } = new URL(input instanceof Request ? input.url : input);
      return direct(`${server.url.href}${host}${pathname}${search}`, init);
    },
    { preconnect: direct.preconnect },
  ),
);
afterAll(async () => {
  led.mockRestore();
  await server.stop(true);
  fs.rmSync(root, { recursive: true });
});

const source = (find: string, address: string, quote?: string): Record<string, unknown> => ({
  account: 'told',
  checked: 'opened',
  find,
  place: 'Book 1',
  quote,
  source: address,
  work: 'A Work',
});
const corpus = `${root}/texts`;
await Bun.write(
  `${corpus}/long-work/one.json`,
  JSON.stringify({
    one: [
      {
        ...source('book', 'https://www.gutenberg.org/ebooks/7', '“Four five” — Six'),
        author: 'An Author',
        date: '1900',
      },
      source('scan', 'https://archive.org/details/scan', 'the scanned line'),
      source('law', 'https://www.sefaria.org/Peah.1.1', 'these are'),
      source('sutta', 'https://suttacentral.net/mn1/en/sujato', 'I have heard'),
      source('page', 'http://far.test/page', 'oath & the break … was kept'),
      source('latin', 'https://far.test/latin', 'cafe'),
      source('signs', 'https://far.test/signs', '॥੪॥੩੧॥'),
      source('long', 'https://far.test/long', 'more a word'),
      source('pair', 'https://far.test/one ; https://far.test/two (the second)', 'The words'),
    ],
  }),
);
await Bun.write(
  `${corpus}/searched.json`,
  JSON.stringify({
    two: [
      source('big', 'https://far.test/big', 'x'),
      source('greek', 'https://far.test/greek', 'x'),
      source('lost', 'https://far.test/one', 'another text'),
      source('mute', 'https://far.test/one'),
      source('never', 'https://far.test/never', 'x'),
      source('pdf', 'https://far.test/file.pdf', 'x'),
      source('refused', 'https://far.test/refused', 'x'),
      source('zip', 'https://far.test/file.zip', 'x'),
      { ...source('hearsay', 'https://far.test/one', 'x'), checked: 'recalled' },
      { ...source('homeless', ''), source: undefined },
      { ...source('many', 'https://far.test/one', 'nothing'), place: 'Book 1' },
      { ...source('many', 'https://far.test/one', 'of it'), place: 'Book 12' },
      { ...source('many', 'https://far.test/one', 'it'), place: 'Book 2' },
    ],
  }),
);

type Ran = { code: number; stderr: string; stdout: string };
const cached = { XDG_CACHE_HOME: `${root}/cache` };
const text = async (argv: string[], more: Partial<Io> = {}): Promise<Ran> => {
  const ran = { code: 0, stderr: '', stdout: '' };
  ran.code = await run(argv, {
    corpus,
    env: cached,
    stderr: (each) => {
      ran.stderr += each;
    },
    stdout: (each) => {
      ran.stdout += each;
    },
    ...more,
  });
  return ran;
};
/**
the lines of a passage below its address, which ends at the first empty line
*/
const shown = async (argv: string[]): Promise<string> => {
  const { stderr, stdout } = await text(argv);
  return stderr + stdout.split('\n\n').slice(1).join('\n\n');
};

test('the passage, its quote marked, with the lines asked for about it and where they are', async () => {
  const { code, stderr, stdout } = await text(['book', '--around', '1']);
  const [path = ''] = /\S+\.txt(?=:)/u.exec(stdout) ?? [];
  expect({ code, stderr, stdout }).toEqual({
    code: 0,
    stderr: '',
    stdout: `A Work, An Author, 1900 · Book 1\nhttps://www.gutenberg.org/cache/epub/7/pg7.txt\n${path}:2-6\n\ntwo\n  three >>>four,\n\n  'five' six<<<\nseven\n`,
  });
  expect(path).toStartWith(`${root}/cache/kanon/www.gutenberg.org-`);
  expect(await shown(['book'])).toStartWith('one\ntwo\n');
});

test('--whole prints the path of the text alone; it is fetched once, with nothing of the machine', async () => {
  const before = requests.length;
  const { stdout } = await text(['mute', '--whole']);
  expect(await text(['mute', '--whole'])).toEqual({ code: 0, stderr: '', stdout });
  expect(requests.length - before).toBe(1);
  expect(await Bun.file(stdout.trim()).text()).toBe('nothing of it');
  expect(requests.at(-1)?.toJSON()).toEqual({
    'accept': '*/*',
    'accept-encoding': 'gzip, deflate, br, zstd',
    'connection': 'keep-alive',
    'host': server.url.host,
    'user-agent': 'Mozilla/5.0 (compatible; text-reader)',
  });
  // written beside and renamed: no part is left
  const left = fs.readdirSync(`${root}/cache/kanon`).filter((name) => !name.endsWith('.txt'));
  expect(left).toEqual([]);
});

test('each kind of text: a page, a scan, JSON, another charset, signs, several addresses', async () => {
  expect(await shown(['page'])).toBe(
    '\n\n1 The >>>oath & the bréak…\nwas kept<<<—&odd; &#99999999;\n\n',
  );
  expect(await shown(['scan'])).toBe('>>>the scan-\nned line<<<\nand more\n');
  expect(await shown(['law'])).toBe('>>>These are<<< the things\n');
  expect(await shown(['sutta'])).toBe('So >>>I have\nheard<<<.\n');
  expect(await shown(['latin'])).toBe('>>>café<<<\n');
  expect(await shown(['signs'])).toBe('before ॥>>>੪॥\n੩੧<<<॥ after\n');
  const { stdout } = await text(['pair']);
  expect(stdout).toContain('https://far.test/two\n');
  expect(stdout).toContain(
    'these words stand 2 times, this is the first\n\n>>>the words<<< here\n',
  );
});

test('no line is wide', async () => {
  const { stdout } = await text(['long', '--whole']);
  const long = await Bun.file(stdout.trim()).text();
  expect(long).toMatch(/^(?:.{80,100}\n)+.{1,100}\n?$/u);
});

test('a source with several places is asked for by one', async () => {
  const several = 'text: many has several places, --place names one: Book 1 | Book 12 | Book 2\n';
  expect(await shown(['many'])).toBe(several);
  expect(await shown(['many', '--place', '1'])).toBe(several);
  expect(await shown(['many', '--place', 'Book 1'])).toBe('>>>nothing<<< of it\n');
  expect(await shown(['many', '--place', '12'])).toBe('nothing >>>of it<<<\n');
  expect(await shown(['many', '--place', '3'])).toBe(
    'text: many has no place 3: Book 1 | Book 12 | Book 2\n',
  );
});

test.each([
  [['none'], 'no source none'],
  [[], 'usage: text.ts <find id> [--place <text>] [--around <lines>] [--whole]'],
  [['book', '--around', 'x'], 'usage: '],
  [['book', '--wide'], "Unknown option '--wide'"],
  [['hearsay'], 'hearsay was only read about, not read: it has no text to open'],
  [['homeless', '--whole'], 'homeless was only read about'],
  [['mute'], 'no quote is kept to look for; --whole gives the path of the text'],
  [['lost'], 'the quote is not in the text; --whole gives its path'],
  [['refused'], 'https://far.test/refused: refused with 403'],
  [['big'], `https://far.test/big: over ${FEW_BYTES} bytes`],
  [['never'], 'https://far.test/never: TimeoutError: The operation timed out.'],
  [['pdf'], 'https://far.test/file.pdf: a PDF, whose text `mise run fetch-pdf <address>` prints'],
  [['zip'], 'https://far.test/file.zip: no text but application/zip'],
  [['greek'], 'https://far.test/greek: in the charset iso-8859-7, which is not read here'],
])('%j fails with one line, and keeps nothing', async (argv, why) => {
  const limits = { bytes: FEW_BYTES, ms: SHORT_MS };
  const cache = `${root}/none-${argv.join('')}`;
  const { code, stderr, stdout } = await text(argv, { env: { XDG_CACHE_HOME: cache }, limits });
  expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
  expect(stderr).toStartWith(`text: ${why}`);
  expect(stderr.trim().split('\n')).toHaveLength(1);
  expect(fs.existsSync(`${cache}/kanon`) && argv[0] !== 'lost').toBe(false);
});

test('without XDG_CACHE_HOME the cache is in HOME', async () => {
  const { stdout } = await text(['latin', '--whole'], { env: { HOME: root } });
  expect(stdout).toStartWith(`${root}/.cache/kanon/far.test-`);
});

test('text.ts reads the corpus beside it', async () => {
  const entry = Bun.spawn([process.execPath, `${import.meta.dir}/text.ts`, 'no-such-find'], {
    env: { HOME: root },
    stderr: 'pipe',
  });
  expect(await entry.stderr.text()).toBe('text: no source no-such-find\n');
  expect(await entry.exited).toBe(1);
});
