// One step of the gate: its command run, and, for a `bun test`, its tests held to their time (slow.ts).
import { type Machine, type Verdict, judge } from './slow.ts';

const fs = process.getBuiltinModule('node:fs');
const os = process.getBuiltinModule('node:os');

/**
whether a step is green, and what the gate prints of it, its own output only when it is not
*/
type Outcome = { isOk: boolean; text: string };
const run = async ([name, argv]: [string, string[]], machine: Machine): Promise<Outcome> => {
  const { env, limits } = machine;
  const directory = fs.mkdtempSync(`${os.tmpdir()}/claude-gate-`);
  const report = `${directory}/junit.xml`;
  const isTests = argv[1] === 'test';
  // by flag: bun ignores a `timeout` in bunfig.toml ⁅verified 2026-12-24 · Bun 1.5.0⁆
  const flags = [`--timeout=${limits.hardMs}`, '--reporter=junit', `--reporter-outfile=${report}`];
  let load = machine.load();
  const sampling = setInterval(() => {
    load = Math.max(load, machine.load());
  }, limits.sampleMs);
  const child = Bun.spawn(isTests ? [...argv, ...flags] : argv, {
    env: { ...env, GATE: '1' },
    stderr: 'pipe',
    stdout: 'pipe',
  });
  const [said, failed] = [new Response(child.stdout), new Response(child.stderr)];
  const [stdout, stderr, code] = await Promise.all([said.text(), failed.text(), child.exited]);
  clearInterval(sampling);
  let verdict: Verdict = { isOk: code === 0, lines: [] };
  if (isTests && code === 0) {
    try {
      verdict = await judge({ load, report, step: name }, machine);
    } catch (error) {
      verdict = { isOk: false, lines: [`  no whole test report: ${String(error)}`] };
    }
  }
  fs.rmSync(directory, { recursive: true });
  const { isOk, lines } = verdict;
  const shown = isOk ? [`✔ ${name}`] : [`✘ ${name}`, `${stdout}${stderr}`.trimEnd()];
  return { isOk, text: [...shown, ...lines].join('\n') };
};

export { type Outcome, run };
