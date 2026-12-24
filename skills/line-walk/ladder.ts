// ladderOf: SKILL.md's `## The ladder`, the one source of the rungs and walks. Its text goes to the brief; the row names
// of its two tables, containment then walks, in table order, give each unit its rungs and the report its order.
import { nameOf } from './shown';

// the rung a directory unit walks, the table's last; a file unit walks every one below it
const DIRECTORY = 'directory';
// the walk whose evidence is Git's history, given in its brief (cochange.ts)
const COCHANGE = 'cochange';
// --forever's last focus for each file and directory unit, its best structure from scratch: no ladder rung, so walked only when deepened, and ranked between the walks and the rungs
const STRUCTURE = 'structure';
// the section, from its heading to the next one or the end
const SECTION = /^## The ladder\n(?<text>[\s\S]*?)(?=^## |(?![\s\S]))/mu;

type Ladder = {
  // the containment rungs a file unit walks, micro first
  files: readonly string[];
  // the report's order: the walks, structure, then the containment rungs macro first
  ranks: readonly string[];
  text: string;
  walks: readonly string[];
};

/**
each table's row names, its header and rule rows left out
*/
const tablesOf = (text: string): string[][] =>
  text
    .split('\n\n')
    .filter((block) => block.startsWith('|'))
    .map((table) =>
      table
        .split('\n')
        .slice(2)
        .map((row) => row.split('|', 2)[1]?.trim() ?? ''),
    );

/**
the ladder of `skill`, SKILL.md's text, or what is wrong with it: its section or either of its tables missing or empty, or
its last rung not DIRECTORY, since what lies above one is no unit the driver makes
*/
const ladderOf = (skill: string): Ladder | { refusal: string } => {
  const text = SECTION.exec(skill)?.groups?.['text']?.trim() ?? '';
  const [rungs = [], walks = []] = tablesOf(text);
  if (rungs.length === 0 || walks.length === 0) {
    return { refusal: 'has no "## The ladder" section with its rungs and walks tables' };
  }
  const files = rungs.slice(0, -1);
  const top = rungs.at(-1) ?? '';
  if (top !== DIRECTORY) {
    return {
      refusal: `ends its rungs at ${nameOf(top)}, not \`${DIRECTORY}\`: a rung above it is a unit no walk is made of yet, so it needs code (units.ts)`,
    };
  }
  return {
    files,
    ranks: [...walks, STRUCTURE, ...rungs.toReversed()],
    text,
    walks,
  };
};

export { COCHANGE, DIRECTORY, type Ladder, STRUCTURE, ladderOf };
