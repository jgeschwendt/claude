// The owner's side of hud for the tests: one write of his through `<hud-link>`'s way in, as the element posts it.
import { routes } from '@jlg/hud/protocol';
import { type Infer, list, parse } from 'verax';
import { threadShape } from './shapes.ts';

type Thread = Infer<typeof threadShape>;
/**
his write: an `open` on a page and selector, or a `reply` on a thread id
*/
type Write =
  | { action: 'open'; page: string; selector: string; text: string }
  | { action: 'reply'; id: string; page: string; text: string };

/**
the point of an `open`'s pin, percent of the element's box, as a click there aims it
*/
const MIDDLE = 50;
const AIM = { left: MIDDLE, top: MIDDLE };
const threadsShape = list(threadShape);

/**
the body the element posts for `write`: an `open` carries the element's context and a new thread id, a `reply` a new
message id
*/
const bodyOf = (write: Write): object =>
  write.action === 'open'
    ? {
        ...AIM,
        action: write.action,
        // a question's article by its id, else the tag the selector names
        context: {
          label: '',
          selector: write.selector,
          tag: write.selector.startsWith('#') ? 'article' : write.selector,
        },
        id: crypto.randomUUID(),
        page: write.page,
        text: write.text,
      }
    : { ...write, message: crypto.randomUUID() };

/**
send `write` to the hud at `base`, which takes it with a 204 before anything after it reads; the threads after it,
every page's
*/
const speak = async (base: string, write: Write): Promise<Thread[]> => {
  await fetch(new URL(routes.link, base), { body: JSON.stringify(bodyOf(write)), method: 'POST' });
  const threads = await fetch(new URL(routes.threads, base));
  return parse(await threads.json(), threadsShape);
};

export { type Thread, type Write, speak };
