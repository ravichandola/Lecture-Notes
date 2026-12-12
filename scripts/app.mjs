// One command for the whole app on this machine: admin console, local database and the extension.
//
//   npm run app -- you@example.com   start everything; that account becomes the platform operator
//   npm run app                      start everything
//   npm run app -- stop              stop the console and database (the data is kept)
import {execFileSync} from 'node:child_process';
import {cpSync, existsSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = join(root, '.env.saas');
const run = (command, args, env) =>
  execFileSync(command, args, {cwd: root, stdio: 'inherit', env: {...process.env, ...env}});
const consoleScript = (...args) => run('bash', ['scripts/console.sh', ...args], {NO_OPEN: '1'});
const setting = name => new RegExp('^' + name + '=(.*)$', 'm').exec(readFileSync(envFile, 'utf8'))?.[1] ?? '';

const argument = process.argv[2];
if (argument === 'stop') {
  consoleScript('stop');
  process.exit(0);
}

consoleScript(...(argument ? [argument] : []));
const url = 'http://localhost:' + (setting('NOTESTREAM_PORT') || '8787');

console.log('\n▶ Building the extension for the local console');
// The test browser loads its own copy: Chrome derives the extension ID from the folder, so the path stays fixed.
const extension = join(root, 'dist', 'app-extension');
try {
  run('node', ['scripts/build.mjs'], {NOTESTREAM_ACCOUNT_ORIGIN: url});
  rmSync(extension, {recursive: true, force: true});
  cpSync(join(root, 'dist', 'extension'), extension, {recursive: true});
} finally {
  // dist/extension is what your own Chrome loads; put the normal build back.
  run('node', ['scripts/build.mjs'], {NOTESTREAM_ACCOUNT_ORIGIN: ''});
}

if (!existsSync(chromium.executablePath())) run('npx', ['playwright-core', 'install', 'chromium']);

console.log('\n▶ Opening the app in a separate test browser (your own Chrome is not touched)');
const context = await chromium.launchPersistentContext(join(homedir(), '.notestream', 'app-profile'), {
  channel: 'chromium',
  headless: false,
  viewport: null,
  args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
});
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
const origin = 'chrome-extension://' + new URL(worker.url()).host;

// The console only answers extensions it has been told about.
if (!setting('NOTESTREAM_EXTENSION_ORIGINS').split(',').includes(origin)) {
  const origins = [...setting('NOTESTREAM_EXTENSION_ORIGINS').split(',').filter(Boolean), origin].join(',');
  const rest = readFileSync(envFile, 'utf8')
    .split('\n')
    .filter(line => line && !line.startsWith('NOTESTREAM_EXTENSION_ORIGINS='));
  writeFileSync(envFile, [...rest, 'NOTESTREAM_EXTENSION_ORIGINS=' + origins, ''].join('\n'));
  run('docker', ['compose', '-f', 'deploy/compose.yaml', '--env-file', '.env.saas', 'up', '-d', '--wait']);
}

const pages = [origin + '/extension/pages/study.html', url, 'http://127.0.0.1:55324'];
const first = context.pages()[0] ?? (await context.newPage());
await first.goto(pages[0]);
for (const address of pages.slice(1)) await (await context.newPage()).goto(address);

console.log(`
▶ NoteStream is open
  Study Studio:   ${pages[0]}
  Admin console:  ${url}
  Sign-in codes:  ${pages[2]}
  Notes: open a YouTube or Udemy lecture in that browser and click the NoteStream icon.
  Close the browser or press Ctrl+C to quit. "npm run app -- stop" also stops the console and database.`);
await new Promise(resolve => context.on('close', resolve));
