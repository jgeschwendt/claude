// mark(text, quote): where a quote stands in a text, by its letters alone: line ends, hyphens, verse numbers, accents and
// kinds of quotation mark differ between a quote and its text, and hide nothing here. A quote with no letter in it is
// matched by its digits.

/**
the text's lines with `>>>` and `<<<` about the quote, the first and last line it is on, and how often its words stand
*/
type Marked = { count: number; from: number; lines: string[]; to: number };

const squeeze = (text: string, other: RegExp): string =>
  text.normalize('NFD').replaceAll(other, '').toLowerCase();

/**
the part that holds the letter numbered `letter` of them all, and the letter's number in it
*/
const holding = (parts: string[], letter: number): { index: number; left: number } => {
  let left = letter;
  const index = parts.findIndex(({ length }) => {
    const isIn = left < length;
    left -= isIn ? 0 : length;
    return isIn;
  });
  return { index, left };
};

const mark = (text: string, quote: string): Marked | undefined => {
  const other = /\p{L}/u.test(quote) ? /\P{L}+/gu : /\P{N}+/gu;
  const lines = text.split('\n');
  const squeezed = lines.map((line) => squeeze(line, other));
  const wanted = squeeze(quote, other);
  const [before = '', ...after] = squeezed.join('').split(wanted);
  if (after.length === 0) {
    return undefined;
  }
  /**
  puts `sign` at the letter numbered `letter`, and gives its line
  */
  const put = (letter: number, sign: (character: string) => string): number => {
    const { index, left } = holding(squeezed, letter);
    const characters = lines[index]?.split(/(?:)/u) ?? [];
    const letters = characters.map((each) => squeeze(each, other));
    const { index: at } = holding(letters, left);
    lines[index] = characters.with(at, sign(characters[at] ?? '')).join('');
    return index;
  };
  // the end first: a sign holds no letter, so the start's number stands
  const to = put(before.length + wanted.length - 1, (last) => `${last}<<<`);
  return { count: after.length, from: put(before.length, (first) => `>>>${first}`), lines, to };
};

export { type Marked, mark };
