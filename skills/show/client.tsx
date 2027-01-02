// The browser's entry: hydrate the server's render, then follow show's WebSocket (whole states) and hud's
// `<hud-link>` (the page's threads, through its threads event). Never an EventSource or a streamed fetch: Chromium
// allows six streams per host:port across every tab, and a seventh plan would hang.
import { hydrateRoot } from 'react-dom/client';
import { install } from 'temporal-polyfill/shim';
import { parse } from 'verax';
import { App, linkOf, publish, stateShape, threadsOf } from './page.tsx';

/**
a dropped socket retries after this long
*/
const RETRY_MS = 1000;
const initial = parse(Reflect.get(globalThis, '__SHOW__'), stateShape);

function connect(): void {
  const socket = new WebSocket(location.href.replace(/^http/u, 'ws'));
  socket.addEventListener('message', ({ data }) => {
    const next = parse(JSON.parse(String(data)), stateShape);
    if (next.closed === true || next.version !== initial.version) {
      location.reload();
    }
    publish(next);
  });
  socket.addEventListener('close', () => {
    setTimeout(connect, RETRY_MS);
  });
}

// the shell's element outlives this page in its frame: the listener goes as the page does
const host = linkOf();
const left = new AbortController();
host?.addEventListener(
  'threads',
  () => {
    publish({ threads: threadsOf(host) });
  },
  { signal: left.signal },
);
addEventListener('pagehide', () => {
  left.abort();
});
publish(initial);
// Temporal, where the browser has none of its own
install();
hydrateRoot(document.querySelector('#root') ?? document.body, <App initial={initial} />);
connect();
