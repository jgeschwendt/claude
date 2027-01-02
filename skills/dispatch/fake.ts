#!/usr/bin/env bun
// fake.ts <max-name> <name…>: a stand-in for `claude agents` that pty.test.ts drives. It shows its pid and its parent's,
// quits on q, and renames in a field of at most max-name characters (0: ctrl+r opens none) that refuses a name already
// listed.
import { CTRL_R, CTRL_U, DOWN, ESC, UP } from './keys.ts';

/**
How long each key keeps it from reading: keys sent within it arrive as one, which is no key it knows
*/
const BUSY_MS = 100;
const CLEAR_SCREEN = `${ESC}[H${ESC}[2J`;
const NAME_WIDTH = 30;
const [max = '', ...names] = Bun.argv.slice(2);
const state = { at: 0, field: '', isEditing: false };
const keys: Record<string, () => void> = {
  '\r': () => {
    if (!state.isEditing || names.includes(state.field)) {
      return;
    }
    names[state.at] = state.field;
    state.isEditing = false;
  },
  [CTRL_R]: () => {
    if (Number(max) > 0) {
      Object.assign(state, { field: names[state.at], isEditing: true });
    }
  },
  [CTRL_U]: () => {
    state.field = '';
  },
  [DOWN]: () => {
    state.at = Math.min(state.at + 1, names.length - 1);
  },
  [ESC]: () => {
    state.isEditing = false;
  },
  [UP]: () => {
    state.at = Math.max(state.at - 1, 0);
  },
  'q': () => process.exit(0),
};
const draw = (): void => {
  const rows = names.map((name, index) => {
    const isHere = index === state.at;
    const shown = isHere && state.isEditing ? state.field : name;
    return `${isHere ? '❯' : ' '} · ${shown.padEnd(NAME_WIDTH)}  stopped`;
  });
  const footer = state.isEditing ? 'enter to save · esc to cancel' : 'ctrl+r to rename';
  const lines = [
    `pid ${process.pid} ${process.ppid}`,
    ...rows,
    '',
    '❯ describe a task for a new session',
    footer,
  ];
  process.stdout.write(`${CLEAR_SCREEN}${lines.join('\r\n')}`);
};
process.stdin.setRawMode(true);
draw();
await Array.fromAsync(process.stdin, (chunk: Buffer) => {
  const key = String(chunk);
  const type = (): void => {
    if (state.isEditing) {
      state.field = `${state.field}${key}`.slice(0, Number(max));
    }
  };
  (keys[key] ?? type)();
  draw();
  Bun.sleepSync(BUSY_MS);
  return key;
});
