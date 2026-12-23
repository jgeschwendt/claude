// pi's reads confined to the repository: the extension walker.ts gives every pi walker (-e), its handler run before each
// tool call. A path is read literally, from the repository's root, never as pi would (a leading ~ or @, file://, a
// screenshot's name), its real path is checked, and that real path is what pi is then given, so pi cannot resolve to
// another. Every doubt blocks: pi exits when this file is missing or throws on load, and blocks a call whose handler
// throws ⁅verified 2026-12-23 · pi 1.8.0 against a stub model⁆. pi loads it under node: no Bun, no import
type Answer = { block: false } | { block: true; reason: string };
type Call = { input: Record<string, unknown>; toolName: string };
type Handler = (call: Call, context: { cwd: string }) => Promise<Answer>;

// each tool a walker may call, and its argument holding a glob: matched under the path, so none may climb out of it
const TOOLS = new Map([
  ['find', 'pattern'],
  ['grep', 'glob'],
  ['ls', undefined],
  ['read', undefined],
]);
// a `..` segment, in a glob's braces or after its `!` too
const CLIMB = /(?:^|[^\w.-])\.\.(?:$|[^\w.-])/u;

// what pi turns into a plain space even in an absolute path, so into another file's name (its utils/paths.js)
const REWRITTEN = /[\u{A0}\u{2000}-\u{200A}\u{202F}\u{205F}\u{3000}]/u;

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
blocks a call unless its tool is one of TOOLS and its path (none, the root) is really in the repository, the directory
pi runs in; a call let through reads that real path
*/
const confined: Handler = async ({ input, toolName }, { cwd }) => {
  const { path = '.' } = input;
  const glob = input[TOOLS.get(toolName) ?? ''] ?? '';
  if (typeof path !== 'string' || typeof glob !== 'string' || !TOOLS.has(toolName)) {
    return blocked('only find, grep, ls and read may be called, their paths and globs text');
  }
  const root = await process.getBuiltinModule('node:fs/promises').realpath(cwd);
  const real = await realOf(root, path);
  if (!`${real}/`.startsWith(`${root}/`) || REWRITTEN.test(real) || CLIMB.test(glob)) {
    return blocked('not in the repository: give a path that exists, relative to its root, no `..`');
  }
  Object.assign(input, { path: real });
  return { block: false };
};

/**
the extension: every tool call goes through `confined`
*/
const confine = (pi: { on: (event: 'tool_call', handler: Handler) => void }): void => {
  pi.on('tool_call', confined);
};

// pi loads an extension by its default export alone
export default confine;
