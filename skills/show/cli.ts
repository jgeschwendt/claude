// The agent's side of show: every verb talks to the daemon over its Unix socket, one request per call, and an
// error is `show: <code>: <message>` on stderr, the code the contract.
import { type Schema, unknown as anything, boolean, list, object, parse, string } from 'verax';
import { loose } from '#loose';
import { summaryShape } from './shapes.ts';

const { existsSync, readFileSync, realpathSync, writeFileSync } =
  process.getBuiltinModule('node:fs');

/**
the skill's own directory, through any ~/.claude symlink
*/
const DIR = realpathSync(import.meta.dir);
/**
the codes that say the daemon is away, not that the wait was wrong: refused before any handler ran (booting,
stopping), never reached (down), or cut off mid-flight (unknown, safe here since reading the log changes nothing)
*/
const AWAY = new Set(['booting', 'down', 'stopping', 'unknown']);
/**
how many times setup tries `launchctl bootstrap`, POLL_MS apart: 5 s for launchd to finish a bootout
*/
const BOOTSTRAP_TRIES = 20;
const LABEL = 'io.jlg.show';
const NOT_SENT = new Set(['ECONNREFUSED', 'ENOENT', 'ENOTSOCK']);
/**
the longest pause `wait`'s backoff grows to: a daemon back after a long outage is heard within this
*/
const POLL_CAP_MS = 2000;
/**
how long `wait` first pauses before it asks a daemon that is away again, and setup between bootstraps
*/
const POLL_MS = 250;
/**
the radix of the version's text: a hash in base 36 is short and file-safe
*/
const RADIX = 36;
/**
how long one outage may last before `wait` gives up, from its first failure, never from the wait's start:
launchd respawns a KeepAlive job within its 10 s throttle and a boot takes seconds: two minutes fit a burst of restarts
*/
const REJOIN_MS = 120_000;
/**
the leading characters of an id or a session shown to a person
*/
const SHORT_ID = 8;
const USAGE: Record<string, string> = {
  close: '<slug>',
  health: '',
  list: '',
  open: '<plan.json> [--slug s] [--quiet]',
  reply: '<slug> <question|thread> [--working] <text…>',
  resolve: '<slug> <question|thread>',
  serve: '',
  setup: '',
  status: '<slug> [line…]',
  update: '<slug> <plan.json>',
  wait: '<slug>',
};
const GLOB = new Bun.Glob('{show,*.{css,ts,tsx}}');

/**
a typed failure: `code` is what callers branch on, never `message`
*/
class FailError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'FailError';
  }
}

const must = (isOk: boolean, code: string, message: string): void => {
  if (!isOk) {
    throw new FailError(code, message);
  }
};

/**
the `code` a thrown value carries, `error` when it has none
*/
const codeOf = (error: unknown): string =>
  String(Reflect.get(new Object(error), 'code') ?? 'error');
const messageOf = (error: unknown): string =>
  Error.isError(error) ? error.message : String(error);
const failure = object('failure', {
  error: object('error', { code: string(), message: string() }),
});

/**
`${XDG_STATE_HOME:-~/.local/state}/show`, read per call so a test can move it
*/
const home = (): string => {
  const { HOME, XDG_STATE_HOME } = Bun.env;
  return `${XDG_STATE_HOME ?? `${HOME}/.local/state`}/show`;
};

/**
the sources' content hash, so an edited skill and a stale daemon disagree; SHOW_VERSION overrides it
*/
const { SHOW_VERSION } = Bun.env;
const VERSION =
  SHOW_VERSION ??
  Bun.hash(
    [...GLOB.scanSync(DIR)]
      .filter((name) => !name.includes('.test.'))
      .toSorted((left, right) => Number(left > right) - Number(left < right))
      .map((name) => readFileSync(`${DIR}/${name}`, 'utf8'))
      .join('\0'),
  ).toString(RADIX);

const FIX = 'restart the daemon: `show setup`';

/**
hud's standalone server: SHOW_HUD, else the `@jlg/hud` dependency's `serve` export
*/
const hudPath = (): string => {
  const { SHOW_HUD } = Bun.env;
  return SHOW_HUD ?? Bun.resolveSync('@jlg/hud/serve', DIR);
};

/**
one request; a refused or missing socket was provably not sent, anything else is outcome unknown
*/
const send = async (method: string, path: string, body?: object): Promise<Response> => {
  const init = {
    body: body && JSON.stringify(body),
    headers: { 'x-show-version': VERSION },
    keepalive: false,
    method,
    // `wait` idles until his next event; Bun's default idle timeout would cut it at 5 minutes
    timeout: false,
    unix: `${home()}/show.sock`,
  };
  try {
    return await fetch(`http://show${path}`, init);
  } catch (error) {
    throw NOT_SENT.has(codeOf(error))
      ? new FailError('down', `no daemon on ${home()}/show.sock: ${FIX}`)
      : new FailError('unknown', `outcome unknown: ${messageOf(error)}`);
  }
};

/**
a request and its JSON reply as `shape` reads it, a typed failure on any error body
*/
const call = async <Reply>(
  shape: Schema<Reply>,
  { body, method, path }: { body?: object; method: string; path: string },
): Promise<Reply> => {
  const response = await send(method, path, body);
  const json: unknown = await response.json();
  if (!response.ok) {
    const { error } = parse(json, failure);
    throw new FailError(error.code, error.message);
  }
  return parse(json, shape);
};

const plan = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new FailError('invalid', `${file}: ${messageOf(error)}`);
  }
};

/**
`file`'s plan, and the lines on any question that went without its second read; a question's first reading, when it
has something to say, goes to the agent in place of the verb, which the same command run again carries out
*/
const readPlan = async (file: string): Promise<{ body: unknown; failed: string[] }> => {
  const body = plan(file);
  const { secondRead } = await import('./reader.ts');
  const { failed, said } = await secondRead(body, `${home()}/read.json`);
  must(
    said.length === 0,
    'read',
    [
      'not sent yet. A second reader worked each new question out for itself. Look up what is missing, take in or drop each option by the facts, then run this again:',
      ...said,
      ...failed,
    ].join('\n'),
  );
  return { body, failed };
};

/**
the launchd job: KeepAlive and RunAtLoad, the repo's pinned bun through mise, which execs in place; `hud`, a
SHOW_HUD that setup ran under, is fixed into the job, which launchd starts with none of the shell's environment;
without one the daemon resolves `@jlg/hud` itself at every boot
*/
const plist = (mise: string, hud?: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${hud === undefined ? '' : `  <key>EnvironmentVariables</key>\n  <dict>\n    <key>SHOW_HUD</key>\n    <string>${hud}</string>\n  </dict>\n`}  <key>KeepAlive</key>
  <true/>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${[mise, 'x', '-C', DIR, '--', 'bun', `${DIR}/show`, 'serve'].map((argument) => `    <string>${argument}</string>`).join('\n')}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardErrorPath</key>
  <string>${home()}/launchd.log</string>
  <key>StandardOutPath</key>
  <string>${home()}/launchd.log</string>
</dict>
</plist>
`;

/**
`launchctl bootstrap` with `target`, its domain and plist, run again every POLL_MS while it fails (a launchctl killed
by a signal has), BOOTSTRAP_TRIES times at most, the last failure thrown: `bootout` returns before launchd has unloaded
the job, and a bootstrap in that window fails with "5: Input/output error"
⁅since 2026-11-24 · the first `show setup` over a loaded job⁆
*/
const bootstrap = (launchctl: string, target: string[], tries = BOOTSTRAP_TRIES): void => {
  const { stderr, success } = Bun.spawnSync([launchctl, 'bootstrap', ...target]);
  if (success) {
    return;
  }
  must(tries > 1, 'setup', `launchctl bootstrap ${target.join(' ')}: ${stderr.toString().trim()}`);
  Bun.sleepSync(POLL_MS);
  bootstrap(launchctl, target, tries - 1);
};

/**
the daemon's stage as its health says it, or the code of the failure that kept it from saying
*/
const stage = async (): Promise<string> => {
  try {
    const { state } = await call(loose('health', { state: string() }), {
      method: 'GET',
      path: '/health',
    });
    return state;
  } catch (error) {
    return codeOf(error);
  }
};

const verbs: Record<string, (arguments_: string[]) => Promise<string> | string> = {
  close: async ([slug]) => {
    await call(anything(), { method: 'DELETE', path: `/plans/${slug}` });
    return `closed ${slug}`;
  },
  health: async () => {
    const health = await call(loose('health', { version: string() }), {
      method: 'GET',
      path: '/health',
    });
    if (health.version !== VERSION) {
      throw new FailError(
        'version',
        `daemon runs ${health.version}, this CLI is ${VERSION}: ${FIX}`,
      );
    }
    return JSON.stringify(health);
  },
  list: async () => {
    const open = await call(list(summaryShape), { method: 'GET', path: '/plans' });
    return (
      open
        .map(
          (one) =>
            `${one.url}  ${one.title} · ${one.yours} his turn · ${one.waiting} waiting on the agent · ${one.working} agent working · ${one.session.slice(0, SHORT_ID)}`,
        )
        .join('\n') || 'no open plans'
    );
  },
  // the plan's URL, shown in the owner's browser when no tab has its page connected (`shown`, the daemon's count
  // of the page's sockets), unless `--quiet` or SHOW_NO_BROWSER says never; SHOW_OPENER names another opener, and
  // a platform without one skips silently
  open: async ([file = '', ...rest]) => {
    const { CLAUDE_CODE_SESSION_ID, SHOW_NO_BROWSER, SHOW_OPENER } = Bun.env;
    const { body, failed } = await readPlan(file);
    const { shown, url } = await call(loose('opened', { shown: boolean(), url: string() }), {
      body: {
        plan: body,
        session: CLAUDE_CODE_SESSION_ID ?? '',
        slug: rest[rest.indexOf('--slug') + 1],
      },
      method: 'POST',
      path: '/plans',
    });
    const opener = SHOW_OPENER ?? (process.platform === 'darwin' ? 'open' : '');
    if (!shown && opener !== '' && (SHOW_NO_BROWSER ?? '') === '' && !rest.includes('--quiet')) {
      try {
        Bun.spawn([opener, url], { stderr: 'ignore', stdin: 'ignore', stdout: 'ignore' }).unref();
      } catch {
        // a browser that will not open never fails the verb
      }
    }
    return [url, ...failed].join('\n');
  },
  reply: async ([slug, target, ...text]) => {
    const { id } = await call(loose('replied', { id: string() }), {
      body: {
        target,
        text: text.filter((word) => word !== '--working').join(' '),
        working: text.includes('--working'),
      },
      method: 'POST',
      path: `/plans/${slug}/reply`,
    });
    return `replied ${id.slice(0, SHORT_ID)}`;
  },
  resolve: async ([slug, target]) => {
    const { resolved } = await call(loose('resolved', { resolved: string() }), {
      body: { target },
      method: 'POST',
      path: `/plans/${slug}/resolve`,
    });
    return `resolved ${resolved}`;
  },
  serve: async () => {
    const server = await import('./server.tsx');
    await server.serve();
    return '';
  },
  setup: () => {
    const { HOME, PATH, SHOW_HUD } = Bun.env;
    // refused before anything changes: a job without hud would replace a working one and never come up
    must(
      existsSync(hudPath()),
      'hud',
      `no hud server at ${hudPath()}: SHOW_HUD=<hud's src/serve.ts> show setup`,
    );
    const file = `${HOME}/Library/LaunchAgents/${LABEL}.plist`;
    const domain = `gui/${process.getuid?.()}`;
    // resolved through the live PATH: Bun.spawn and a bare Bun.which keep the one the process started with
    const launchctl = String(Bun.which('launchctl', { PATH: PATH ?? '' }));
    const mise = String(Bun.which('mise', { PATH: PATH ?? '' }));
    writeFileSync(file, plist(mise, SHOW_HUD));
    Bun.spawnSync([launchctl, 'bootout', `${domain}/${LABEL}`]);
    bootstrap(launchctl, [domain, file]);
    return `loaded ${LABEL} from ${file}`;
  },
  status: async ([slug, ...lines]) => {
    await call(anything(), { body: { lines }, method: 'PUT', path: `/plans/${slug}/status` });
    return `status ${slug}: ${lines.length} lines`;
  },
  update: async ([slug, file = '']) => {
    const { body, failed } = await readPlan(file);
    const { url } = await call(loose('updated', { url: string() }), {
      body: { plan: body },
      method: 'PUT',
      path: `/plans/${slug}`,
    });
    return [url, ...failed].join('\n');
  },
  wait: async ([slug]) => {
    const cursor = `${home()}/${slug}/cursor`;
    const after = Number(Bun.file(cursor).size > 0 ? readFileSync(cursor, 'utf8') : 0);
    // a daemon away (AWAY) is asked its stage, the pause doubling to POLL_CAP_MS, until it says ready; past REJOIN_MS
    // since `down`, the outage's first failure, the wait ends on the stage it last heard
    const rejoin = async (down: number, pause: number): Promise<void> => {
      await Bun.sleep(pause);
      const state = await stage();
      if (state === 'ready') {
        return;
      }
      if (Date.now() - down > REJOIN_MS) {
        throw new FailError(state, `show stayed ${state} for ${REJOIN_MS} ms: ${FIX}`);
      }
      await rejoin(down, Math.min(pause * 2, POLL_CAP_MS));
    };
    // the cursor moves only once an event is in hand, so a wait that rejoins asks again from the same place in the
    // log: nothing is lost or handed over twice; any error but AWAY ends the wait
    const poll = async (): Promise<string> => {
      try {
        const event = await call(anything(), {
          method: 'GET',
          path: `/plans/${slug}/events?after=${after}`,
        });
        writeFileSync(cursor, String(after + 1));
        return JSON.stringify(event);
      } catch (error) {
        if (!AWAY.has(codeOf(error))) {
          throw error;
        }
        await rejoin(Date.now(), POLL_MS);
        return poll();
      }
    };
    return poll();
  },
};

/**
one CLI invocation: its exit code and the text for stdout (0) or stderr
*/
const run = async ([verb = '', ...verbArguments]: string[]): Promise<[number, string]> => {
  const verbFunction = verbs[verb];
  if (!verbFunction || verbArguments.length < (USAGE[verb]?.match(/</gu) ?? []).length) {
    return [
      1,
      `show: usage: ${Object.entries(USAGE)
        .map(([name, rest]) => `show ${name} ${rest}`.trim())
        .join('\n  ')}`,
    ];
  }
  try {
    return [0, await verbFunction(verbArguments)];
  } catch (error) {
    return [1, `show: ${codeOf(error)}: ${messageOf(error)}`];
  }
};

export { DIR, FailError, FIX, home, hudPath, messageOf, must, plist, run, VERSION };
