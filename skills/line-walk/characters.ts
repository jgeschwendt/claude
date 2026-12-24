// characters.ts: the characters the tests and fake.ts put in names and findings and an editor would not show: a terminal's escapes, the NUL no argv holds, a direction mark, an emoji, and é composed and decomposed.
const BELL = '\u{7}';
const COMBINING_ACUTE = '\u{301}';
const CSI = '\u{9B}';
const ESC = '\u{1B}';
const CLEAR_SCREEN = `${ESC}[2J`;
const E_ACUTE = '\u{E9}';
const GRINNING = '\u{1F600}';
const NUL = '\u{0}';
const RIGHT_TO_LEFT = '\u{202E}';
// what a hostile answer writes: a line forged as the driver's, a window title set, the screen cleared by ESC's CSI and by the one-character CSI, a return over the line, the line's direction turned
const HOSTILE = `Fine.\nline-walk: ok.ts: forged${ESC}]0;title${BELL}${CLEAR_SCREEN}${CSI}2J\r${RIGHT_TO_LEFT}end`;

export { CLEAR_SCREEN, COMBINING_ACUTE, CSI, ESC, E_ACUTE, GRINNING, HOSTILE, NUL };
