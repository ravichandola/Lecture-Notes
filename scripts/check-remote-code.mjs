// Fails when a built extension (folder or ZIP) could load code from outside the package, which the
// Chrome Web Store rejects under Manifest V3. Remote data (Gemini API calls, Whisper model weights) is allowed.
//
//   node scripts/check-remote-code.mjs dist/extension
//   node scripts/check-remote-code.mjs dist/NoteStream-Chrome-2.0.2.zip
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp, readdir, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {extname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Hosts that serve JavaScript or WebAssembly packages. Any mention in the package is treated as a code fallback.
const CODE_HOSTS = [
  'unpkg.com',
  'jsdelivr.net',
  'cdnjs.cloudflare.com',
  'esm.sh',
  'esm.run',
  'skypack.dev',
  'jspm.io',
  'jspm.dev',
  'ajax.googleapis.com',
  'code.jquery.com',
  'raw.githubusercontent.com',
  'githack.com',
  'statically.io',
  'deno.land',
];
const TEXT = new Set(['.js', '.mjs', '.cjs', '.html', '.json', '.css']);
export const REQUIRED_RUNTIME = [
  'build/whisper-worker.js',
  'build/ort/ort-wasm-simd-threaded.asyncify.mjs',
  'build/ort/ort-wasm-simd-threaded.asyncify.wasm',
  'build/ffmpeg/worker.js',
  'build/ffmpeg/ffmpeg-core.js',
  'build/ffmpeg/ffmpeg-core.wasm',
];
const hostPattern = new RegExp(
  '(?:https?:)?//(?:[a-z0-9-]+\\.)*(?:' + CODE_HOSTS.map(h => h.replace(/\./g, '\\.')).join('|') + ')\\b',
  'gi',
);
// A remote URL ending in a script or WebAssembly file, or remote code handed straight to a loader.
const codeUrlPattern = /https?:\/\/[^\s"'`<>()]+?\.(?:m?js|cjs|wasm)(?=[\s"'`<>()?#]|$)/gi;
const loaderPattern =
  /(?:importScripts\s*\(|import\s*\(|<script[^>]*\bsrc\s*=|new\s+(?:Shared)?Worker\s*\()\s*["'`]\s*(?:https?:)?\/\//gi;
const ALLOWED_CSP = new Set(["'self'", "'wasm-unsafe-eval'", "'none'"]);

async function listFiles(dir) {
  const entries = await readdir(dir, {recursive: true, withFileTypes: true});
  return entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));
}

function checkCsp(policy, where, problems) {
  for (const directive of policy.split(';')) {
    const [name, ...sources] = directive.trim().split(/\s+/);
    if (!name) continue;
    for (const source of sources) {
      if (!ALLOWED_CSP.has(source)) problems.push(`manifest.json: ${where} ${name} allows ${source}`);
    }
  }
}

function checkManifest(manifest, root, problems) {
  const csp = manifest.content_security_policy ?? {};
  if (typeof csp === 'string') problems.push('manifest.json: content_security_policy must be the Manifest V3 object');
  else {
    for (const [where, policy] of Object.entries(csp)) checkCsp(policy, where, problems);
  }
  const local = [
    manifest.background?.service_worker,
    manifest.side_panel?.default_path,
    ...Object.values(manifest.icons ?? {}),
    ...Object.values(manifest.action?.default_icon ?? {}),
    ...(manifest.content_scripts ?? []).flatMap(script => [...(script.js ?? []), ...(script.css ?? [])]),
  ].filter(Boolean);
  for (const path of local) {
    if (/^[a-z]+:/i.test(path) || path.startsWith('//')) problems.push(`manifest.json: ${path} is not a package file`);
    else if (!existsSync(join(root, path))) problems.push(`manifest.json: ${path} is missing from the package`);
  }
}

/** Returns the problems found in an unpacked extension folder; empty when it is compliant. */
export async function findRemoteCode(root) {
  const problems = [];
  if (!existsSync(join(root, 'manifest.json'))) return ['manifest.json is not at the package root'];
  checkManifest(JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8')), root, problems);
  for (const path of REQUIRED_RUNTIME) {
    if (!existsSync(join(root, path))) problems.push(`${path} is missing: the runtime must ship in the package`);
  }
  for (const file of await listFiles(root)) {
    const name = relative(root, file);
    const isText = TEXT.has(extname(file).toLowerCase());
    // Binaries are read as latin1 so readable strings inside WebAssembly are still searched.
    const content = await readFile(file, isText ? 'utf8' : 'latin1');
    const patterns = isText ? [hostPattern, codeUrlPattern, loaderPattern] : [hostPattern];
    for (const pattern of patterns) {
      for (const match of content.matchAll(pattern)) problems.push(`${name}: remote code reference ${match[0]}`);
    }
  }
  return problems;
}

/** Checks a folder or a ZIP made by `npm run package`. */
export async function checkPackage(path) {
  if (!path.endsWith('.zip')) return findRemoteCode(path);
  const dir = await mkdtemp(join(tmpdir(), 'notestream-check-'));
  try {
    execFileSync('unzip', ['-q', path, '-d', dir]);
    return await findRemoteCode(dir);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2] ?? fileURLToPath(new URL('../dist/extension', import.meta.url));
  const problems = await checkPackage(target);
  if (problems.length) {
    console.error(`✖ ${target} could load code from outside the package:\n  ` + problems.join('\n  '));
    process.exit(1);
  }
  console.log(`✔ ${target}: no remotely hosted code`);
}
