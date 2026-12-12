// One-time help for an install that was loaded from the repository root, before the extension moved to
// dist/extension. Chrome ties saved lectures to that folder's path, so only an extension loaded from the same
// folder can read them. This writes a tiny temporary manifest.json there that opens the backup page.
//
//   npm run backup:old-install              write it
//   npm run backup:old-install -- --remove  delete it when the backup is downloaded
import {execFileSync} from 'node:child_process';
import {readFileSync, rmSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = root + 'manifest.json';

if (process.argv.includes('--remove')) {
  rmSync(target, {force: true});
  console.log('Removed the temporary manifest.json.');
} else {
  execFileSync(process.execPath, ['scripts/build.mjs'], {cwd: root, stdio: 'ignore'});
  const {version} = JSON.parse(readFileSync(root + 'src/extension/manifest.json', 'utf8'));
  writeFileSync(
    target,
    JSON.stringify(
      {
        manifest_version: 3,
        name: 'NoteStream (backup only)',
        version,
        permissions: ['storage'],
        options_ui: {page: 'dist/extension/extension/pages/backup.html', open_in_tab: true},
      },
      null,
      2,
    ) + '\n',
  );
  console.log(`Temporary manifest.json written. Now, in chrome://extensions:
  1. Click Reload on the OLD NoteStream. Do not click Remove: that deletes its lectures.
  2. Click Details, then "Extension options".
  3. Click "Download backup".
  4. Click "Load unpacked", choose ${root}dist/extension
  5. In the new install: Study Studio > Manage library > Backup & restore > choose the file.
Then run: npm run backup:old-install -- --remove`);
}
