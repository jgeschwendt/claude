// pi's reads confined to the repository: the extension walker.ts gives every pi walker (-e), its handler run before each
// tool call. A path is read literally, from the repository's root, never as pi would (a leading ~, file://, a
// screenshot's name), its real path is checked, and that real path, from the root, is what pi is then given, so pi
// cannot resolve to another. Every doubt blocks: pi exits when this file is missing or throws on load, and blocks a call whose handler
// throws ⁅verified 2026-12-24 · pi 1.11.0 against a stub model⁆. No path at or under a Git directory is given, nor is
// one named by ls; what a search passes on its way down is left out by the run's own rg and fd (local.ts's agentOf). pi
// loads it under node: no Bun, no import
type Answer = { block: false } | { block: true; reason: string };
type Call = { input: Record<string, unknown>; toolName: string };
type Handler = (call: Call, context: { cwd: string }) => Promise<Answer>;
type Content = { text: string; type: 'text' }[];
type Unnaming = (result: {
  content: Content;
  toolName: string;
}) => { content: Content } | undefined;
type Pi = { on: (...given: ['tool_call', Handler] | ['tool_result', Unnaming]) => void };

// each tool a walker may call, and its argument holding a glob: matched under the path, so none may climb out of it
const TOOLS = new Map([
  ['find', 'pattern'],
  ['grep', 'glob'],
  ['ls', undefined],
  ['read', undefined],
]);
// a `..` segment, in a glob's braces or after its `!` too
const CLIMB = /(?:^|[^\w.-])\.\.(?:$|[^\w.-])/u;

// what pi tries as a plain space once the path as given names nothing, so another file's name should this one go between the check and the read (its core/tools/path-utils.js) ⁅verified 2026-12-24 · pi 1.11.0⁆
const REWRITTEN = /[\u{A0}\u{2000}-\u{200A}\u{202F}\u{205F}\u{3000}]/u;
// a Git directory in a path under the root, a nested repository's too, in any case, as this volume reads it; and as a line of ls's listing
const [GIT, GIT_LINE] = [/\/\.git(?:\/|$)/iu, /^\.git\/?(?:\n|$)/gimu];

const blocked = (reason: string): Answer => ({ block: true, reason });

/**
the real path of `path`, a relative one under `root`; none, whatever the reason, where it does not resolve, since what
cannot be checked is not read
*/
const realOf = async (root: string, path: string): Promise<string> => {
  try {
    const absolute = process.getBuiltinModule('node:path').resolve(root, path);
    return await process.getBuiltinModule('node:fs/promises').realpath(absolute);
  } catch {
    return '';
  }
};
/**
`real` written from `root`, so pi, which varies a path it is given and never the directory it runs in, leaves the root's
own name alone; none where it is not `root` or under it
*/
const underOf = (root: string, real: string): string =>
  `${real}/`.startsWith(`${root}/`) ? `.${real.slice(root.length)}` : '';

/**
blocks a call unless its tool is one of TOOLS and its path (none, the root) is really in the repository, the directory
pi runs in, and in no Git directory there; a call let through reads that real path
*/
const confined: Handler = async ({ input, toolName }, { cwd }) => {
  const { path = '.' } = input;
  const glob = input[TOOLS.get(toolName) ?? ''] ?? '';
  if (typeof path !== 'string' || typeof glob !== 'string' || !TOOLS.has(toolName)) {
    return blocked('only find, grep, ls and read may be called, their paths and globs text');
  }
  const root = await process.getBuiltinModule('node:fs/promises').realpath(cwd);
  const under = underOf(root, await realOf(root, path));
  if (under === '' || GIT.test(under) || REWRITTEN.test(under) || CLIMB.test(glob)) {
    return blocked(
      'not in the repository: give a path that exists, relative to its root, no `..`, not in .git',
    );
  }
  Object.assign(input, { path: under });
  return { block: false };
};

/**
ls's listing without a Git directory; any other result as it is
*/
const unnamed: Unnaming = ({ content, toolName }) =>
  toolName === 'ls'
    ? { content: content.map(({ text, type }) => ({ text: text.replace(GIT_LINE, ''), type })) }
    : undefined;

/**
the extension: every tool call goes through `confined`, every result through `unnamed`
*/
const confine = (pi: Pi): void => {
  pi.on('tool_call', confined);
  pi.on('tool_result', unnamed);
};

// pi loads an extension by its default export alone
export default confine;
