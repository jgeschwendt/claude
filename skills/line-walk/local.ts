// local: the pi walker's runtime, pinned in local/ (oMLX by its wheel's URL and uv.lock, pi by package-lock.json, node
// and uv by mise.toml, the models by roster.json) and installed by install.ts under the state directory, stamped with
// the pins' digest. A walk run on pi checks the stamp, serves itself its own oMLX (omlx.ts) for its length, and points
// pi at it through a fresh agent directory: the roster's models at the child's port, the key by environment, the
// incumbent, the roster's first, as pi's default model.
import { type Infer, int, list, object, parse, string } from 'verax';
import type { Context, Io } from './context';
import { sha256 } from './ledger';
import { freePort, serve } from './omlx';
import { type Environment, byCodeUnit } from './units';

const modelShape = object('Model', {
  contextWindow: int(),
  id: string(),
  maxTokens: int(),
  repo: string(),
  revision: string(),
});
type Model = Infer<typeof modelShape>;
type Roster = [Model, ...Model[]];
const fs = process.getBuiltinModule('node:fs/promises');

/**
`name` in `environment` when set and not empty, else `fallback`
*/
const variableOr = (environment: Environment, name: string, fallback: string): string => {
  const value = environment[name];
  return value === undefined || value === '' ? fallback : value;
};
/**
the per-user state directory install.ts fills and a pi run reads: `$XDG_STATE_HOME/line-walk`, by XDG's default
`~/.local/state/line-walk`
*/
const stateOf = (environment: Environment): string => {
  const home = environment['HOME'] ?? '';
  return `${variableOr(environment, 'XDG_STATE_HOME', `${home}/.local/state`)}/line-walk`;
};
/**
Hugging Face's hub cache as huggingface_hub resolves it: `HF_HUB_CACHE`, else `$HF_HOME/hub`, else `huggingface/hub`
under `XDG_CACHE_HOME` or `~/.cache`
*/
const hubOf = (environment: Environment): string => {
  const cache = variableOr(environment, 'XDG_CACHE_HOME', `${environment['HOME'] ?? ''}/.cache`);
  const hf = variableOr(environment, 'HF_HOME', `${cache}/huggingface`);
  return variableOr(environment, 'HF_HUB_CACHE', `${hf}/hub`);
};
/**
`model`'s snapshot in the hub cache, where `hf download <repo> --revision <revision>` leaves it
*/
const snapshotOf = (hub: string, { repo, revision }: Model): string =>
  `${hub}/models--${repo.replaceAll('/', '--')}/snapshots/${revision}`;
/**
the roster, its first model the incumbent the walker runs on; an empty one is refused
*/
const rosterOf = async (skill: string): Promise<Roster> => {
  const roster = parse(await Bun.file(`${skill}/local/roster.json`).json(), list(modelShape));
  const [incumbent, ...rest] = roster;
  if (incumbent === undefined) {
    throw new Error(`${skill}/local/roster.json lists no model`);
  }
  return [incumbent, ...rest];
};
/**
the digest of every pin file under local/, by path and content: install.ts stamps it, a pi run checks it
*/
const pinsOf = async (skill: string): Promise<string> => {
  const glob = new Bun.Glob('**/*');
  const paths = await Array.fromAsync(glob.scan({ cwd: `${skill}/local` }));
  const lines = await Promise.all(
    paths.toSorted(byCodeUnit).map(async (path) => {
      const bytes = await Bun.file(`${skill}/local/${path}`).bytes();
      return `${path}\0${sha256(bytes)}`;
    }),
  );
  return sha256(lines.join('\n'));
};
/**
a fresh pi agent directory for a run on `port`, removed when disposed: the roster's models served by oMLX, the key
read from OMLX_API_KEY, the incumbent the default
*/
const agentOf = async (
  environment: Environment,
  roster: Roster,
  port: number,
): Promise<AsyncDisposable & { directory: string }> => {
  const directory = await fs.mkdtemp(`${variableOr(environment, 'TMPDIR', '/tmp')}/line-walk-pi-`);
  const omlx = {
    api: 'openai-completions',
    apiKey: '$OMLX_API_KEY',
    baseUrl: `http://127.0.0.1:${port}/v1`,
    compat: { maxTokensField: 'max_tokens' },
    models: roster.map(({ contextWindow, id, maxTokens }) => ({
      contextWindow,
      id,
      maxTokens,
      name: id,
    })),
    name: 'oMLX',
  };
  const settings = { defaultModel: roster[0].id, defaultProvider: 'omlx' };
  await Promise.all([
    Bun.write(
      `${directory}/models.json`,
      `${JSON.stringify({ providers: { omlx } }, undefined, 2)}\n`,
    ),
    Bun.write(`${directory}/settings.json`, `${JSON.stringify(settings, undefined, 2)}\n`),
  ]);
  return {
    async [Symbol.asyncDispose]() {
      await fs.rm(directory, { force: true, recursive: true });
    },
    directory,
  };
};
/**
why the state directory is not installed from these pins, or nothing when it is
*/
const unstampedOf = async ({ skill }: Io, home: string): Promise<string | undefined> => {
  const stamp = Bun.file(`${home}/pins`);
  const isCurrent = (await stamp.exists()) && (await stamp.text()) === (await pinsOf(skill));
  return isCurrent
    ? undefined
    : `${home} is not installed from ${skill}/local: run bun ${skill}/install.ts`;
};

/**
`walk` on pi: refused (1) unless the state directory is stamped with these pins and its oMLX is ready; else walked
with its own oMLX child and a fresh agent directory, each gone when it ends, and 1 when the child died under it
*/
const withOmlx = async (
  context: Context,
  walk: (context: Context) => Promise<number>,
): Promise<number> => {
  const { io } = context;
  const home = stateOf(io.env);
  const unstamped = await unstampedOf(io, home);
  if (unstamped !== undefined) {
    io.stderr(unstamped);
    return 1;
  }
  const [roster, key, port] = [
    await rosterOf(io.skill),
    await Bun.file(`${home}/key`).text(),
    await freePort(),
  ];
  await using agent = await agentOf(io.env, roster, port);
  await using served = await serve({ home, io, key: key.trim(), model: roster[0].id, port });
  if (served.why !== undefined) {
    io.stderr(served.why);
    return 1;
  }
  const environment = {
    ...io.env,
    OMLX_API_KEY: key.trim(),
    PATH: `${home}/bin:${io.env['PATH'] ?? ''}`,
    PI_CODING_AGENT_DIR: agent.directory,
    PI_OFFLINE: '1',
  };
  const code = await walk({ ...context, io: { ...io, env: environment, signal: served.signal } });
  return served.hasDied() ? 1 : code;
};

export { type Roster, hubOf, pinsOf, rosterOf, snapshotOf, stateOf, withOmlx };
