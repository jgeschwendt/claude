/**
What a source file says it is: the first sentence of its first comment
*/

/**
Each language's comment, by the end of the file's name; any other is written as C is
*/
const COMMENTS: [string, RegExp][] = [
  ['.py', /^(?:"""[\s\S]*?"""|#[^\n]*(?:\n#[^\n]*)*)/u],
  ['.rs', /^\/\/![^\n]*(?:\n\/\/![^\n]*)*/u],
  ['sh', /^#[^\n]*(?:\n#[^\n]*)*/u],
];
const C_LIKE = /^(?:\/\/[^\n]*(?:\n[ \t]*\/\/[^\n]*)*|\/\*[\s\S]*?\*\/)/u;
const MODULEDOC = /@moduledoc\s+(?:~S)?(?:"""(?<block>[\s\S]*?)"""|"(?<line>[^"\n]*)")/u;
const MARKS = /^[ \t]*(?:\/\/[!/]?|\/\*+|\*\/|\*|#+|""")[ \t]?|[ \t]*(?:\*\/|""")[ \t]*$/gmu;
/**
A license line, or an instruction to a tool: the comment after it is the file's own
*/
const PASSED = /^(?:@ts-|biome-|copyright\b|eslint|oxlint|prettier|SPDX|<reference)/iu;

/**
The first sentence of a comment, its marks removed and its lines joined
*/
const sentence = (comment: string): string => {
  const [paragraph = ''] = comment
    .replaceAll(MARKS, '')
    .trim()
    .split(/\n\s*\n/u, 1);
  const line = paragraph.replaceAll(/[\s\p{Cc}]+/gu, ' ').trim();
  return /^.*?[.!?](?= (?!\p{Ll}))/u.exec(line)?.[0] ?? line;
};

/**
The first sentence at the top of `text` that is the file's own, Rust's inner attributes and the comments passed over skipped
*/
const first = (pattern: RegExp, text: string): string => {
  const top = text.trimStart().replace(/^(?:#!\[[^\n]*\n\s*)+/u, '');
  const [comment = ''] = pattern.exec(top) ?? [];
  const said = sentence(comment);
  if (!PASSED.test(said)) {
    return said;
  }
  // of a run of line comments, only the line passed over
  const [line = ''] = comment.split('\n', 1);
  return first(pattern, top.slice(/^(?:\/\*|""")/u.test(comment) ? comment.length : line.length));
};

/**
What the file `name` says it is by its `head`, '' when it says nothing
*/
const says = (name: string, head: string): string => {
  if (/\.exs?$/u.test(name)) {
    const { block, line = '' } = MODULEDOC.exec(head)?.groups ?? {};
    return sentence(block ?? line);
  }
  const [, pattern] = COMMENTS.find(([end]) => name.endsWith(end)) ?? ['', C_LIKE];
  return first(pattern, head.replace(/^\u{FEFF}?(?:#![^[\n][^\n]*\n)?/u, ''));
};

export { says };
