// local: the pi walker's runtime, pinned in local/ (oMLX by its wheel's URL and uv.lock, pi by package-lock.json, node,
// uv, ripgrep and fd by mise.toml, the models by roster.json) and installed by install.ts under the state directory,
// stamped with the pins' digest. Here is what a walk run on pi (with-omlx.ts) is let or refused by, the stamp, the
// state directory's run lock (one local run at a time) and free memory for the incumbent's weights and a margin, and
// the fresh agent directory its pi is pointed at its own oMLX through (served.ts): the roster's models at the child's
// port, the key by environment, the incumbent, the roster's first, as pi's default model.
import { type Infer, int, list, object, parse, string } from 'verax';
import { held } from './claim';
import type { Context, Io } from './context';
import { sha256 } from './ledger';
import { tailOf, wordOf } from './shown';
import { type Environment, byCodeUnit } from './units';

const EXECUTABLE = 0o755;
const GIB = 1_073_741_824;
// free memory kept beyond the incumbent's weights before oMLX boots: its KV cache, the walkers and the machine's own
// work
const MARGIN_GIB = 4;
// the vm_stat pages a new process can take without swapping
const PAGES = ['free', 'inactive', 'speculative'];
// vm_stat's bound: it reads kernel counters, in milliseconds
const VM_STAT_MS = 10_000;

const modelShape = object({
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
read from OMLX_API_KEY, the incumbent the default; and in its bin/, which pi looks in before its PATH, the installed
ripgrep and fd each leaving out every Git directory, in any case, whatever glob the model gives: ripgrep reads its
--iglob after every --glob, and fd's --exclude stands above its pattern. pi runs ripgrep with --no-config, so no
config file would ⁅verified 2026-12-24 · pi 1.11.0, ripgrep 16.0.0, fd 10.5.2⁆. It is pi's package directory too
(PI_PACKAGE_DIR), whose package.json names a repository's own pi directory: .pi by default, where pi as it starts,
whatever its flags, renames commands to prompts and locks settings.json; here the agent directory's name, which no
repository holds, so pi writes nothing there ⁅verified 2026-12-24 · pi 1.11.0's config.js and a run⁆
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
  const piConfig = { configDir: directory.slice(directory.lastIndexOf('/') + 1) };
  const settings = { defaultModel: roster[0].id, defaultProvider: 'omlx' };
  const leaving = { fd: "'--exclude=.[gG][iI][tT]'", rg: "'--iglob=!.git'" };
  await fs.mkdir(`${directory}/bin`);
  await Promise.all([
    ...Object.entries(leaving).map(async ([name, flag]) => {
      const tool = wordOf(`${stateOf(environment)}/bin/${name}`);
      const script = `#!/bin/sh\nexec ${tool} ${flag} "$@"\n`;
      return fs.writeFile(`${directory}/bin/${name}`, script, { mode: EXECUTABLE });
    }),
    Bun.write(`${directory}/models.json`, JSON.stringify({ providers: { omlx } })),
    Bun.write(`${directory}/package.json`, JSON.stringify({ piConfig })),
    Bun.write(`${directory}/settings.json`, JSON.stringify(settings)),
  ]);
  return {
    async [Symbol.asyncDispose](): Promise<void> {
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
the bytes `vm_stat` (read once, from the run's PATH) reports the system could hand a new process now: its free,
inactive and speculative pages; a report missing any is refused
*/
const freeOf = async (environment: Environment): Promise<number> => {
  const child = Bun.spawn(['vm_stat'], {
    env: environment,
    stderr: 'ignore',
    timeout: VM_STAT_MS,
  });
  const [stdout, code] = await Promise.all([child.stdout.text(), child.exited]);
  const page = /page size of (?<bytes>\d+) bytes/u.exec(stdout)?.groups?.['bytes'];
  const pages = PAGES.map((name) => {
    const line = new RegExp(`^Pages ${name}:\\s+(\\d+)\\.$`, 'mu');
    return line.exec(stdout)?.[1];
  });
  if (code !== 0 || page === undefined || pages.includes(undefined)) {
    throw new Error(
      `vm_stat exited ${code} without its page size and ${PAGES.join(', ')} pages: ${tailOf(stdout)}`,
    );
  }
  return Number(page) * pages.reduce((sum, count) => sum + Number(count), 0);
};
/**
the bytes of `model`'s weights as installed: every file under its link in models/, links followed
*/
const sizeOf = async (home: string, { id }: Model): Promise<number> => {
  const directory = `${home}/models/${id}`;
  const glob = new Bun.Glob('**/*');
  const paths = await Array.fromAsync(glob.scan({ cwd: directory, followSymlinks: true }));
  return paths.reduce((sum, path) => sum + Bun.file(`${directory}/${path}`).size, 0);
};
/**
why oMLX should not boot: free memory below the incumbent's weights and the margin, so another model, rift's perhaps,
may hold it; oMLX's own guard counts no other process (--memory-guard-gb is its custom tier)
*/
const shortOf = async (
  environment: Environment,
  home: string,
  incumbent: Model,
): Promise<string | undefined> => {
  const [free, size] = await Promise.all([freeOf(environment), sizeOf(home, incumbent)]);
  if (free >= size + MARGIN_GIB * GIB) {
    return undefined;
  }
  const gib = (bytes: number): string => (bytes / GIB).toFixed(1);
  return `${gib(free)} GiB free, below ${incumbent.id} (${gib(size)} GiB) and a ${MARGIN_GIB} GiB margin: another model may be loaded, rift's perhaps; free it, then walk again`;
};
/**
`why` told, and the refusal's code, 1
*/
const refused = ({ stderr }: Io, why: string): number => {
  stderr(why);
  return 1;
};
// what of a run its oMLX is served from; the walk itself takes the caller's whole context
type Served = Pick<Context, 'io' | 'repository' | 'state'>;
/**
`body`'s code under the run lock of the state directory `home`, which one pi run (each boots an oMLX) or install holds
at a time; refused (1) while another does
*/
const alone = async (io: Io, home: string, body: () => Promise<number>): Promise<number> => {
  const outcome = await held(`${home}/run.lock`, body);
  return 'value' in outcome
    ? outcome.value
    : refused(
        io,
        `another pi run or install holds ${home}/run.lock (pid ${outcome.holder}); one at a time`,
      );
};

export {
  type Roster,
  type Served,
  agentOf,
  alone,
  hubOf,
  pinsOf,
  refused,
  rosterOf,
  shortOf,
  snapshotOf,
  stateOf,
  unstampedOf,
};
