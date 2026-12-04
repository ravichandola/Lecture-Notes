import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {cp, mkdir, mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
await rm(join(root, 'build'), {recursive: true, force: true});
const result = await build({
  absWorkingDir: root,
  entryPoints: {
    panel: 'src/panel.jsx',
    print: 'src/print.jsx',
    library: 'src/library.jsx',
    study: 'src/study.jsx',
    'legacy-cards': 'src/html-export.jsx',
  },
  outdir: 'build',
  chunkNames: 'shared/[name]-[hash]',
  bundle: true,
  splitting: true,
  format: 'esm',
  jsx: 'automatic',
  minify: true,
  target: 'chrome114',
  metafile: true,
  logLevel: 'info',
});

if (process.argv.includes('--package')) {
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  const staging = await mkdtemp(join(tmpdir(), 'lecture-notes-build-'));
  const release = join(staging, 'LectureNotes');
  const assets = [
    'manifest.json', 'background.js', 'panel.html', 'panel.css', 'theme-init.js', 'pdf-preview.html',
    'library.html', 'study.html', 'README.md', 'icons', 'print.html', 'print.js', 'cards.js', 'history.js',
    'languages.js', ...Object.keys(result.metafile.outputs),
  ];
  for (const asset of assets) {
    const destination = join(release, asset);
    await mkdir(dirname(destination), {recursive: true});
    await cp(join(root, asset), destination, {recursive: true});
  }
  const filename = 'LectureNotes-Chrome-' + manifest.version + '.zip';
  const temporaryArchive = join(staging, filename);
  execFileSync('zip', ['-q', '-r', temporaryArchive, 'LectureNotes'], {cwd: staging});
  const destination = join(root, filename);
  await cp(temporaryArchive, destination);
  console.log(relative(root, destination));
}
