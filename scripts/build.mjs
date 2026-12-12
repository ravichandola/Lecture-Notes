import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const outdir = join(root, 'build');
const entryPoints = {
  panel: 'src/features/panel/panel.tsx',
  player: 'src/features/player/player.tsx',
  'whisper-worker': 'src/platform/local/whisper-worker.ts',
  print: 'src/features/exports/print.tsx',
  library: 'src/features/library/legacy-library.ts',
  study: 'src/features/study/study.tsx',
  history: 'src/platform/storage/history.ts',
};
const runtimeAssets = [
  'manifest.json', 'shared/design-system/foundation.css', 'shared/design-system/themes.css', 'shared/design-system/select.css', 'shared/design-system/select.js', 'extension/styles', 'panel.html', 'player.html', 'pdf-preview.html',
  'library.html', 'study.html', 'README.md', 'PRIVACY.md', 'icons',
];
const ortAssets = [
  {
    src: 'node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs',
    dest: 'build/ort/ort-wasm-simd-threaded.jsep.mjs',
  },
  {
    src: 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm',
    dest: 'build/ort/ort-wasm-simd-threaded.jsep.wasm',
  },
  ...['worker.js', 'const.js', 'errors.js'].map(name => ({
    src: 'node_modules/@ffmpeg/ffmpeg/dist/esm/' + name,
    dest: 'build/ffmpeg/' + name,
  })),
  ...['ffmpeg-core.js', 'ffmpeg-core.wasm'].map(name => ({
    src: 'node_modules/@ffmpeg/core/dist/esm/' + name,
    dest: 'build/ffmpeg/' + name,
  })),
];

execFileSync(process.execPath, [join(root, 'node_modules/@tailwindcss/cli/dist/index.mjs'),
  '-i', 'src/ui/tailwind.css', '-o', 'extension/styles/tailwind.css', '--minify'], {cwd: root, stdio: 'inherit'});

const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
const accountUrl = process.env.NOTESTREAM_ACCOUNT_ORIGIN ? new URL(process.env.NOTESTREAM_ACCOUNT_ORIGIN) : null;
if (accountUrl && !(/^https:$/.test(accountUrl.protocol) ||
    (accountUrl.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(accountUrl.hostname)))) {
  throw new Error('NOTESTREAM_ACCOUNT_ORIGIN must use HTTPS, or HTTP on localhost.');
}
if (accountUrl) {
  manifest.optional_host_permissions.push(`${accountUrl.protocol}//${accountUrl.hostname}/*`);
  manifest.storage = { managed_schema: 'extension/workspace-policy.json' };
}
const result = await build({
  absWorkingDir: root,
  entryPoints,
  define: { __NOTESTREAM_ACCOUNT_ORIGIN__: JSON.stringify(accountUrl?.origin || '') },
  outdir,
  chunkNames: 'shared/[name]-[hash]',
  bundle: true,
  splitting: true,
  format: 'esm',
  jsx: 'automatic',
  minify: true,
  target: 'chrome' + manifest.minimum_chrome_version,
  write: false,
  logLevel: 'info',
});
const bootstrap = await build({
  absWorkingDir: root,
  entryPoints: {
    background: 'src/extension/background.ts',
    'theme-init': 'src/extension/theme-init.ts',
  },
  outdir: join(root, 'extension'),
  bundle: true,
  format: 'iife',
  minify: true,
  target: 'chrome' + manifest.minimum_chrome_version,
  write: false,
  logLevel: 'info',
});
const files = [
  ...result.outputFiles,
  ...bootstrap.outputFiles,
].map(file => ({ name: relative(root, file.path), contents: file.contents }));
const extraFiles = await Promise.all(ortAssets.map(async ({ src, dest }) => ({
  name: dest,
  contents: await readFile(join(root, src)),
})));
const allFiles = [...files, ...extraFiles];

async function installBuild(files) {
  const sharedDir = join(outdir, 'shared');
  await mkdir(sharedDir, { recursive: true });
  await mkdir(join(outdir, 'ort'), { recursive: true });
  await mkdir(join(outdir, 'ffmpeg'), { recursive: true });
  const staging = await mkdtemp(join(outdir, '.staging-'));
  try {
    const stagedFiles = await Promise.all(files.map(async (file, index) => {
      const staged = join(staging, String(index));
      await writeFile(staged, file.contents);
      return { ...file, staged };
    }));
    // Publish the shared chunks before the stable filenames that load them.
    const isChunk = file => dirname(join(root, file.name)) === sharedDir;
    for (const file of [...stagedFiles.filter(isChunk), ...stagedFiles.filter(file => !isChunk(file))]) {
      await rename(file.staged, join(root, file.name));
    }
    const activeFiles = new Set(files.map(file => join(root, file.name)));
    for (const filename of await readdir(sharedDir)) {
      const path = join(sharedDir, filename);
      if (/^[\w-]+-[A-Z0-9]{8}\.js$/.test(filename) && !activeFiles.has(path)) await rm(path, { force: true });
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function packageBuild(files, archiveRequested) {
  const staging = await mkdtemp(join(tmpdir(), 'notestream-build-'));
  try {
    const release = join(staging, 'NoteStream');
    await mkdir(release, { recursive: true });
    for (const asset of runtimeAssets) {
      await cp(join(root, asset), join(release, asset), { recursive: true });
    }
    for (const file of files) {
      const destination = join(release, file.name);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, file.contents);
    }
    const filename = 'NoteStream-Chrome-' + manifest.version + '.zip';
    const archive = join(staging, filename);
    if (accountUrl) {
      await writeFile(join(release, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
      const policy = manifest.storage.managed_schema;
      await cp(join(root, policy), join(release, policy));
    }
    const dist = join(root, 'dist');
    await mkdir(dist, { recursive: true });
    if (!archiveRequested) {
      await cp(release, join(dist, 'NoteStream'), { recursive: true });
      console.log(join('dist', 'NoteStream'));
      return;
    }
    // Package from inside release/ so manifest.json sits at the ZIP root (required by Chrome Web Store).
    execFileSync('zip', ['-q', '-r', archive, '.', '-x', '*.DS_Store', 'icons/*.svg'], { cwd: release });
    await cp(archive, join(dist, filename));
    console.log(join('dist', filename));
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

await installBuild(allFiles);
const archiveRequested = process.argv.includes('--package');
if (accountUrl || archiveRequested) await packageBuild(allFiles, archiveRequested);
