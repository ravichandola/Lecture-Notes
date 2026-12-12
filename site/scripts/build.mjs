import {cp, readFile, writeFile} from 'node:fs/promises';

const source = new URL('../public/', import.meta.url);
const output = new URL('../dist/', import.meta.url);
await cp(source, output, {recursive: true});
const accountOrigin = process.env.NOTESTREAM_ACCOUNT_ORIGIN;
if (accountOrigin) {
  const url = new URL(accountOrigin);
  if (url.protocol !== 'https:') throw new Error('The public NoteStream account origin must use HTTPS.');
  const homepage = new URL('index.html', output);
  const html = await readFile(homepage, 'utf8');
  await writeFile(
    homepage,
    html.replace('<!-- notestream-subscription-link -->', `<a href="${url.origin}/#subscribe">Subscription</a>`),
  );
}
