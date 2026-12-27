// plainOf(bytes, kind): an answer's bytes as plain text, no line of it wider than WIDTH: a page or an XML file without its
// tags, the strings of a JSON answer, a plain text as it is. It throws why, where there is no text in them.
const HEAD = 2048;
const WIDTH = 100;
const HEX = 16;
const LAST_POINT = 0x10_ff_ff;

// the charsets the sources are in, by the names they give them
const CHARSETS: Record<string, 'utf8' | 'windows-1252'> = {
  'ascii': 'utf8',
  'iso-8859-1': 'windows-1252',
  'us-ascii': 'utf8',
  'utf8': 'utf8',
  'windows-1252': 'windows-1252',
};
const ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  gt: '>',
  hellip: '…',
  ldquo: '“',
  lsquo: '‘',
  lt: '<',
  mdash: '—',
  nbsp: ' ',
  ndash: '–',
  quot: '"',
  rdquo: '”',
  rsquo: '’',
};
// a letter that bears each accent
const ACCENTS: Record<string, string> = {
  acute: 'á',
  cedil: 'ç',
  circ: 'â',
  grave: 'à',
  ring: 'å',
  tilde: 'ã',
  uml: 'ä',
};
const ENTITY =
  /&(?:#x(?<hex>[\da-f]+)|#(?<number>\d+)|(?<letter>[a-z])(?<accent>acute|cedil|circ|grave|ring|tilde|uml)|(?<name>\w+));/iu;

/**
an entity's character; one not known here stays as written
*/
const characterOf = (entity: string): string => {
  const { accent = '', hex, letter = '', name = '', number } = ENTITY.exec(entity)?.groups ?? {};
  const mark = ACCENTS[accent.toLowerCase()]?.normalize('NFD').slice(1);
  if (mark !== undefined) {
    return `${letter}${mark}`.normalize('NFC');
  }
  const point = hex === undefined ? Number(number) : Number.parseInt(hex, HEX);
  return point <= LAST_POINT ? String.fromCodePoint(point) : (ENTITIES[name] ?? entity);
};
/**
a page's text without scripts, styles, ebible.org's notes and Gutenberg's page numbers, each block on its own line
*/
const untagged = (page: string): string =>
  page
    .replaceAll(
      /<!--[^]*?-->|<(?<tag>script|style)\b[^]*?<\/\k<tag>>|<(?<aside>a|span)\b[^>]*class="(?:notemark|pagenum)"[^]*?<\/\k<aside>>/giu,
      '',
    )
    .replaceAll(
      /<\/?(?:article|blockquote|br|dd|div|dt|h\d|hr|l|lb|li|p|pre|section|td|title|tr)\b[^>]*>/giu,
      '\n',
    )
    .replaceAll(/<[!/?a-z][^>]*>/giu, '')
    .replaceAll(/&#?\w+;/gu, (entity) => characterOf(entity));

const stringsIn = (value: unknown): string[] => {
  if (typeof value === 'string') {
    return [value];
  }
  return typeof value === 'object' && value !== null
    ? Object.values(value).flatMap((each) => stringsIn(each))
    : [];
};

const LONG = new RegExp(`[^\\n]{1,${WIDTH}}(?:\\s+|$)|\\S+\\s*`, 'gu');
/**
long lines broken between words, line ends as here, no run of empty lines
*/
const tidied = (text: string): string =>
  text
    .split(/\r\n?|\n/u)
    .flatMap((line) => (line.length > WIDTH ? (line.match(LONG) ?? []) : [line]))
    .map((line) => line.trimEnd())
    .join('\n')
    .replaceAll(/\n{3,}/gu, '\n\n');

/**
the decoder for the charset the answer names, in its header or its own first lines
*/
const decoderOf = (head: string, kind: string): TextDecoder => {
  const { name = 'utf8' } =
    /(?:charset|encoding)=["']?(?<name>[\w-]+)/iu.exec(`${kind} ${head}`)?.groups ?? {};
  const charset = CHARSETS[name.toLowerCase().replace('utf-', 'utf')];
  if (charset === undefined) {
    throw new Error(`in the charset ${name}, which is not read here`);
  }
  return new TextDecoder(charset);
};

const plainOf = (bytes: Uint8Array, kind: string): string => {
  const head = decoderOf('', '').decode(bytes.subarray(0, HEAD));
  if (head.startsWith('%PDF-')) {
    throw new Error('a PDF, whose text `mise run fetch-pdf <address>` prints');
  }
  if (head.includes('\0')) {
    throw new Error(`no text but ${kind}`);
  }
  const text = decoderOf(head, kind).decode(bytes);
  if (kind.includes('json')) {
    const strings = stringsIn(JSON.parse(text));
    return tidied(untagged(strings.join('\n')));
  }
  return tidied(/^\s*</u.test(text) ? untagged(text) : text);
};

export { plainOf };
