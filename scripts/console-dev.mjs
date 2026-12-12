// Admin console for development, on the local database only.
//
//   npm run dev:console      (same as npm run console:dev)
//
// Saving a stylesheet swaps it in place, saving page code reloads the browser, and saving
// backend/server.mjs restarts the server. First-time setup is still `npm run console -- you@example.com`.
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, watch, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
const fail = message => {
  console.error('✖ ' + message);
  process.exit(1);
};

let env;
try {
  env = parseEnv(readFileSync(join(root, '.env.saas'), 'utf8'));
} catch {
  fail('.env.saas is missing. Run "npm run console" once first.');
}
const database = URL.parse(env.SUPABASE_URL || '');
if (!database || !['127.0.0.1', 'localhost', 'host.docker.internal'].includes(database.hostname)) {
  fail('The dev server only works with the local database. SUPABASE_URL in .env.saas is not local.');
}
// .env.saas names the host as Docker sees it. This server runs directly on the machine.
database.hostname = '127.0.0.1';
const port = env.NOTESTREAM_PORT || '8787';
Object.assign(process.env, env, {
  SUPABASE_URL: database.origin,
  PORT: port,
  NOTESTREAM_PUBLIC_ORIGIN: `http://localhost:${port}`,
});

// The Docker console uses the same port. Using one address keeps sign-ins and the extension working.
try {
  execFileSync('docker', ['compose', '-f', 'deploy/compose.yaml', '--env-file', '.env.saas', 'stop', 'console'], {
    cwd: root,
    stdio: 'ignore',
  });
} catch {
  /* Docker is not running, so nothing holds the port. */
}

const {server} = await import('../src/admin-console/backend/server.mjs');
const [serve] = server.listeners('request');
const clients = new Set();
const version = {boot: Date.now(), page: 0, style: 0};
const send = response => response.write(`data: ${JSON.stringify(version)}\n\n`);

const client = `let seen;
new EventSource('/dev/changes').onmessage = ({data}) => {
  const next = JSON.parse(data);
  if (seen && (next.boot !== seen.boot || next.page !== seen.page)) location.reload();
  else if (seen && next.style !== seen.style) {
    for (const link of document.querySelectorAll('link[rel=stylesheet]')) link.href = link.getAttribute('href').split('?')[0] + '?v=' + next.style;
  }
  seen = next;
};
`;

server.removeAllListeners('request');
server.on('request', (request, response) => {
  const path = request.url.split('?')[0];
  if (path === '/dev/changes') {
    response.writeHead(200, {'content-type': 'text/event-stream', 'cache-control': 'no-store'});
    clients.add(response);
    request.on('close', () => clients.delete(response));
    return send(response);
  }
  if (path === '/dev/reload.js') {
    response.writeHead(200, {'content-type': 'text/javascript', 'cache-control': 'no-store'});
    return response.end(client);
  }
  // Add the reload script to the page. Every other header, including the security policy, stays the server's own.
  if (path === '/') {
    const end = response.end.bind(response);
    response.end = body => end(String(body).replace('</head>', '<script src="/dev/reload.js"></script></head>'));
  }
  serve(request, response);
});

let timer;
const changed = new Set();
for (const folder of ['src/admin-console/ui', 'src/shared/design-system']) {
  watch(join(root, folder), {recursive: true}, (_, file) => {
    changed.add(String(file).endsWith('.css') ? 'style' : 'page');
    clearTimeout(timer);
    timer = setTimeout(() => {
      for (const kind of changed) version[kind]++;
      changed.clear();
      clients.forEach(send);
    }, 100);
  });
}

server.once('error', error => fail(error.code === 'EADDRINUSE' ? `Port ${port} is already in use.` : error.message));
server.listen(Number(port), '127.0.0.1', () => {
  console.log(`▶ Console (dev) on http://localhost:${port}, database ${database.origin}`);
  openPages();
});

// Opens the console and the local inbox (Inbucket, three ports above the Supabase API), where sign-in codes arrive.
// Opened once per "npm run dev:console", not again each time the server restarts after a code change.
async function openPages() {
  const inbox = `http://127.0.0.1:${Number(database.port) + 3}`;
  console.log(`▶ Local inbox (sign-in codes) at ${inbox}`);
  let databaseUp = true;
  try {
    await fetch(inbox, {signal: AbortSignal.timeout(1500)});
  } catch {
    databaseUp = false;
    console.log('  (not reachable: run "npm run console" once to start the local database and mail)');
  }
  if (process.env.NOTESTREAM_NO_OPEN) return;
  const marker = join(tmpdir(), `notestream-dev-opened-${process.ppid}`);
  if (existsSync(marker)) return;
  writeFileSync(marker, '');
  for (const address of [`http://localhost:${port}`, ...(databaseUp ? [inbox] : [])]) {
    const opener =
      process.platform === 'darwin'
        ? ['open', [address]]
        : process.platform === 'win32'
          ? ['cmd', ['/c', 'start', '', address]]
          : ['xdg-open', [address]];
    try {
      execFileSync(opener[0], opener[1], {stdio: 'ignore'});
    } catch {
      /* the address above still works */
    }
  }
}
