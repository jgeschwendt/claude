// install(io): the pi walker's runtime from local/'s pins into the state directory (local.ts), safe to rerun and to
// kill, each write landing whole, under the run lock, so no pi run stands on what it replaces: oMLX's venv from uv.lock
// and pi from package-lock.json, each built beside and renamed into place, bin/ linking node, pi and omlx and holding
// ripgrep and fd, which must answer (tools.ts), models/ linking each roster model's Hugging Face snapshot and nothing
// else, the key made once (0600), oMLX's settings (no CORS origin; an idle model unloaded), then the stamp, so a
// half-done install is never read as current, and last each venv and pi of other pins removed. Each tool runs under
// local/'s mise.toml: the pinned ones.
import { boolean, list, object, parse, record, string, unknown } from 'verax';
import type { Io } from './context';
import { sha256 } from './ledger';
import { type Roster, alone, hubOf, pinsOf, rosterOf, snapshotOf, stateOf } from './local';
import { watchdogOf } from './omlx';
import { nameOf, tailOf } from './shown';
import { failingOf } from './tools';

const MS = 1000;
// a tool's bound: a cold `uv sync` or `npm ci`
const TIMEOUT = 600;
const KEY_BYTES = 32;
const PRIVATE = 0o600;
// oMLX unloads a model idle this long, so a run that idles gives its memory back
const IDLE = 900;
const PI = '@earendil-works/pi-coding-agent';
const fs = process.getBuiltinModule('node:fs/promises');
const projectShape = object({
  'dependencies': list(string()),
  'name': string(),
  'requires-python': string(),
  'version': string(),
});
const pyprojectShape = object({ project: projectShape, tool: record(unknown()) });
const packageShape = object({
  dependencies: record(string()),
  name: string(),
  private: boolean(),
});
const settingsShape = record(unknown());

// how much of a lock's digest names its tree
const KEY_SHOWN = 12;
// each tool's version, and its tree's name: the version and its lock's digest, since a lock can move under one version
type Pinned = { tree: string; version: string };
type Versions = { omlx: Pinned; pi: Pinned };

/**
`argv` run under local/'s mise.toml with `extra` in its environment: its stdout, or a throw naming it and its stderr. In a
process group of its own, killed when the install dies however it does (watchdogOf), so none builds on beside a rerun
*/
const tool = async (
  io: Io,
  argv: readonly string[],
  extra: Record<string, string> = {},
): Promise<string> => {
  const watched = ['/bin/sh', '-c', watchdogOf(0), 'mise', 'x', '-C', `${io.skill}/local`, '--'];
  const child = Bun.spawn([...watched, ...argv], {
    detached: true,
    env: { ...io.env, ...extra },
    stderr: 'pipe',
    stdin: 'pipe',
    timeout: TIMEOUT * MS,
  });
  const reading = Promise.all([child.stdout.text(), child.stderr.text()]);
  // Bun closes its stdin as it exits, so the watchdog ends what it left holding its output ⁅verified 2026-12-24 · Bun 1.5.0⁆
  const code = await child.exited;
  const [stdout, stderr] = await reading;
  if (code !== 0) {
    throw new Error(`${argv.join(' ')} exited ${code}: ${tailOf(stderr)}`);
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
  place(path, async (part) => fs.writeFile(part, body, { mode: PRIVATE }));
/**
the pinned oMLX and pi
*/
const versionsOf = async (skill: string): Promise<Versions> => {
  const pinnedOf = async (version: string, lock: string): Promise<Pinned> => {
    const digest = sha256(await Bun.file(`${skill}/local/${lock}`).bytes());
    return { tree: `${version}-${digest.slice(0, KEY_SHOWN)}`, version };
  };
  const pyproject = await Bun.file(`${skill}/local/omlx/pyproject.toml`).text();
  const { project } = parse(Bun.TOML.parse(pyproject), pyprojectShape);
  const pi: unknown = await Bun.file(`${skill}/local/pi/package.json`).json();
  const { dependencies } = parse(pi, packageShape);
  return {
    omlx: await pinnedOf(project.version, 'omlx/uv.lock'),
    pi: await pinnedOf(dependencies[PI] ?? '', 'pi/package-lock.json'),
  };
};
/**
`path`, a tree or a link, removed: renamed first, so a kill amid the removal leaves nothing by a name read as whole
*/
const discard = async (path: string): Promise<void> => {
  const part = `${path}.${crypto.randomUUID()}.part`;
  await fs.rename(path, part);
  await fs.rm(part, { recursive: true });
};
/**
the tree `directory`, made by `make` in a directory of its own beside it, then renamed into place, so one there is whole
and kept as it is while its `entry` resolves (uv's own Python, which its venvs link, can be removed under them). Each
attempt builds in a new directory, so none starts on what a killed one left, which keepOnly removes
*/
const build = async (
  directory: string,
  entry: string,
  make: (part: string) => Promise<void>,
): Promise<void> => {
  if (await fs.exists(`${directory}/${entry}`)) {
    return;
  }
  const part = `${directory}.${crypto.randomUUID()}.part`;
  await make(part);
  if (await fs.exists(directory)) {
    await discard(directory);
  }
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
      .map(async (name) => discard(`${directory}/${name}`)),
  );
};
/**
oMLX's venv, uv's, relocatable, since a venv's scripts name the directory it was made in. `uv sync` counts a package as
installed by its metadata, so it repairs no venv a kill left half made; `--reinstall` does, but in place, so a kill amid
that leaves half a venv again ⁅verified 2026-12-24 · uv 0.14.0: 18 of 18 installs killed mid-sync in place stamped
broken by a rerun, none built beside⁆
*/
const makeVenv = async (io: Io, part: string): Promise<void> => {
  const pinned = ['--project', `${io.skill}/local/omlx`, '--python-preference', 'only-managed'];
  await tool(io, ['uv', 'venv', '--relocatable', ...pinned, part]);
  await tool(io, ['uv', 'sync', '--locked', ...pinned], { UV_PROJECT_ENVIRONMENT: part });
};
/**
pi, npm's
*/
const makePi = async (io: Io, part: string): Promise<void> => {
  await fs.mkdir(part);
  await Promise.all(
    ['package.json', 'package-lock.json'].map(async (name) =>
      fs.copyFile(`${io.skill}/local/pi/${name}`, `${part}/${name}`),
    ),
  );
  await tool(io, ['npm', 'ci', '--prefix', part, '--no-audit', '--no-fund']);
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
  await write(`${home}/base/settings.json`, JSON.stringify(settings));
};
/**
the binary mise runs as `name`, by its real path, never a shim
*/
const binaryOf = async (io: Io, name: string): Promise<string> => {
  const path = await tool(io, ['mise', 'which', name]);
  return path.trim();
};
/**
oMLX, pi and the links to them and node in bin/, each from its pin. ripgrep and fd are copied, not linked: one mise pruned mid-run would fail pi's searches and no walk, where a missing node fails every walk
*/
const installTools = async (io: Io, home: string, { omlx, pi }: Versions): Promise<void> => {
  const [tree, venv] = [`${home}/pi/${pi.tree}`, `${home}/venv/${omlx.tree}`];
  const cli = `node_modules/${PI}/dist/bundle/cli.js`;
  await build(venv, 'bin/python', async (part) => makeVenv(io, part));
  await build(tree, cli, async (part) => makePi(io, part));
  const node = await binaryOf(io, 'node');
  await Promise.all([
    link(node, `${home}/bin/node`),
    link(`${tree}/${cli}`, `${home}/bin/pi`),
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
      keepOnly(`${home}/pi`, [versions.pi.tree]),
      keepOnly(`${home}/venv`, [versions.omlx.tree]),
    ]);
    const models = roster.map(({ id, revision }) => `${id} @ ${revision}`).join(', ');
    io.stdout(
      `installed oMLX ${versions.omlx.version}, pi ${versions.pi.version}, ${models} in ${nameOf(home)}\nnext: bun ${nameOf(io.skill)}/walk.ts <repo> --walker pi\n`,
    );
    return 0;
  });
};

export { install };
