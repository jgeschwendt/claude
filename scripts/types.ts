// A mod's types, which the engine writes as an interactive session loads the mod, and no command does: where none has, as in CI, one started here.
const fs = process.getBuiltinModule('node:fs');
const os = process.getBuiltinModule('node:os');

const DEADLINE_MS = 30_000;
const WRITTEN = [
  '.claude-plugin/types/claude-code-mcp/index.d.ts',
  '.claude-plugin/types/claude-code-tools/index.d.ts',
  '.claude-plugin/types/claude-code/index.d.ts',
  '.claude-plugin/types/tsconfig.json',
];
const isTyped = (plugin: string): boolean =>
  WRITTEN.every((file) => fs.existsSync(`${plugin}/${file}`));

const untilTyped = async (plugin: string): Promise<void> => {
  const { promise, reject, resolve } = Promise.withResolvers<boolean>();
  const watcher = fs.watch(plugin, { recursive: true }, () => {
    if (isTyped(plugin)) {
      resolve(true);
    }
  });
  const deadline = setTimeout(() => {
    reject(new Error(`claude wrote no types in ${plugin} within ${DEADLINE_MS} ms`));
  }, DEADLINE_MS);
  try {
    await promise;
  } finally {
    clearTimeout(deadline);
    watcher.close();
  }
};

/**
a session that loads `plugin`, a path in this checkout: the engine loads one only in a folder that is trusted, and
before it asks for a login, so `home` trusts this checkout and holds no login
*/
const start = async (plugin: string, home: string, path: string): Promise<Bun.Subprocess> => {
  const trusted = { projects: { [process.cwd()]: { hasTrustDialogAccepted: true } } };
  await Bun.write(`${home}/.claude.json`, JSON.stringify(trusted));
  return Bun.spawn(['claude', '--plugin-dir', plugin], {
    env: { DISABLE_AUTOUPDATER: '1', HOME: home, PATH: path, TERM: 'xterm-256color' },
    terminal: {},
  });
};

/**
has the engine write the types of `plugin`, unless they are there, in a session of its own, stopped once they are
*/
const writeTypes = async (plugin: string, path: string): Promise<void> => {
  if (isTyped(plugin)) {
    return;
  }
  const home = fs.mkdtempSync(`${os.tmpdir()}/claude-types-`);
  const child = await start(plugin, home, path);
  try {
    await untilTyped(plugin);
  } finally {
    child.kill();
    await child.exited;
    fs.rmSync(home, { force: true, recursive: true });
  }
};

export { writeTypes };
