// shown: text from outside the driver (a model's, a child process's, Git's, argv's, a thrown error's) as its two
// streams print it, so none can drive the terminal, forge a line or reorder one: `escaped` inside a line, `shown` as one
// JSON string, `bannerOf` a message as one stderr line.

// a `\uXXXX` escape's radix and digits
const HEX = 16;
const UNICODE_DIGITS = 4;
// what never reaches a stream raw: the C0 and C1 controls (ESC and CSI among them), DEL, the Unicode line breaks and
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
a program's stderr into `write`: each message one `<program>: ` line, whatever it holds
*/
const bannerOf =
  (program: string, write: (line: string) => unknown) =>
  (text: string): void => {
    write(`${program}: ${escaped(text)}\n`);
  };

export { bannerOf, escaped, nameOf, shown };
