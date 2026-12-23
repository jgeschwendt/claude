// install(io): the pi walker's runtime from local/'s pins into the state directory (local.ts), safe to rerun and to
// kill, each write landing whole, under the run lock, so no pi run stands on what it replaces: oMLX's venv synced from
// uv.lock, pi from package-lock.json into a directory renamed into place, bin/ linking node, pi and omlx and holding
// ripgrep and fd, which must answer (tools.ts), models/ linking each roster model's Hugging Face snapshot and nothing
// else, the key made once (0600), oMLX's settings (no CORS origin; an idle model unloaded), then the stamp, so a
// half-done install is never read as current, and last each venv and pi of other pins removed. Each tool runs under
// local/'s mise.toml: the pinned ones.
import { boolean, list, object, parse, record, string, unknown } from 'verax';
import type { Io } from './context';
import { sha256 } from './ledger';
import { type Roster, alone, hubOf, pinsOf, rosterOf, snapshotOf, stateOf } from './local';
import { nameOf } from './shown';
import { failingOf } from './tools';

const MS = 1000;
// a tool's bound: a cold `uv sync` or `npm ci`
const TIMEOUT = 600;
const TAIL = 400;
const KEY_BYTES = 32;
const PRIVATE = 0o600;
// oMLX unloads a model idle this long, so a run that idles gives its memory back
const IDLE = 900;
const PI = '@earendil-works/pi-coding-agent';
const fs = process.getBuiltinModule('node:fs/promises');
const projectShape = object('Project', {
  'dependencies': list(string()),
  'name': string(),
  'requires-python': string(),
  'version': string(),
});
const pyprojectShape = object('Pyproject', { project: projectShape, tool: record(unknown()) });
const packageShape = object('Package', {
  dependencies: record(string()),
  name: string(),
  private: boolean(),
});
const settingsShape = record(unknown());

// how much of the lock's digest names pi's directory
const KEY_SHOWN = 12;
// `tree` names pi's directory: its version and its lock's digest, since a lock can move under one version
type Versions = { omlx: string; pi: string; tree: string };

/**
`argv` run under local/'s mise.toml with `extra` in its environment: its stdout, or a throw naming it and its stderr
*/
const tool = async (
  io: Io,
  argv: readonly string[],
  extra: Record<string, string> = {},
): Promise<string> => {
  const child = Bun.spawn(['mise', 'x', '-C', `${io.skill}/local`, '--', ...argv], {
    env: { ...io.env, ...extra },
    stderr: 'pipe',
    stdin: 'ignore',
    stdout: 'pipe',
    timeout: TIMEOUT * MS,
  });
  const [stdout, stderr, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  if (code !== 0) {
    throw new Error(`${argv.join(' ')} exited ${code}: ${stderr.trim().slice(-TAIL)}`);
  }
  return stdout;
};
/**
`path` made by `make` beside it and renamed over it, the part a killed install left replaced
*/
const place = async (path: string, make: (part: string) => Promise<void>): Promise<void> => {
  const part = `${path}.part`;
  await fs.rm(part, { force: true });
  await make(part);
  await fs.rename(part, path);
};
/**
`path` a link to `target`
*/
const link = async (target: string, path: string): Promise<void> =>
  place(path, async (part) => fs.symlink(target, part));
/**
`path` holding `body`, mode 0600
*/
const write = async (path: string, body: string): Promise<void> =>
  place(path, async (part) => fs.writeFile(part, body, { flag: 'wx', mode: PRIVATE }));
/**
the pinned oMLX and pi versions, and pi's directory
*/
const versionsOf = async (skill: string): Promise<Versions> => {
  const pyproject = await Bun.file(`${skill}/local/omlx/pyproject.toml`).text();
  const pi: unknown = await Bun.file(`${skill}/local/pi/package.json`).json();
  const { dependencies } = parse(pi, packageShape);
  const version = dependencies[PI] ?? '';
  const lock = sha256(await Bun.file(`${skill}/local/pi/package-lock.json`).bytes());
  return {
    omlx: parse(Bun.TOML.parse(pyproject), pyprojectShape).project.version,
    pi: version,
    tree: `${version}-${lock.slice(0, KEY_SHOWN)}`,
  };
};
/**
pi at its pinned version and lock: built beside its `directory` by `npm ci`, then renamed into place, so a directory
there is whole
*/
const installPi = async (io: Io, directory: string): Promise<void> => {
  if (await fs.exists(directory)) {
    return;
  }
  const part = `${directory}.part`;
  await fs.rm(part, { force: true, recursive: true });
  await fs.mkdir(part, { recursive: true });
  await Promise.all(
    ['package.json', 'package-lock.json'].map(async (name) =>
      fs.copyFile(`${io.skill}/local/pi/${name}`, `${part}/${name}`),
    ),
  );
  await tool(io, ['npm', 'ci', '--prefix', part, '--no-audit', '--no-fund']);
  await fs.rename(part, directory);
};
/**
everything in `directory` but `names` removed, a link itself and never what it leads to
*/
const keepOnly = async (directory: string, names: readonly string[]): Promise<void> => {
  const held = await fs.readdir(directory);
  await Promise.all(
    held
      .filter((name) => !names.includes(name))
      .map(async (name) => fs.rm(`${directory}/${name}`, { force: true, recursive: true })),
  );
};
/**
models/ holding a link to each roster model's snapshot, under its id, and nothing else
*/
const linkModels = async (home: string, hub: string, roster: Roster): Promise<void> => {
  await keepOnly(
    `${home}/models`,
    roster.map(({ id }) => id),
  );
  await Promise.all(
    roster.map(async (model) => link(snapshotOf(hub, model), `${home}/models/${model.id}`)),
  );
};
/**
the key, 32 random bytes in hex, made only when there is none
*/
const makeKey = async (home: string): Promise<void> => {
  if (await fs.exists(`${home}/key`)) {
    return;
  }
  const bytes = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
  await write(`${home}/key`, `${bytes.toHex()}\n`);
};
/**
oMLX's `settings.json` under its base path, what oMLX keeps there kept: no CORS origin, since only pi on loopback calls
it, and an idle model unloaded (`IDLE`)
*/
const configure = async (home: string): Promise<void> => {
  const file = Bun.file(`${home}/base/settings.json`);
  const stored: unknown = (await file.exists()) ? await file.json() : {};
  const held = parse(stored, settingsShape);
  const server = parse(held['server'] ?? {}, settingsShape);
  const settings = {
    ...held,
    idle_timeout: { idle_timeout_seconds: IDLE },
    server: { ...server, cors_origins: [] },
  };
  await write(`${home}/base/settings.json`, `${JSON.stringify(settings, undefined, 2)}\n`);
};
/**
the binary mise runs as `name`, by its real path, never a shim
*/
const binaryOf = async (io: Io, name: string): Promise<string> => {
  const path = await tool(io, ['mise', 'which', name]);
  return path.trim();
};
/**
oMLX, pi and the launchers in bin/, each from its pin. ripgrep and fd are copied, not linked: one mise pruned mid-run would fail pi's searches and no walk, where a missing node fails every walk
*/
const installTools = async (io: Io, home: string, { omlx, tree }: Versions): Promise<void> => {
  const pi = `${home}/pi/${tree}`;
  const venv = `${home}/venv/${omlx}`;
  const project = `${io.skill}/local/omlx`;
  await tool(
    io,
    ['uv', 'sync', '--locked', '--project', project, '--python-preference', 'only-managed'],
    {
      UV_PROJECT_ENVIRONMENT: venv,
    },
  );
  await installPi(io, pi);
  await Promise.all([
    link(await binaryOf(io, 'node'), `${home}/bin/node`),
    link(`${pi}/node_modules/${PI}/dist/bundle/cli.js`, `${home}/bin/pi`),
    link(`${venv}/bin/omlx`, `${home}/bin/omlx`),
    ...['fd', 'rg'].map(async (name) => {
      const binary = await binaryOf(io, name);
      return place(`${home}/bin/${name}`, async (part) => fs.copyFile(binary, part));
    }),
  ]);
  const failing = await failingOf({ cwd: home, skill: io.skill }, home);
  if (failing !== undefined) {
    throw new Error(failing);
  }
};

/**
the runtime installed, 0; 1 when a roster model has no snapshot to link, naming the download, or while a pi run or another install holds the run lock
*/
const install = async (io: Io): Promise<number> => {
  const [home, hub, roster, versions] = [
    stateOf(io.env),
    hubOf(io.env),
    await rosterOf(io.skill),
    await versionsOf(io.skill),
  ];
  const present = await Promise.all(
    roster.map(async (model) => Bun.file(`${snapshotOf(hub, model)}/config.json`).exists()),
  );
  const missing = roster.find((_model, at) => present[at] !== true);
  if (missing !== undefined) {
    const { repo, revision } = missing;
    io.stderr(
      `no weights at ${snapshotOf(hub, missing)}: hf download ${repo} --revision ${revision}`,
    );
    return 1;
  }
  const directories = ['base', 'bin', 'home', 'models', 'pi', 'venv'];
  await Promise.all(
    directories.map(async (name) => fs.mkdir(`${home}/${name}`, { recursive: true })),
  );
  return alone(io, home, async () => {
    // first, so an install that dies here leaves none current, the pins it replaces included
    await fs.rm(`${home}/pins`, { force: true });
    await installTools(io, home, versions);
    await Promise.all([linkModels(home, hub, roster), makeKey(home), configure(home)]);
    await write(`${home}/pins`, await pinsOf(io.skill));
    await Promise.all([
      keepOnly(`${home}/pi`, [versions.tree]),
      keepOnly(`${home}/venv`, [versions.omlx]),
    ]);
    const models = roster.map(({ id, revision }) => `${id} @ ${revision}`).join(', ');
    io.stdout(
      `installed oMLX ${versions.omlx}, pi ${versions.pi}, ${models} in ${nameOf(home)}\nnext: bun ${nameOf(io.skill)}/walk.ts <repo> --walker pi\n`,
    );
    return 0;
  });
};

export { install };
