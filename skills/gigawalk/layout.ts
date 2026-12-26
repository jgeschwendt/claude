// A text file as its layout shows it, no parser: the spans that start where a statement does at an indent, a heading, a
// `<section id>`. It reads TypeScript, Rust, Swift, Elixir and shell alike; a span too many or too few is only a part
// worse cut, since the spans tile the file however it reads.

/**
a stretch of a file: what a reader would call it, and the names it declares
*/
type Span = { from: number; label: string; names: string[]; to: number };
type Line = { body: string; depth: number; end: number; isInside: boolean; start: number };

const LABEL = 60;
const CODE =
  /\.(?:c|cc|cjs|cpp|cs|cts|exs?|go|h|hpp|java|jsx?|kts?|mjs|mts|php|py|rb|rs|scala|sh|swift|tsx?|zig|zsh)$/u;
const MARKDOWN = /\.mdx?$/u;
const HTML = /\.html?$/u;
const LEADS = /^(?:\/\/|\/\*|#|@|--)/u;
const CONTINUES =
  /^(?:[)\]}{>|&?:.,=+]|(?:after|catch|do|done|elif|else|end|esac|fi|finally|in|rescue|then|where)\b)/u;
const DECLARES =
  /^(?:(?:abstract|async|declare|default|export|extern|fileprivate|final|indirect|internal|local|mutating|open|override|private|protected|pub(?:\([^)]*\))?|public|readonly|static|unsafe)\s+)*(?:const fn|const enum|const|let|var|type|interface|class|enum|function\*?|namespace|fn|struct|trait|impl(?:<[^>]*>)?|mod|macro_rules!|union|static|func|protocol|extension|actor|typealias|defp?|defmodule|defmacrop?|defprotocol|defimpl)\s+(?:mut\s+)?(?:(?<name>[\p{L}_$][\w$.]*)|[[{](?<pattern>[^\]}]*)[\]}])/u;
const SHELL = /^(?:(?:export|local|readonly)\s+)?(?<name>[\w-]+)(?:=|\s*\(\)\s*[{(])/u;

const isCode = (file: string, text: string): boolean => CODE.test(file) || text.startsWith('#!');
const isDocument = (file: string): boolean => MARKDOWN.test(file) || HTML.test(file);

/**
the names the statement `text` declares, a destructuring's own among them
*/
const namesOf = (text: string): string[] => {
  const { name = '', pattern } = (DECLARES.exec(text) ?? SHELL.exec(text))?.groups ?? {};
  const names =
    pattern === undefined
      ? [name.replace(/^.*\./u, '')]
      : pattern.split(',').map((each) =>
          each
            .replace(/[=][^]*$/u, '')
            .replace(/^[^]*(?::|\.{3})/u, '')
            .trim(),
        );
  return names.filter((each) => /^[\w$-]+$/u.test(each));
};
const labelOf = (text: string, names: readonly string[]): string => {
  if (names.length > 0) {
    return names.join(', ');
  }
  if (/^(?:alias|from|import|require|use)\b/u.test(text)) {
    return 'imports';
  }
  return /^export\s*[{*]/u.test(text)
    ? 'exports'
    : text
        .replace(/\n[^]*$/u, '')
        .replace(/[\s{(]+$/u, '')
        .slice(0, LABEL);
};

/**
the mark that ends the comment or long string a line leaves open, given the one it began in
*/
const openAfter = (body: string, until: string): string => {
  const mark = until === '' ? (/^\/\*|"{3}|\u{60}/u.exec(body)?.[0] ?? '') : until;
  if (mark.includes('*')) {
    return body.includes('*/') ? '' : '*/';
  }
  const isNone = mark === '' || (until === '' && /^(?:\/\/|#)/u.test(body));
  // an even count of marks closes what it opens
  if (isNone || (body.split(mark).length - 1) % 2 === 0) {
    return until;
  }
  return until === '' ? mark : '';
};
const linesOf = (text: string, [from, to]: readonly [number, number]): Line[] => {
  let start = from;
  let until = '';
  return text
    .slice(from, to)
    .split('\n')
    .map((line) => {
      const read = {
        body: line.trim(),
        depth: line.length - line.trimStart().length,
        end: start + line.trimEnd().length,
        isInside: until !== '',
        start,
      };
      start += line.length + 1;
      until = openAfter(read.body, until);
      return read;
    });
};

/**
what a line is to the statements at `indent`: a `close` ends one, `outer` text ends their block
*/
type Kind = 'close' | 'inner' | 'lead' | 'outer' | 'start';
const kindOf = ({ body, depth, isInside }: Line, indent: number): Kind => {
  if (isInside || depth > indent) {
    return 'inner';
  }
  if (depth < indent) {
    return 'outer';
  }
  if (LEADS.test(body)) {
    return 'lead';
  }
  return CONTINUES.test(body) ? 'close' : 'start';
};
const kindsOf = (lines: readonly Line[], indent: number): Kind[] => {
  let isHanging = false;
  return lines.map((line) => {
    const kind = kindOf(line, indent);
    // the end of a decorator over more lines than one leads as its first does
    const isLead = kind === 'lead' || (isHanging && kind === 'close');
    isHanging = kind === 'lead' ? /[([{]$/u.test(line.body) : isHanging && kind === 'inner';
    return isLead ? 'lead' : kind;
  });
};

/**
the statements starting at `indent` in `text` between `from` and `to`: the comments, attributes and decorators above one
are in it, the blank lines around it are not
*/
const statementsIn = (text: string, range: readonly [number, number], indent: number): Span[] => {
  const lines = linesOf(text, range).filter(({ body }) => body !== '');
  const kinds = kindsOf(lines, indent);
  const starts = kinds.flatMap((kind, at) => (kind === 'start' ? [at] : []));
  const firsts = starts.map((at) => {
    const last = kinds.slice(0, at).findLastIndex((kind) => kind !== 'lead' && kind !== 'inner');
    const lead = kinds.slice(0, at).indexOf('lead', last + 1);
    return lead === -1 ? at : lead;
  });
  return starts.map((at, index) => {
    const after = kinds.indexOf('outer', at);
    const next = Math.min(firsts[index + 1] ?? kinds.length, after === -1 ? kinds.length : after);
    const { end: to = 0 } = lines[next - 1] ?? {};
    const code = text.slice((lines[at]?.start ?? 0) + indent, to);
    const names = namesOf(code);
    return { from: lines[firsts[index] ?? 0]?.start ?? 0, label: labelOf(code, names), names, to };
  });
};

/**
the starts `pattern` finds, whose `name` group names each, none inside a fence
*/
const sectionsOf = (text: string, pattern: RegExp): Span[] => {
  const bare = text.replaceAll(/^(?<fence>`{3,}|~{3,})[^]*?^\k<fence>/gmu, (fence) =>
    ' '.repeat(fence.length),
  );
  const marks = bare
    .matchAll(pattern)
    .map(({ groups: { name = '' } = {}, index }) => ({
      from: index,
      label: name,
      names: [],
      to: index,
    }))
    .toArray();
  return marks[0]?.from === 0 ? marks : [{ from: 0, label: 'head', names: [], to: 0 }, ...marks];
};
const startsOf = (file: string, text: string): Span[] => {
  if (MARKDOWN.test(file)) {
    return sectionsOf(text, /^#{1,6} (?<name>.+)$/gmu);
  }
  if (HTML.test(file)) {
    return sectionsOf(text, /^[ \t]*<section[^>]*\bid="(?<name>[^"]+)"/gmu);
  }
  return isCode(file, text) ? statementsIn(text, [0, text.length], 0) : [];
};
/**
the spans that tile `file`: code's statements, a document's sections, anything else whole
*/
const spansOf = (file: string, text: string): Span[] => {
  const starts = startsOf(file, text);
  return starts.length === 0
    ? [{ from: 0, label: '(whole)', names: [], to: text.length }]
    : starts.map(({ from, label, names }, index) => ({
        from: index === 0 ? 0 : from,
        label,
        names,
        to: starts[index + 1]?.from ?? text.length,
      }));
};

export { type Span, isCode, isDocument, spansOf, statementsIn };
