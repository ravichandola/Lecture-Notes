// Company sale to extension access: invite, seats, overrides, suspension and sign-out.
import { BASE, EXT, consoleUser, createCompany, expect, finish, launchExtension, login, mail, operator, panelSignIn, run, shots, sleep, step, watch, setOverride, acceptDialog } from './harness.mjs';

const company = 'Flow Co ' + run;
const op = await operator();
let invite;
await step('operator creates a company (2 seats)', async () => { invite = await createCompany(op, company, 2); });
let owner;
await step('owner accepts the invitation', async () => {
  owner = await consoleUser('owner', invite);
  await login(owner, mail('owner'));
  await owner.getByRole('button', { name: 'Accept invitation' }).click();
  await owner.getByText('Invitation accepted.').waitFor();
  const chips = await owner.locator('.chips').innerText();
  expect(chips.includes('Exam Planner') && !chips.includes('Exam Packs'), 'unexpected chips: ' + chips);
  await owner.screenshot({ path: shots + '/03-owner-account.png', fullPage: true });
});
await step('seat limit: one staff invite allowed, the next refused', async () => {
  await owner.getByRole('button', { name: 'Manage members' }).click();
  await owner.getByLabel('Invite email address').fill(mail('staff'));
  await owner.locator('[data-form=invite] button').click();
  await owner.getByLabel('Invitation link').waitFor();
  await owner.getByLabel('Invite email address').fill(mail('extra'));
  await owner.locator('[data-form=invite] button').click();
  await owner.locator('#notice.error').waitFor();
  await owner.screenshot({ path: shots + '/04-members.png', fullPage: true });
  return await owner.locator('#notice').innerText();
});

const { context: ctx } = await launchExtension();
const panel = await ctx.newPage(); watch(panel, 'panel');
const player = await ctx.newPage(); watch(player, 'player');
async function view() {
  await panel.reload(); await sleep(1500);
  await player.goto(EXT + '/player.html'); await sleep(1500);
  return {
    studio: await panel.locator('#open-study').count(),
    playerButton: await panel.locator('#open-player').count(),
    panelBlocked: await panel.getByText('This feature is unavailable').count(),
    playerBlocked: await player.getByText('This feature is unavailable').count(),
  };
}
await step('extension signs in and shows the company workspace', async () => {
  await panel.goto(EXT + '/panel.html');
  await panelSignIn(panel, mail('owner'));
  const name = await panel.getByLabel('Active workspace').locator('option:checked').innerText();
  expect(name.includes(company), 'selected: ' + name);
  const v = await view();
  expect(v.studio && v.playerButton && !v.panelBlocked && !v.playerBlocked, JSON.stringify(v));
});
async function openAccess() {
  await op.getByRole('button', { name: 'Workspaces', exact: true }).click();
  await op.getByLabel('Search workspaces').fill(company);
  await op.locator('[data-form=search] button:not([type=button])').click();
  await op.getByRole('row', { name: new RegExp(company) }).getByRole('button').click();
  await op.getByRole('button', { name: /^(Feature )?access$/i }).first().click();
}
async function override(label, value) {
  await setOverride(op, label, value);
  await op.getByText('Workspace updated.').waitFor();
}
await step('operator turns Study Studio off → extension hides it', async () => {
  await openAccess();
  await op.screenshot({ path: shots + '/07-access.png', fullPage: true });
  await override('Study Studio', 'false');
  const v = await view(); expect(!v.studio && v.playerButton, JSON.stringify(v));
  await override('Study Studio', 'inherit');
  const back = await view(); expect(back.studio, 'not restored ' + JSON.stringify(back));
});
await step('operator turns NoteStream Player off → button hidden, page blocked', async () => {
  await override('NoteStream Player', 'false');
  const v = await view(); await player.screenshot({ path: shots + '/08-player-blocked.png' });
  expect(!v.playerButton && v.playerBlocked, JSON.stringify(v));
  await override('NoteStream Player', 'inherit');
});
await step('suspend blocks the extension, reactivate restores it', async () => {
  await op.getByRole('button', { name: 'Suspend workspace' }).click();
  await acceptDialog(op);
  await op.getByRole('button', { name: 'Reactivate workspace' }).waitFor();
  const v = await view(); await panel.screenshot({ path: shots + '/09-suspended.png' });
  expect(v.panelBlocked && v.playerBlocked, JSON.stringify(v));
  await op.getByRole('button', { name: 'Reactivate workspace' }).click();
  await acceptDialog(op);
  await op.getByRole('button', { name: 'Suspend workspace' }).waitFor();
  const back = await view(); expect(!back.panelBlocked && back.studio, JSON.stringify(back));
});
await step('signing out returns to the Free plan', async () => {
  await op.getByRole('button', { name: 'Suspend workspace' }).click();
  await acceptDialog(op);
  await op.getByRole('button', { name: 'Reactivate workspace' }).waitFor();
  await view();
  await panel.getByRole('button', { name: 'Sign out' }).click();
  await sleep(1500);
  const v = await view();
  await op.getByRole('button', { name: 'Reactivate workspace' }).click();
  await acceptDialog(op);
  expect(v.studio && v.playerButton && !v.panelBlocked && !v.playerBlocked, JSON.stringify(v));
  return 'free features after sign-out';
});
await step('console on a phone-width screen', async () => {
  await owner.setViewportSize({ width: 390, height: 800 });
  await owner.reload(); await owner.locator('.shell').waitFor();
  await owner.screenshot({ path: shots + '/10-mobile.png', fullPage: true });
  const w = await owner.evaluate(() => document.documentElement.scrollWidth);
  expect(w <= 390, 'horizontal overflow ' + w);
});
await ctx.close();
await finish();
