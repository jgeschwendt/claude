// keys.ts: the keys `claude agents` answers to, as the bytes a terminal sends: pty.ts types them and fake.ts reads them.
const CTRL_R = '\u{12}';
const CTRL_U = '\u{15}';
const CTRL_X = '\u{18}';
const ESC = '\u{1B}';
const DOWN = `${ESC}[B`;
const UP = `${ESC}[A`;

export { CTRL_R, CTRL_U, CTRL_X, DOWN, ESC, UP };
