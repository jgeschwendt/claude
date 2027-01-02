#!/usr/bin/env bun
/**
The docs server, from the repo's root: docs/ at /, and each page kept beside its source, plugins/<name>/docs/ or
skills/<name>/docs/, at /plugins/<name>/ or /skills/<name>/, and /runs.json, what this machine's workflow runs cost;
nothing else of the repo. hud runs in this process in front of it, on the arguments
given here (`--port`, `--store`), and reloads a page when its directory changes.
*/
import { flowsIn, readRuns, versionsOf } from './runs.ts';

const FORBIDDEN = 403;
const MISSING = 404;
const beside = new Bun.Glob('{plugins,skills}/*/docs');

const pages = Bun.serve({
  fetch: async (request, { url: { host } }) => {
    if (request.headers.get('host') !== host) {
      return new Response('forbidden', { status: FORBIDDEN });
    }

    const { pathname } = new URL(request.url);
    // read anew at each look: a run is there as soon as it ends
    if (pathname === '/runs.json') {
      const { runs, unread } = await readRuns(Bun.env['HOME'] ?? '', flowsIn('.'));
      return Response.json({ unread, versions: versionsOf(runs) });
    }
    const path = pathname.replace(/\/$/u, '/index.html');
    const { source, rest } =
      /^\/(?<source>(?:plugins|skills)\/[^/]+)\/(?<rest>.+)$/u.exec(path)?.groups ?? {};
    const file = Bun.file(source === undefined ? `docs${path}` : `${source}/docs/${rest}`);
    return (await file.exists())
      ? new Response(file)
      : new Response('not found', { status: MISSING });
  },
  hostname: '127.0.0.1',
  port: 0,
});

const watched = ['docs', ...beside.scanSync({ onlyFiles: false })].flatMap((directory) => [
  '--watch',
  directory,
]);
Bun.argv.splice(2, 0, pages.url.href, ...watched);
await import(Bun.resolveSync('@jlg/hud/serve', import.meta.dir));
