// The steps of the gate (test.ts) that `mise run quick <path>...` runs between edits.
type Step = [string, string[]];

// a session's half-done edits elsewhere in the shared checkout are not this one's: format and lint read only the folders
const READS = new Set(['fmt', 'lint']);
const isWithin = (path: string, folder: string): boolean => `${path}/`.startsWith(`${folder}/`);

/**
format and lint of the folders, or of everything when there are none, and types always; beyond them each step whose last argument lies in one of the folders, or holds it, and
`unit` on those folders alone that have tests and no step of their own
*/
const pick = (steps: Step[], folders: string[], hasTests: (folder: string) => boolean): Step[] => {
  const targets = steps.filter(([name]) => name !== 'unit').map(([, argv]) => argv.at(-1) ?? '');
  const loose = folders.filter(
    (folder) => targets.every((target) => !isWithin(folder, target)) && hasTests(folder),
  );
  return steps.flatMap(([name, argv]): Step[] => {
    if (name === 'unit') {
      const flags = argv.filter((word) => !word.startsWith('./'));
      return loose.length === 0
        ? []
        : [[name, [...flags, ...loose.map((folder) => `./${folder}`)]]];
    }
    if (READS.has(name)) {
      // a folder may hold nothing they read
      return [[name, [...argv, '--no-error-on-unmatched-pattern', ...folders]]];
    }
    const target = argv.at(-1) ?? '';
    const isRead = folders.some((folder) => isWithin(folder, target) || isWithin(target, folder));
    return isRead || name === 'tsc' ? [[name, argv]] : [];
  });
};

export { type Step, pick };
