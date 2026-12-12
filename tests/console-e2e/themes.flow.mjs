// The Themes tab: who sees it, the workspace default, member overrides with a lock, and a failed save.
import { consoleUser, createCompany, expect, finish, login, mail, openWorkspace, operator, run, shots, sleep, sql, step } from './harness.mjs';

const company = 'Flow4 Co ' + run;
const op = await operator();
const ownerInvite = await createCompany(op, company, 3);
const workspaceId = sql(`select id from notestream.workspaces where name='${company}'`);
const owner = await consoleUser('owner', ownerInvite);
await login(owner, mail('owner'));
await owner.getByRole('button', { name: 'Accept invitation' }).click();
await owner.getByText('Invitation accepted.').waitFor();
const ownerId = sql(`select id from auth.users where email='${mail('owner')}'`);

// Every save request the operator's page sends, newest last.
const saves = [];
op.on('request', request => { if (request.url().endsWith('/api/admin/theme')) saves.push(request.postDataJSON()); });
// Waits for the request and for the page to finish (the console marks #app busy while a save runs), then checks the notice.
const lastSave = async (count, notice) => {
  for (let i = 0; i < 20 && saves.length < count; i++) await sleep(100);
  expect(saves.length === count, `expected ${count} saves, saw ${saves.length}`);
  await op.waitForFunction(() => !document.querySelector('#app').hasAttribute('aria-busy'));
  if (notice) {
    const text = await op.locator('#notice').innerText();
    expect(text === notice, `notice: ${text}`);
  }
  return saves.at(-1);
};
const same = (actual, wanted) => expect(JSON.stringify(actual) === JSON.stringify(wanted), `sent ${JSON.stringify(actual)}`);
const row = user => sql(`select skin || ':' || locked from notestream.theme_assignments where workspace_id='${workspaceId}' and user_id ${user ? `='${user}'` : 'is null'}`);

await step('no Themes tab for a personal workspace', async () => {
  const solo = await consoleUser('solo');
  await login(solo, mail('solo'));
  await solo.getByRole('button', { name: 'Create personal workspace' }).first().click();
  await solo.locator('.access-grid').waitFor();
  await openWorkspace(op, mail('solo'));
  await op.getByRole('button', { name: 'Members', exact: true }).waitFor();
  expect(await op.getByRole('button', { name: 'Themes', exact: true }).count() === 0, 'personal workspace shows Themes');
});
await step('the company owner sees the Themes tab', async () => {
  await owner.getByRole('button', { name: 'Manage members' }).click();
  await owner.getByRole('button', { name: 'Themes', exact: true }).click();
  await owner.getByRole('heading', { name: 'Member themes' }).waitFor();
  expect(owner.url().endsWith(`#/workspaces/${workspaceId}/themes`), owner.url());
});
await step('the workspace default saves with the right request', async () => {
  await openWorkspace(op, company, 'Themes');
  await op.locator('.theme-option', { hasText: 'Golden Boughs' }).click();
  same(await lastSave(1, 'Workspace default saved.'), { workspace: workspaceId, user: null, skin: 'erdtree-gold', locked: false });
  await op.getByLabel('Lock the workspace default for everyone').check();
  same(await lastSave(2, 'Workspace default saved.'), { workspace: workspaceId, user: null, skin: 'erdtree-gold', locked: true });
  expect(row(null) === 'erdtree-gold:true', 'stored ' + row(null));
});
await step('a member override and its lock save', async () => {
  const select = op.getByLabel(`Theme for ${mail('owner')}`, { exact: true });
  const lock = op.getByLabel(`Lock theme for ${mail('owner')}`);
  expect(await lock.isDisabled(), 'lock enabled before an override');
  await select.selectOption('vice-horizon');
  same(await lastSave(3, 'Member theme saved.'), { workspace: workspaceId, user: ownerId, skin: 'vice-horizon', locked: false });
  expect(await lock.isEnabled(), 'lock still disabled');
  await lock.check();
  same(await lastSave(4, 'Member theme saved.'), { workspace: workspaceId, user: ownerId, skin: 'vice-horizon', locked: true });
  expect(row(ownerId) === 'vice-horizon:true', 'stored ' + row(ownerId));
  expect((await select.locator('option', { hasText: 'Franchise' }).count()) === 0, 'franchise themes are offered');
  expect((await select.locator('option[value="web-verse"]').count()) === 0, 'Web-Verse is offered');
  await op.locator('.theme-table').scrollIntoViewIfNeeded();
  await op.locator('main.workspace').screenshot({ path: shots + '/themes.png' });
});
await step('choosing Workspace default clears the row and disables Lock', async () => {
  await op.getByLabel(`Theme for ${mail('owner')}`, { exact: true }).selectOption('');
  same(await lastSave(5, 'Member theme saved.'), { workspace: workspaceId, user: ownerId, skin: null, locked: false });
  const lock = op.getByLabel(`Lock theme for ${mail('owner')}`);
  expect(await lock.isDisabled() && !await lock.isChecked(), 'lock still usable');
  expect(row(ownerId) === '', 'row left behind');
});
await step('a failed save puts the control back and shows the error', async () => {
  await op.route('**/api/admin/theme', route => route.fulfill({ status: 400, contentType: 'application/json', body: '{"error":"Simulated failure."}' }));
  try {
    await op.getByLabel(`Theme for ${mail('owner')}`, { exact: true }).selectOption('cosmic-desk');
    await op.locator('#notice.error', { hasText: 'Simulated failure.' }).waitFor();
    expect(await op.getByLabel(`Theme for ${mail('owner')}`, { exact: true }).inputValue() === '', 'select kept the failed value');
    expect(await op.getByLabel(`Lock theme for ${mail('owner')}`).isDisabled(), 'lock enabled after failure');
    expect(row(ownerId) === '', 'row stored despite failure');
  } finally { await op.unroute('**/api/admin/theme'); }
});
await step('a franchise theme is rejected, and a stored one shows as unset', async () => {
  const status = await op.evaluate(async body => (await fetch('/api/admin/theme',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status,
  { workspace: workspaceId, user: null, skin: 'gotham-noir', locked: false });
  expect(status === 400, 'status ' + status);
  sql(`update notestream.theme_assignments set skin='gotham-noir' where workspace_id='${workspaceId}' and user_id is null`);
  expect(row(null) === 'gotham-noir:true', 'seeded ' + row(null));
  await op.reload();
  await op.getByRole('heading', { name: 'Member themes' }).waitFor();
  expect(await op.locator('input[name="theme-default"][value=""]').isChecked(), 'No default not selected');
  expect(await op.getByLabel('Lock the workspace default for everyone').isDisabled(), 'lock usable for a hidden theme');
  expect(await op.getByLabel(`Theme for ${mail('owner')}`, { exact: true }).inputValue() === '', 'member select');
});
await finish();
