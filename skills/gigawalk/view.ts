// A target as it stands: its text files cut into `parts`, and each part, file and folder with its key and the looks that
// key has had, so what is open, and about what a round over it costs, are read from one place.
import { type Links, type Part, cut, digest, keyOf, link, sum } from './cut';
import { LIMIT } from './prompts';
import type { State } from './state';

const path = process.getBuiltinModule('node:path');

/**
a tracked file of the target: its mode in Git's index, and its bytes
*/
type Tracked = { bytes: Uint8Array; file: string; mode: string };
/**
what is looked at, a part, a file or a folder (its id its path and a slash), and the text files it is of
*/
type Target = { files: string[]; id: string; key: string; seen: number };
type View = {
  links: Map<string, Links>;
  parts: Map<string, Part>;
  // each file with no text to walk, and why
  skipped: string[];
  targets: Record<'files' | 'folders' | 'parts', Target[]>;
  texts: Map<string, string>;
};

// a target closes once its key has had two looks, each with a different question
const LOOKS = 2;
const SKIPS = new Map([
  ['120000', 'symlink'],
  ['160000', 'submodule'],
]);
// the parts whose need one agent says
const NEEDS = 100;
// dollars a token an agent reads, and the characters of one ⁅measured 2026-12-26 · claude's own cost on four probes⁆
const READ = 8e-6;
const CHARS = 3;
// dollars a round's agents came to, the text they read aside ⁅measured 2026-12-26 · /gigawalk's trial on skills/ab⁆
const A_PART = 0.065;
const A_FILE = 0.15;
const A_FOLDER = 0.2;
const A_BATCH = 0.2;
const A_MAKER = 1.5;

const isOpen = ({ seen }: Target): boolean => seen < LOOKS;
const openIn = (tier: readonly Target[]): Target[] => tier.filter((each) => isOpen(each));
const reading = (chars: number): number => (chars / CHARS) * READ;

/**
why a tracked file has no text to walk, when its name or mode says so
*/
const skipOf = ({ bytes, file, mode }: Tracked): string | undefined => {
  if (/(?:^|[./-])(?:lock|lockb|shrinkwrap)(?:\.(?:json|ya?ml))?$|(?:^|\/)go\.sum$/u.test(file)) {
    return 'lock file';
  }
  if (bytes.includes(0)) {
    return 'binary';
  }
  return SKIPS.get(mode) ?? (bytes.length === 0 ? 'empty' : undefined);
};
const readAll = (tracked: readonly Tracked[]): Pick<View, 'skipped' | 'texts'> => {
  const texts = new Map<string, string>();
  const skipped: string[] = [];
  for (const each of tracked) {
    const text = Buffer.from(each.bytes).toString();
    const isWhole = Buffer.compare(Buffer.from(text), each.bytes) === 0;
    const why = skipOf(each) ?? (isWhole ? undefined : 'not UTF-8');
    if (why === undefined) {
      texts.set(each.file, text);
    } else {
      skipped.push(`${each.file} (${why})`);
    }
  }
  return { skipped, texts };
};

/**
each folder `inner` is in, up to `folder`
*/
const upTo = (folder: string, inner: string): string[] => {
  const above = path.dirname(inner);
  return above === folder ? [above] : [above, ...upTo(folder, above)];
};
/**
the target `folder` of the files `tracked` in it, with the `looks` it has had
*/
const viewOf = (folder: string, tracked: readonly Tracked[], looks: State['looks']): View => {
  const { skipped, texts } = readAll(tracked);
  const paths = [...new Set([folder, ...texts.keys().flatMap((file) => upTo(folder, file))])];
  // `looks` holds the three kinds side by side
  const taken = new Set(
    Iterator.concat(
      texts.keys(),
      paths.map((each) => `${each}/`),
    ),
  );
  const cuts = [...texts].map(([file, text]) => cut(file, text, taken));
  const parts = cuts.flat();
  const links = link(parts);
  const targetOf = (id: string, files: string[], key: string): Target => {
    const look = looks[id];
    return { files, id, key, seen: look?.key === key ? look.seen : 0 };
  };
  const wholeOf = (id: string, files: string[]): Target =>
    targetOf(
      id,
      files,
      digest(files.map((file) => `${file}\0${texts.get(file) ?? ''}`).join('\0')),
    );
  const folders = paths.map((each) =>
    wholeOf(
      `${each}/`,
      texts
        .keys()
        .filter((file) => each === '.' || file.startsWith(`${each}/`))
        .toArray(),
    ),
  );
  return {
    links,
    parts: new Map(parts.map((part) => [part.id, part])),
    skipped,
    targets: {
      // a file of one part has its looks as that part, and a folder of one file as that file
      files: cuts.flatMap(([first, second]) =>
        first === undefined || second === undefined ? [] : [wholeOf(first.file, [first.file])],
      ),
      folders: folders.filter(({ files, id }) => files.length > 1 || id === `${folder}/`),
      parts: parts.map((part) => targetOf(part.id, [part.file], keyOf(part, links.get(part.id)))),
    },
    texts,
  };
};

/**
the parts of `view` whose need no one has said, by the hundred
*/
const unneeded = ({ parts }: View, needs: State['needs']): Part[][] => {
  const lacking = parts
    .values()
    .filter(({ id }) => needs[id] === undefined)
    .toArray();
  return Array.from({ length: Math.ceil(lacking.length / NEEDS) }, (_unused, index) =>
    lacking.slice(index * NEEDS, (index + 1) * NEEDS),
  );
};

/**
the dollars a round over what is open in `view` should come to, its maker's among them
*/
const estimate = (view: View, needs: State['needs']): number => {
  const { files, folders, parts } = view.targets;
  // an agent given no more than the limit reads the rest by its tools, as far as it needs
  const textIn = (names: readonly string[]): number =>
    reading(
      Math.min(
        LIMIT,
        sum(names, (file) => view.texts.get(file)?.length ?? 0),
      ),
    );
  return (
    A_MAKER +
    sum(
      unneeded(view, needs),
      (batch) => A_BATCH + textIn([...new Set(batch.map(({ file }) => file))]),
    ) +
    openIn(parts).length * A_PART +
    // its attacker reads it, then its defender
    sum(openIn(files), (each) => A_FILE + textIn(each.files) + textIn(each.files)) +
    sum(openIn(folders), (each) => A_FOLDER + textIn(each.files))
  );
};

export { type Target, type Tracked, type View, estimate, openIn, reading, unneeded, viewOf };
