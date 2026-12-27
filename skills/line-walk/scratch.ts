// scratch: the tests' process cut off from its machine, before any test file loads (bunfig.toml's preload; rig.ts imports
// it too), so nothing the code under test does, a refusal of it gone or broken, reaches a real repository, ledger, state
// directory or home: its cwd, HOME, state and temporary directory are RUN's, its PATH the system's, so a walker it
// starts by name is a stub or none, and no other variable of the caller's is left it. RUN holds a `.git` that names no
// repository, where Git's search upward ends, as no variable could make it: the driver drops Git's (units.ts's
// withoutGit).
import { inheriting } from './inheriting';

// `$0` removed whole, a directory a test left read-only too
const REMOVE = 'find "$0" -type d -exec chmod u+rwx {} +; rm -rf "$0"';
// the variables a test's process keeps: its locale and zone, and bun's own word that it tests
const KEPT = new Set(['LANG', 'NODE_ENV', 'TZ']);
// not $TMPDIR, where every program of this Mac leaves files: each bun a test starts reads every directory above its script and its cwd whole ⁅measured 2026-12-27 · Bun 1.5.0, an empty script: 29 ms under a $TMPDIR of 46,156 entries, 8 ms here⁆; $LINE_WALK_SCRATCH in its place
const SPARSE = '/var/tmp';

/**
the one directory holding every scratch of the run, this process moved into it
*/
const cutOff = (): string => {
  const fs = process.getBuiltinModule('node:fs');
  const { LINE_WALK_SCRATCH: base = SPARSE } = process.env;
  const run = fs.realpathSync(fs.mkdtempSync(`${base}/line-walk-rig-`));
  const ready = `${run}/ready`;
  Bun.spawnSync(['/usr/bin/mkfifo', ready]);
  // removed once this process is gone, killed or not: a shell reading its pipe to the end. On its stdout, so whoever reads the run's output to its end finds it gone
  const reaping = `trap '' HUP INT TERM; exec 3<>"$0/ready"; read -r _; ${REMOVE}`;
  const reaper = Bun.spawn(['/bin/sh', '-c', reaping, run], {
    detached: true,
    stderr: 'inherit',
    stdin: 'pipe',
    stdout: 'inherit',
  });
  reaper.unref();
  // opens once the shell holds it, its trap set: bun TERMs what a test file started as the file ends, which one that fails to load does before the shell has begun
  fs.closeSync(fs.openSync(ready, 'r'));
  for (const name of Object.keys(process.env)) {
    if (!KEPT.has(name)) {
      Reflect.deleteProperty(process.env, name);
    }
  }
  Object.assign(process.env, {
    HOME: `${run}/home`,
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    TMPDIR: `${run}/tmp`,
    USER: 'lw',
    XDG_STATE_HOME: `${run}/state`,
  });
  for (const name of ['cwd', 'home', 'state', 'tmp']) {
    fs.mkdirSync(`${run}/${name}`);
  }
  fs.writeFileSync(`${run}/.git`, 'gitdir: /dev/null\n');
  process.chdir(`${run}/cwd`);
  Object.assign(Bun, { spawn: inheriting(Bun.spawn), spawnSync: inheriting(Bun.spawnSync) });
  return run;
};
const RUN = cutOff();

export { REMOVE, RUN };
