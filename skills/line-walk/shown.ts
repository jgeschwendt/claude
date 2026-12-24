// shown: text from outside the driver (a model's, a child process's, Git's, argv's, a thrown error's) as its two
// streams print it and a walker's brief lists it, so none can drive the terminal, forge a line, reorder one or put in an
// argv the NUL that refuses the spawn: `escaped` inside a line, `shown` as one JSON string, `bannerOf` a message as one
// stderr line, `thrownOf` a thrown error, cut; `wordOf` a word of a command it prints, as a shell reads it back.

// a `\uXXXX` escape's radix and digits
const HEX = 16;
const UNICODE_DIGITS = 4;
// how much of a thrown error is told
const THROWN = 1024;
// how much of what a child process or a model said is told
const TOLD = 400;
// what never reaches a stream or a brief raw: the C0 and C1 controls (ESC and CSI among them), DEL, the Unicode line breaks and
// the marks that turn a line's direction, under which it reads as another
const CONTROLS = /[\p{Bidi_Control}\p{Cc}\p{Zl}\p{Zp}]/gu;

/**
`text` with each of CONTROLS as JSON escapes it (`\n`, `\u001b`), and no other character, so text already escaped
stays as it is
*/
const escaped = (text: string): string =>
  text.replaceAll(CONTROLS, (char) => {
    const json = JSON.stringify(char).slice(1, -1);
    return json === char
      ? `\\u${(char.codePointAt(0) ?? 0).toString(HEX).padStart(UNICODE_DIGITS, '0')}`
      : json;
  });
/**
`text` as one JSON string, CONTROLS escaped in it, so where it ends is plain too
*/
const shown = (text: string): string => escaped(JSON.stringify(text));
/**
a unit's or scope's name as every driver line prints it: as is, unless `shown` escapes any of it (a newline, a terminal
escape, a quote), then shown, quoted
*/
const nameOf = (name: string): string => {
  const quoted = shown(name);
  return quoted === `"${name}"` ? name : quoted;
};
/**
`text` cut to `most` characters, a cut one ending in `…`
*/
const cutTo = (text: string, most: number): string =>
  text.length > most ? `${text.slice(0, most - 1)}…` : text;
/**
the end of what a child process or a model said, trimmed, where it tells why it failed: its last TOLD characters, a cut one starting with `…`
*/
const tailOf = (text: string): string => {
  const said = text.trim();
  return said.length > TOLD ? `…${said.slice(1 - TOLD)}` : said;
};
/**
a thrown `error` as a message tells it, its start (what failed, and on which input) cut to THROWN: a refused spawn
quotes the whole argument, and a walker's is its brief
*/
const thrownOf = (error: unknown): string => cutTo(String(error), THROWN);
/**
a program's stderr into `write`: each message one `<program>: ` line, whatever it holds
*/
const bannerOf =
  (program: string, write: (line: string) => unknown) =>
  (text: string): void => {
    write(`${program}: ${escaped(text)}\n`);
  };
// a word a shell reads as it is
const PLAIN = /^[\w%+,./:=@-]+$/u;
/**
`word` as a shell reads it back, single-quoted unless plain
*/
const wordOf = (word: string): string =>
  PLAIN.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`;

export { TOLD, bannerOf, cutTo, escaped, nameOf, shown, tailOf, thrownOf, wordOf };
