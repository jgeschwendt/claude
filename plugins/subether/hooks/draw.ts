/**
An atlas as text: source files by folder, each with what it says it is, in a bounded number of bytes
*/

/**
one source file: its folder from the root, '.' for the root's own, and what it says it is, '' for nothing
*/
type Row = { folder: string; name: string; said: string };

/**
how much is drawn: the longest description, and the deepest folder drawn as itself
*/
type Bounds = { depth: number; width: number };

/**
the most bytes an atlas takes
*/
const LIMIT = 9000;
/**
the longest a description runs
*/
const WIDE = 220;
/**
the shortest it is cut to, before folders fold
*/
const NARROW = 40;
/**
how much narrower each try is
*/
const STEP = 5;

const depthOf = ({ folder }: Row): number => (folder === '.' ? 0 : folder.split('/').length);

/**
One folder's lines: the files that say what they are, those that do not on one line, and a count of those folded into it
*/
const section = (folder: string, rows: readonly Row[], { depth, width }: Bounds): string[] => {
  const own = rows.filter((row) => depthOf(row) <= depth);
  const bare = own.filter(({ said }) => said === '').map(({ name }) => name);
  const lines = own
    .filter(({ said }) => said !== '')
    .map(({ name, said }) => {
      const text = said.length > width ? `${said.slice(0, width - 1).trimEnd()}…` : said;
      return `  ${name} — ${text}`;
    });
  const below = rows.length - own.length;
  return [
    `${folder}/`,
    ...lines,
    bare.length > 0 && `  ${bare.join(' ')}`,
    below > 0 && `  … ${below} more in folders below`,
  ].filter((line) => typeof line === 'string');
};

/**
The rows as text within `bounds`, each folder below their depth a count on its ancestor there
*/
const draw = (rows: readonly Row[], bounds: Bounds): string => {
  const folders = new Map<string, Row[]>();
  for (const row of rows) {
    const at = bounds.depth === 0 ? '.' : row.folder.split('/').slice(0, bounds.depth).join('/');
    folders.set(at, [...(folders.get(at) ?? []), row]);
  }
  const saying = rows.filter(({ said }) => said !== '').length;
  return [
    `${rows.length} source files · ${saying} say what they are`,
    ...[...folders].flatMap(([folder, held]) => section(folder, held, bounds)),
  ].join('\n');
};

/**
The rows within `LIMIT` bytes: descriptions at the widest that fits, then the deepest folders folded, at the end to one count
*/
const fit = (rows: readonly Row[]): string => {
  const encoder = new TextEncoder();
  let bounds = { depth: Math.max(...rows.map((row) => depthOf(row))), width: WIDE };
  let text = draw(rows, bounds);
  while (encoder.encode(text).length > LIMIT && bounds.depth > 0) {
    bounds =
      bounds.width > NARROW
        ? { ...bounds, width: bounds.width - STEP }
        : { ...bounds, depth: bounds.depth - 1 };
    text = draw(rows, bounds);
  }
  return text;
};

export { type Row, fit };
