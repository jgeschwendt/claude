// The docs server as launchd runs it, over a scratch repo of its own.
import { afterAll, expect, onTestFinished, test } from 'bun:test';

const { join } = process.getBuiltinModule('node:path');
const fs = process.getBuiltinModule('node:fs');
const os = process.getBuiltinModule('node:os');

const WRITE_MS = 100;
const scratch = join(os.tmpdir(), 'claude-docs-');
const root = fs.realpathSync(fs.mkdtempSync(scratch));
const files = {
  'docs/charts/lib.js': 'shared',
  'docs/index.html': '<body>cover</body>',
  'plugins/mod/README.md': 'secret',
  'plugins/mod/docs/data/a.json': '{}',
  'plugins/mod/docs/index.html': '<body>mod</body>',
  'skills/walk/docs/index.html': '<body>walk</body>',
  'user/settings.json': 'secret',
  'workflows/flow.js': '',
};
await Promise.all(
  Object.entries(files).map(async ([path, text]) => Bun.write(join(root, path), text)),
);
const script = join(import.meta.dir, 'pages.ts');
const server = Bun.spawn(
  [process.execPath, script, '--port', '0', '--store', join(root, 'threads.json')],
  { cwd: root, env: { ...process.env, HOME: root }, stderr: 'inherit', stdout: 'pipe' },
);
const { value } = await server.stdout.getReader().read();
const decoder = new TextDecoder();
const [url = ''] = decoder.decode(value).split(' ', 1);
afterAll(async () => {
  server.kill();
  await server.exited;
  fs.rmSync(root, { recursive: true });
});

/**
what the server answers a request for `path` made for `destination`, and whether it is a success
*/
const get = async (path: string, destination = 'iframe'): Promise<[boolean, string]> => {
  const response = await fetch(`${url}${path}`, { headers: { 'sec-fetch-dest': destination } });
  return [response.ok, await response.text()];
};

test("docs/ at the root and each page beside its source at the source's path, hud in front", async () => {
  const paths = ['', 'charts/lib.js', 'plugins/mod/', 'plugins/mod/data/a.json', 'skills/walk/'];
  expect(await Promise.all(paths.map(async (path) => get(path)))).toEqual([
    [true, files['docs/index.html']],
    [true, files['docs/charts/lib.js']],
    [true, files['plugins/mod/docs/index.html']],
    [true, files['plugins/mod/docs/data/a.json']],
    [true, files['skills/walk/docs/index.html']],
  ]);
  // what each row holds is the runs task's test
  expect(await get('runs.json')).toEqual([true, '{"unread":[],"versions":[]}']);
  const [, shell] = await get('plugins/mod/', 'document');
  expect(shell).toContain('<hud-link');
});

test('nothing else of the repo', async () => {
  const paths = [
    'mod/',
    'plugins/mod/%2e%2e/README.md',
    'plugins/mod/..%2fREADME.md',
    'plugins/mod/README.md',
    'user/settings.json',
    '..%2fuser/settings.json',
  ];
  expect(await Promise.all(paths.map(async (path) => get(path)))).toEqual(
    paths.map(() => [false, 'not found']),
  );
});

test('a change beside its source reloads the page', async () => {
  const socket = new WebSocket(`${url.replace('http', 'ws')}__hud/reload`);
  const reloaded = Promise.withResolvers<true>();
  // macOS can tell a new watch of files written before it, the setup's own: only a name the setup never wrote counts
  socket.addEventListener('message', ({ data }) => {
    if (data === 'changed.html') {
      reloaded.resolve(true);
    }
  });
  // it also drops what changes before the watch is live, and tells no one when it is: write until one is heard
  const writing = setInterval(() => {
    fs.appendFileSync(join(root, 'plugins/mod/docs/changed.html'), '\n');
  }, WRITE_MS);
  onTestFinished(() => {
    clearInterval(writing);
    socket.close();
  });
  await reloaded.promise;
});
