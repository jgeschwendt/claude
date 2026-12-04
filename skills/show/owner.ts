// The owner's side of hud for the tests: one move of his over hud's browser channel, as hud's layer in the page sends it.
import { type Detail, routes } from '@jlg/hud/protocol';
import { type Infer, list, parse } from 'verax';
import { threadShape } from './shapes.ts';

type Thread = Infer<typeof threadShape>;

// taken at import: a test that registers a DOM afterwards swaps the global for one that is no real socket
const NATIVE = WebSocket;
const threadsShape = list(threadShape);

/**
send `frame` (an `open` on a page and selector, or a `reply` on a thread id) to the hud at `base`; the threads after it
*/
const speak = async (
  base: string,
  frame: Readonly<Partial<Detail> & Pick<Detail, 'name'>>,
): Promise<Thread[]> => {
  const socket = new NATIVE(new URL(routes.ws, base.replace('http', 'ws')));
  const { promise, resolve } = Promise.withResolvers<string>();
  // the first frame is the threads on connect, the next the threads after the move
  socket.addEventListener(
    'message',
    () => {
      socket.addEventListener('message', ({ data }) => {
        resolve(String(data));
      });
      socket.send(JSON.stringify(frame));
    },
    { once: true },
  );
  const after = await promise;
  socket.close();
  return parse(JSON.parse(after), threadsShape);
};

export { speak };
