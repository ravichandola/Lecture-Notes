import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkPackage} from './check-remote-code.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'dist', 'extension');
const outdir = join(out, 'build');
const ext = join(root, 'src', 'extension');
const entryPoints = {
  panel: 'src/extension/ui/features/panel/panel.tsx',
  player: 'src/extension/ui/features/player/player.tsx',
  'whisper-worker': 'src/extension/backend/platform/local/whisper-worker.ts',
  print: 'src/extension/ui/features/exports/print.tsx',
  library: 'src/extension/ui/features/library/legacy-library.ts',
  study: 'src/extension/ui/features/study/study.tsx',
  history: 'src/extension/backend/database/history.ts',
  backup: 'src/extension/ui/features/backup/backup.tsx',
};
const designSystem = ['foundation.css', 'themes.css', 'select.css', 'select.js'];

// The ONNX Runtime files must come from the exact version transformers bundles, or the JS and WASM do not match.
const transformersPkg = JSON.parse(await readFile(join(root, 'node_modules/@huggingface/transformers/package.json')));
const ortDir = join(root, 'node_modules/onnxruntime-web');
const ortVersion = JSON.parse(await readFile(join(ortDir, 'package.json'))).version;
if (ortVersion !== transformersPkg.dependencies['onnxruntime-web']) {
  throw new Error(
    `onnxruntime-web ${ortVersion} does not match the ${transformersPkg.dependencies['onnxruntime-web']} that @huggingface/transformers needs. Run npm ci.`,
  );
}
const runtimeAssets = [
  ...['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'].map(name => ({
    src: join(ortDir, 'dist', name),
    dest: 'dist/extension/build/ort/' + name,
  })),
  ...['ffmpeg-core.js', 'ffmpeg-core.wasm'].map(name => ({
    src: join(root, 'node_modules/@ffmpeg/core/dist/esm', name),
    dest: 'dist/extension/build/ffmpeg/' + name,
  })),
];

// Chrome Web Store rejects packages that can load code from elsewhere, even as an unused fallback.
// These libraries default to CDN copies of their runtime; we always pass local URLs, so the defaults are cut out.
// Each patch must match exactly: if a library update changes the code, the build stops instead of shipping it.
const remoteFallbackPatches = [
  {
    file: 'node_modules/@ffmpeg/ffmpeg/dist/esm/const.js',
    find: 'export const CORE_URL = `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/umd/ffmpeg-core.js`;',
    replace: 'export const CORE_URL = "";',
  },
  {
    file: 'node_modules/@ffmpeg/ffmpeg/dist/esm/worker.js',
    find: '        if (!_coreURL)\n            _coreURL = CORE_URL;\n',
    replace: '        if (!_coreURL)\n            throw new Error("NoteStream: ffmpeg needs a local coreURL");\n',
  },
  {
    file: 'node_modules/@huggingface/transformers/dist/transformers.web.js',
    find: 'const wasmPathPrefix = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ONNX_ENV.versions.web}/dist/`;',
    replace: 'const wasmPathPrefix = "";',
  },
];
const noRemoteFallbacks = {
  name: 'no-remote-fallbacks',
  setup(pluginBuild) {
    for (const patch of remoteFallbackPatches) {
      const path = join(root, patch.file);
      pluginBuild.onLoad({filter: new RegExp('^' + path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')}, async () => {
        const source = await readFile(path, 'utf8');
        if (source.split(patch.find).length !== 2) {
          throw new Error(`${patch.file} changed: its remote fallback could not be removed. Update scripts/build.mjs.`);
        }
        return {contents: source.replace(patch.find, () => patch.replace), loader: 'js'};
      });
    }
  },
};

await mkdir(join(out, 'extension', 'styles'), {recursive: true});
execFileSync(
  process.execPath,
  [
    join(root, 'node_modules/@tailwindcss/cli/dist/index.mjs'),
    '-i',
    'src/extension/ui/styles/tailwind.css',
    '-o',
    'dist/extension/extension/styles/tailwind.css',
    '--minify',
  ],
  {cwd: root, stdio: 'inherit'},
);

const manifest = JSON.parse(await readFile(join(ext, 'manifest.json'), 'utf8'));
const accountUrl = process.env.NOTESTREAM_ACCOUNT_ORIGIN ? new URL(process.env.NOTESTREAM_ACCOUNT_ORIGIN) : null;
if (
  accountUrl &&
  !(
    /^https:$/.test(accountUrl.protocol) ||
    (accountUrl.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(accountUrl.hostname))
  )
) {
  throw new Error('NOTESTREAM_ACCOUNT_ORIGIN must use HTTPS, or HTTP on localhost.');
}
if (accountUrl) {
  manifest.optional_host_permissions.push(`${accountUrl.protocol}//${accountUrl.hostname}/*`);
  manifest.storage = {managed_schema: 'extension/workspace-policy.json'};
}
// Franchise-themed skins are off unless the build asks for them.
const franchiseDefine = {
  __NOTESTREAM_FRANCHISE_THEMES__: JSON.stringify(process.env.NOTESTREAM_FRANCHISE_THEMES === '1'),
};
const result = await build({
  absWorkingDir: root,
  entryPoints,
  define: {__NOTESTREAM_ACCOUNT_ORIGIN__: JSON.stringify(accountUrl?.origin || ''), ...franchiseDefine},
  outdir,
  chunkNames: 'shared/[name]-[hash]',
  bundle: true,
  splitting: true,
  format: 'esm',
  jsx: 'automatic',
  minify: true,
  target: 'chrome' + manifest.minimum_chrome_version,
  plugins: [noRemoteFallbacks],
  write: false,
  logLevel: 'info',
});
// The ffmpeg worker runs on its own, so it is bundled into one file rather than copied with its imports.
const ffmpegWorker = await build({
  absWorkingDir: root,
  entryPoints: {worker: 'node_modules/@ffmpeg/ffmpeg/dist/esm/worker.js'},
  outdir: join(outdir, 'ffmpeg'),
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'chrome' + manifest.minimum_chrome_version,
  plugins: [noRemoteFallbacks],
  write: false,
  logLevel: 'info',
});
const bootstrap = await build({
  absWorkingDir: root,
  entryPoints: {
    background: 'src/extension/backend/worker/background.ts',
    'theme-init': 'src/extension/ui/theme-init.ts',
  },
  outdir: join(out, 'extension'),
  define: franchiseDefine,
  bundle: true,
  format: 'iife',
  minify: true,
  target: 'chrome' + manifest.minimum_chrome_version,
  write: false,
  logLevel: 'info',
});
const files = [...result.outputFiles, ...ffmpegWorker.outputFiles, ...bootstrap.outputFiles].map(file => ({
  name: relative(root, file.path),
  contents: file.contents,
}));
const extraFiles = await Promise.all(
  runtimeAssets.map(async ({src, dest}) => ({
    name: dest,
    contents: await readFile(src),
  })),
);
const allFiles = [...files, ...extraFiles];

async function installBuild(files) {
  const sharedDir = join(outdir, 'shared');
  await mkdir(sharedDir, {recursive: true});
  // Rebuilt in full every time, so files from older builds (such as other ONNX Runtime variants) never ship.
  for (const dir of ['ort', 'ffmpeg']) {
    await rm(join(outdir, dir), {recursive: true, force: true});
    await mkdir(join(outdir, dir), {recursive: true});
  }
  const staging = await mkdtemp(join(outdir, '.staging-'));
  try {
    const stagedFiles = await Promise.all(
      files.map(async (file, index) => {
        const staged = join(staging, String(index));
        await writeFile(staged, file.contents);
        return {...file, staged};
      }),
    );
    // Publish the shared chunks before the stable filenames that load them.
    const isChunk = file => dirname(join(root, file.name)) === sharedDir;
    for (const file of [...stagedFiles.filter(isChunk), ...stagedFiles.filter(file => !isChunk(file))]) {
      await rename(file.staged, join(root, file.name));
    }
    const activeFiles = new Set(files.map(file => join(root, file.name)));
    for (const filename of await readdir(sharedDir)) {
      const path = join(sharedDir, filename);
      if (/^[\w-]+-[A-Z0-9]{8}\.js$/.test(filename) && !activeFiles.has(path)) await rm(path, {force: true});
    }
  } finally {
    await rm(staging, {recursive: true, force: true});
  }
}

// Everything that is not bundled: the manifest, icons, pages, styles and the shared design system.
// dist/extension mirrors the layout the pages and code expect, so it loads as-is in Chrome.
async function installStatic() {
  await mkdir(out, {recursive: true});
  await rm(join(out, 'extension', 'pages'), {recursive: true, force: true});
  await cp(join(ext, 'ui/pages'), join(out, 'extension/pages'), {
    recursive: true,
    filter: src => basename(src) !== 'legacy',
  });
  // Old addresses (saved links, bookmarks) forward to extension/pages/.
  await cp(join(ext, 'ui/pages/legacy'), out, {recursive: true});
  await cp(join(ext, 'ui/styles'), join(out, 'extension/styles'), {
    recursive: true,
    filter: src => basename(src) !== 'tailwind.css',
  });
  await cp(join(root, 'src/shared/icons'), join(out, 'icons'), {recursive: true});
  await mkdir(join(out, 'shared/design-system'), {recursive: true});
  for (const name of designSystem)
    await cp(join(root, 'src/shared/design-system', name), join(out, 'shared/design-system', name));
  for (const name of ['README.md', 'PRIVACY.md']) await cp(join(root, name), join(out, name));
  await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  if (accountUrl) await cp(join(ext, 'backend/workspace-policy.json'), join(out, manifest.storage.managed_schema));
}

async function packageBuild() {
  const staging = await mkdtemp(join(tmpdir(), 'notestream-build-'));
  try {
    const filename = 'NoteStream-Chrome-' + manifest.version + '.zip';
    const archive = join(staging, filename);
    const dist = join(root, 'dist');
    // Package from inside dist/extension so manifest.json sits at the ZIP root (required by Chrome Web Store).
    execFileSync('zip', ['-q', '-r', archive, '.', '-x', '*.DS_Store', 'icons/*.svg'], {cwd: out});
    await assertNoRemoteCode(archive);
    await cp(archive, join(dist, filename));
    console.log(join('dist', filename));
  } finally {
    await rm(staging, {recursive: true, force: true});
  }
}

async function assertNoRemoteCode(path) {
  const problems = await checkPackage(path);
  if (problems.length) {
    throw new Error(
      `${relative(root, path) || path} could load code from outside the package:\n  ${problems.join('\n  ')}`,
    );
  }
}

await installStatic();
await installBuild(allFiles);
await assertNoRemoteCode(out);
console.log(join('dist', 'extension'));
if (process.argv.includes('--package')) await packageBuild();
