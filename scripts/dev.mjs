// Rebuilds dist/extension whenever a file under src/ changes, so you only click Reload in chrome://extensions.
// Chrome cannot reload an unpacked extension by itself; this removes the "forgot to rebuild" step.
import {execFileSync} from 'node:child_process';
import {watch} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const build = () => {
  const started = Date.now();
  try {
    execFileSync(process.execPath, ['scripts/build.mjs'], {cwd: root, stdio: 'ignore'});
    console.log(
      `${new Date().toLocaleTimeString()}  built dist/extension in ${Date.now() - started} ms. Click Reload in chrome://extensions.`,
    );
  } catch {
    console.error(`${new Date().toLocaleTimeString()}  build failed. Run "npm run build" to see the error.`);
  }
};

let timer;
watch(new URL('../src/', import.meta.url), {recursive: true}, (_, file) => {
  // The admin console is not part of the extension build.
  if (String(file).startsWith('admin-console')) return;
  clearTimeout(timer);
  timer = setTimeout(build, 200);
});

console.log('Watching src/ (extension and shared). Load dist/extension in Chrome, then edit.');
console.log('This does not open a browser. For the admin console run: npm run dev:console');
build();
