// Staff invites, per-member access, the global catalog, removal, the Free plan and managed company devices.
import {
  EXT,
  consoleUser,
  createCompany,
  expect,
  finish,
  launchExtension,
  login,
  mail,
  openWorkspace,
  operator,
  panelSignIn,
  run,
  shots,
  sleep,
  sql,
  step,
  watch,
  openCatalogGroup,
  setOverride,
  acceptDialog,
} from './harness.mjs';

const company = 'Flow2 Co ' + run;
async function extension(name, managedWorkspace) {
  const {context} = await launchExtension(managedWorkspace);
  const page = await context.newPage();
  watch(page, name);
  await page.goto(EXT + '/extension/pages/panel.html');
  await sleep(1500);
  return {ctx: context, page};
}
async function state(page) {
  await page.reload();
  await sleep(2000);
  return {
    studio: await page.locator('#open-study').count(),
    player: await page.locator('#open-player').count(),
    blocked: await page.locator('main.workspace .empty h1').count(),
  };
}

const op = await operator();
const ownerInvite = await createCompany(op, company, 3);
const workspaceId = sql(`select id from notestream.workspaces where name='${company}'`);

const owner = await consoleUser('owner', ownerInvite);
await login(owner, mail('owner'));
await owner.getByRole('button', {name: 'Accept invitation'}).click();
await owner.getByText('Invitation accepted.').waitFor();

let staff;
await step('staff accepts the owner’s invite', async () => {
  await owner.getByRole('button', {name: 'Manage members'}).click();
  await owner.getByLabel('Invite email address').fill(mail('staff'));
  await owner.locator('[data-form=invite] button').click();
  const link = await owner.getByLabel('Invitation link').inputValue();
  staff = await consoleUser('staff', link);
  await login(staff, mail('staff'));
  await staff.getByRole('button', {name: 'Accept invitation'}).click();
  await staff.getByText('Invitation accepted.').waitFor();
  expect((await staff.getByRole('button', {name: 'Manage members'}).count()) === 0, 'plain member can manage members');
});
await step('a stranger cannot use someone else’s invite', async () => {
  await owner.getByLabel('Invite email address').fill(mail('third'));
  await owner.locator('[data-form=invite] button').click();
  await owner.getByText('Invitation created.').waitFor();
  const link = await owner.getByLabel('Invitation link').inputValue();
  const stranger = await consoleUser('stranger', link);
  await login(stranger, mail('stranger'));
  await stranger.getByRole('button', {name: 'Accept invitation'}).click();
  await stranger.locator('#notice.error').waitFor();
  return await stranger.locator('#notice').innerText();
});

let staffExt;
await step('staff signs in to the extension', async () => {
  staffExt = await extension('staff');
  await panelSignIn(staffExt.page, mail('staff'));
  const v = await state(staffExt.page);
  expect(v.studio && v.player && !v.blocked, JSON.stringify(v));
});
await step('per-member override affects only that member', async () => {
  await openWorkspace(op, company, 'Members');
  await op.locator('select[data-change=member]').selectOption({label: mail('staff')});
  await setOverride(op, 'Study Studio', 'false');
  await op.getByText('Workspace updated.').waitFor();
  const v = await state(staffExt.page);
  expect(!v.studio && v.player, 'staff ' + JSON.stringify(v));
  await owner.reload();
  await owner.getByRole('button', {name: 'My workspace'}).click();
  await owner.locator('.access-grid').waitFor();
  expect((await owner.locator('.access-grid').innerText()).includes('Study Studio'), 'owner lost Study Studio too');
  await setOverride(op, 'Study Studio', 'inherit');
  await sleep(1000);
  expect((await state(staffExt.page)).studio, 'not restored');
});
await step('global catalog switch removes a feature everywhere', async () => {
  try {
    await openCatalogGroup(op, 'NoteStream Player');
    await op.getByLabel('NoteStream Player availability').uncheck();
    await acceptDialog(op);
    await op.getByText('Product catalog updated.').waitFor();
    const v = await state(staffExt.page);
    expect(v.studio && !v.player, JSON.stringify(v));
    await op.getByLabel('NoteStream Player availability').check();
    await sleep(1000);
    expect((await state(staffExt.page)).player, 'not restored');
  } finally {
    sql("update notestream.features set available = true where key = 'player'");
  }
});
await step('removing a member drops them to the Free plan', async () => {
  await openWorkspace(op, company, 'Members');
  await op
    .locator('.feature-row', {hasText: mail('staff')})
    .getByRole('button', {name: 'Remove'})
    .first()
    .click();
  await acceptDialog(op);
  await op.getByText('Workspace updated.').waitFor();
  const v = await state(staffExt.page);
  expect(v.studio && v.player && !v.blocked, JSON.stringify(v));
  const left = sql(
    `select count(*) from notestream.members m join auth.users u on u.id=m.user_id where m.workspace_id='${workspaceId}' and u.email='${mail('staff')}'`,
  );
  expect(left === '0', 'still a member');
});
await step('personal Free workspace excludes paid features', async () => {
  const solo = await consoleUser('solo');
  await login(solo, mail('solo'));
  await solo.getByRole('button', {name: 'Create personal workspace'}).first().click();
  await solo.locator('.access-grid').waitFor();
  const chips = await solo.locator('.access-grid').innerText();
  expect(chips.includes('Study Studio'), chips);
  for (const paid of ['Exam Planner', 'Hindi audio', 'Advanced export'])
    expect(!chips.includes(paid), 'Free includes ' + paid);
});
await step('managed policy: signed out is blocked', async () => {
  const m = await extension('managed', workspaceId);
  const v = await state(m.page);
  await m.page.screenshot({path: shots + '/11-managed.png'});
  expect(v.blocked, JSON.stringify(v));
  await panelSignIn(m.page, mail('owner'), true);
  const after = await state(m.page);
  expect(!after.blocked && after.studio, 'company member ' + JSON.stringify(after));
  await m.ctx.close();
});
await step('managed policy: a non-member stays blocked', async () => {
  const m = await extension('outsider', workspaceId);
  await panelSignIn(m.page, mail('stranger'), true);
  const v = await state(m.page);
  await m.ctx.close();
  expect(v.blocked, JSON.stringify(v));
});
await step('the operator’s Free plan reaches signed-out users', async () => {
  const anonymous = await extension('anonymous');
  try {
    expect((await state(anonymous.page)).player, 'player missing at start');
    await openCatalogGroup(op, 'NoteStream Player');
    await op.getByLabel('NoteStream Player in Free plan').uncheck();
    await acceptDialog(op);
    await op.getByText('Product catalog updated.').waitFor();
    const off = await state(anonymous.page);
    expect(off.studio && !off.player, JSON.stringify(off));
    await op.getByLabel('NoteStream Player in Free plan').check();
    await sleep(1000);
    expect((await state(anonymous.page)).player, 'not restored');
  } finally {
    sql("update notestream.features set free = true where key = 'player'");
    await anonymous.ctx.close();
  }
});
await staffExt?.ctx.close();
await finish();
