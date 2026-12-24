// Preloaded into the runner under test: its first write of what tells a finished run (the text names a session claude.ts left a transcript of) stops half way, the runner killed there, as a kill or a full disk would stop it. However the write is made, by Bun or by node:fs; one made otherwise is not cut, and the proof then says it cannot tell.
const fs = process.getBuiltinModule('node:fs');
const { HOME: home = '' } = Bun.env;
const { writeFileSync } = fs;

const isRow = (text: unknown): text is string => {
  const transcripts = `${home}/.claude/projects/p`;
  const names = fs.existsSync(transcripts) ? fs.readdirSync(transcripts) : [];
  return (
    typeof text === 'string' && names.some((name) => text.includes(name.split('.', 1).join('')))
  );
};
/**
`write`, but of a row half done and never returning
*/
const cutting =
  <T>(write: (...given: readonly unknown[]) => T) =>
  (...given: readonly unknown[]): T => {
    const [to, text] = given;
    if (isRow(text)) {
      const file = String(to instanceof Blob && 'name' in to ? to.name : to);
      writeFileSync(`${home}/torn`, file);
      writeFileSync(file, text.slice(0, text.length / 2));
      process.kill(process.pid, 'SIGKILL');
    }
    return write(...given);
  };
const cutIn = (holder: object, names: readonly string[]): void => {
  for (const name of names) {
    const write: unknown = Reflect.get(holder, name);
    if (typeof write === 'function') {
      Reflect.set(
        holder,
        name,
        cutting((...given): unknown => Reflect.apply(write, holder, given)),
      );
    }
  }
};
cutIn(Bun, ['write']);
cutIn(fs, ['appendFileSync', 'writeFile', 'writeFileSync']);
cutIn(fs.promises, ['appendFile', 'writeFile']);

export { isRow };
