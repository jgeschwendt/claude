// ladderOf: SKILL.md's `## The ladder`, the one source of the rungs and walks. Its text goes to the brief; the row names
// of its two tables, containment then walks, in table order, give each unit its rungs and the report its order.

// the rung a directory unit walks; a file unit walks every containment rung but this one
const DIRECTORY = 'directory';
// --forever's last focus for each file and directory unit, its best structure from scratch: no ladder rung, so walked
// only when deepened, and ranked between the walks and the rungs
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
the ladder of `skill`, SKILL.md's text; undefined when the section or either of its tables is missing or empty
*/
const ladderOf = (skill: string): Ladder | undefined => {
  const text = SECTION.exec(skill)?.groups?.['text']?.trim() ?? '';
  const [rungs = [], walks = []] = tablesOf(text);
  if (rungs.length === 0 || walks.length === 0) {
    return undefined;
  }
  return {
    files: rungs.filter((rung) => rung !== DIRECTORY),
    ranks: [...walks, STRUCTURE, ...rungs.toReversed()],
    text,
    walks,
  };
};

export { DIRECTORY, type Ladder, STRUCTURE, ladderOf };
