// What the daemon, its CLI and its page each read of the others' data, checked at the boundary. Each object holds the fields its readers use and tolerates the rest, as hud's threads carry a pin's left and top.
import { boolean, enums, int, list, literal, optional, record, string, tuple, union } from 'verax';
import { loose } from '#loose';

const words = optional(string());
const lines = list(string());
const notes = record(record(string()));
const answer = loose('answer', {
  at: string(),
  message: words,
  notes: optional(notes),
  picks: optional(record(lines)),
  question: string(),
});
const ask = loose('ask', { at: string(), message: string(), question: string() });
const comment = loose('comment', {
  at: string(),
  question: words,
  text: string(),
  thread: string(),
});
const resolve = loose('resolve', { at: string(), question: string() });
/**
an event of his: an answer is his picks, option comments and message, an ask his words alone; the kind comes first
*/
const entryShape = union('entry', [
  tuple([literal('answer'), answer]),
  tuple([literal('ask'), ask]),
  tuple([literal('comment'), comment]),
  tuple([literal('resolve'), resolve]),
]);
/**
a plan's counts of questions by turn, as `show list` and the index page read them
*/
const summaryShape = loose('summary', {
  session: string(),
  slug: string(),
  title: string(),
  url: string(),
  waiting: int(),
  working: int(),
  yours: int(),
});
const author = enums(['agent', 'user']);
const message = loose('message', {
  at: string(),
  author,
  // when hud's edit last rewrote it
  edited: optional(string()),
  id: string(),
  text: string(),
});
/**
the element a thread is on: how hud finds it again (`selector`) and describes it
*/
const context = loose('context', {
  heading: words,
  label: string(),
  selector: string(),
  tag: string(),
});
/**
hud's thread as its store holds it: the element it is on, whose `turn` it is and whether that side has `read` the
other's latest
*/
const threadShape = loose('thread', {
  context,
  id: string(),
  messages: list(message),
  page: string(),
  read: boolean(),
  status: enums(['open', 'resolved']),
  turn: author,
});
const statusShape = loose('status', {
  at: words,
  lines,
  opened: string(),
  resolved: lines,
  session: string(),
  working: lines,
});

export { entryShape, statusShape, summaryShape, threadShape };
