// install(io): the pi walker's runtime from local/'s pins into the state directory (local.ts), safe to rerun and to
// kill, each write landing whole: oMLX's venv synced from uv.lock, pi from package-lock.json into a directory renamed
// into place, bin/ linking node, pi and omlx, models/ linking each roster model's Hugging Face snapshot and nothing
// else, the key made once (0600), oMLX's settings (no CORS origin; an idle model unloaded), and last the stamp, so a
// half-done install is never read as current. Each tool runs under local/'s mise.toml: node and uv are the pinned ones.
import { boolean, list, object, parse, record, string, unknown } from 'verax';
import type { Io } from './context';
import { type Roster, hubOf, pinsOf, rosterOf, snapshotOf, stateOf } from './local';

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

type Versions = { omlx: string; pi: string };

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
`path` pointed at `target` by a link made beside it and renamed over it
*/
const link = async (target: string, path: string): Promise<void> => {
  const part = `${path}.${process.pid}.part`;
  await fs.rm(part, { force: true });
  await fs.symlink(target, part);
  await fs.rename(part, path);
};
/**
`body` written to `path`, mode 0600, beside it and renamed over it
*/
const write = async (path: string, body: string): Promise<void> => {
  const part = `${path}.${process.pid}.part`;
  await fs.rm(part, { force: true });
  await fs.writeFile(part, body, { flag: 'wx', mode: PRIVATE });
  await fs.rename(part, path);
};
/**
the pinned oMLX and pi versions, each naming its directory
*/
const versionsOf = async (skill: string): Promise<Versions> => {
  const pyproject = await Bun.file(`${skill}/local/omlx/pyproject.toml`).text();
  const pi: unknown = await Bun.file(`${skill}/local/pi/package.json`).json();
  const { dependencies } = parse(pi, packageShape);
  return {
    omlx: parse(Bun.TOML.parse(pyproject), pyprojectShape).project.version,
    pi: dependencies[PI] ?? '',
  };
};
/**
pi at its pinned version: built beside its directory by `npm ci`, then renamed into place, so a directory there is
whole
*/
const installPi = async (io: Io, home: string, version: string): Promise<void> => {
  const directory = `${home}/pi/${version}`;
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
models/ holding a link to each roster model's snapshot, under its id, and nothing else
*/
const linkModels = async (home: string, hub: string, roster: Roster): Promise<void> => {
  const ids = new Set(roster.map(({ id }) => id));
  const held = await fs.readdir(`${home}/models`);
  await Promise.all(
    held
      .filter((name) => !ids.has(name))
      .map(async (name) => fs.rm(`${home}/models/${name}`, { force: true })),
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
oMLX, pi, the launchers in bin/ and the models, each from its pin
*/
const installTools = async (io: Io, home: string, { omlx, pi }: Versions): Promise<void> => {
  const venv = `${home}/venv/${omlx}`;
  const project = `${io.skill}/local/omlx`;
  await tool(
    io,
    ['uv', 'sync', '--locked', '--project', project, '--python-preference', 'only-managed'],
    {
      UV_PROJECT_ENVIRONMENT: venv,
    },
  );
  await installPi(io, home, pi);
  const node = await tool(io, ['node', '-p', 'process.execPath']);
  await Promise.all([
    link(node.trim(), `${home}/bin/node`),
    link(`${home}/pi/${pi}/node_modules/${PI}/dist/bundle/cli.js`, `${home}/bin/pi`),
    link(`${venv}/bin/omlx`, `${home}/bin/omlx`),
  ]);
};

/**
the runtime installed, 0; 1 when a roster model has no snapshot to link, naming the download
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
  await installTools(io, home, versions);
  await Promise.all([linkModels(home, hub, roster), makeKey(home), configure(home)]);
  await write(`${home}/pins`, await pinsOf(io.skill));
  const models = roster.map(({ id, revision }) => `${id} @ ${revision}`).join(', ');
  io.stdout(
    `installed oMLX ${versions.omlx}, pi ${versions.pi}, ${models} in ${home}\nnext: bun ${io.skill}/walk.ts <repo> --walker pi\n`,
  );
  return 0;
};

export { install };
