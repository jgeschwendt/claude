// fake-log.ts: a fake's log, a line appended to `file` and then, where the test made one (rig.ts's toldOf), to the FIFO
// `<file>.told`, so the test hears of it through the kernel's pipe, once the file holds it.
const log = async (file: string, line: string): Promise<void> => {
  const fs = process.getBuiltinModule('node:fs/promises');
  await fs.appendFile(file, `${line}\n`);
  if (await fs.exists(`${file}.told`)) {
    await fs.appendFile(`${file}.told`, `${line}\n`);
  }
};

export { log };
