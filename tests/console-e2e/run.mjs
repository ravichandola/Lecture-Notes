// Builds an extension wired to the test console, runs each flow in its own process, then restores the normal build.
// Needs Docker with the local stack (`supabase start`), applied migrations and .env.saas.
import { execFileSync, spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const build = env => execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'ignore', env: { ...process.env, ...env } });
const extension = await mkdtemp(join(tmpdir(), 'notestream-extension-'));
let failed = false;
try {
  try {
    build({ NOTESTREAM_ACCOUNT_ORIGIN: 'http://localhost:8799' });
    await cp(join(root, 'dist/extension'), extension, { recursive: true });
  } finally {
    // Put dist/extension back to the build without an account origin.
    build({ NOTESTREAM_ACCOUNT_ORIGIN: '' });
  }
  // The permission prompt cannot be answered headlessly, so the test copy is granted the console origin.
  const manifestPath = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.host_permissions = [...manifest.host_permissions || [], 'http://localhost/*'];
  await writeFile(manifestPath, JSON.stringify(manifest));
  const flows = process.argv.slice(2).length ? process.argv.slice(2) : ['console', 'members', 'billing', 'themes'];
  for (const flow of flows) {
    console.log(`\n# ${flow}`);
    const result = spawnSync(process.execPath, [join(root, `tests/console-e2e/${flow}.flow.mjs`)], {
      stdio: 'inherit', timeout: 480000, env: { ...process.env, NS_E2E_EXTENSION: extension },
    });
    failed ||= result.status !== 0;
  }
} finally {
  await rm(extension, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
