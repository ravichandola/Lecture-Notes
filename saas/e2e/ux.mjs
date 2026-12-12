// Isolated browser UX regression checks; no database or customer data required.
import { chromium } from "playwright-core";
import { readFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chromium", headless: true });
const shots = "/private/tmp/notestream-console-ux";
await mkdir(shots, { recursive: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const catalog = [
    "Study Studio",
    "NoteStream Player",
    "Exam Planner",
    "Hindi audio",
    "Exam Packs",
  ].map((label, i) => ({
    key: `feature${i}`,
    label,
    module: "Learning tools",
    available: true,
    free: i < 2,
    requires: i === 3 ? "feature1" : null,
  }));
  const rows = [
    "Acme Learning",
    "Design Academy",
    "Northstar Technologies",
  ].map((name, i) => ({
    id: `workspace${i}`,
    name,
    owner_email: `owner${i}@example.test`,
    kind: "company",
    plan: "company",
    members: 8,
    seats: 20,
    created_at: "2026-11-01",
  }));
  let failSearch = false;
  await page.route("http://console.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith("/api/")) {
      const body = route.request().postDataJSON() || {};
      if (path === "/api/admin/catalog")
        catalog.find((feature) => feature.key === body.feature).available =
          body.enabled;
      if (path === "/api/admin/plan")
        catalog.find((feature) => feature.key === body.feature).free =
          body.free;
      if (path === "/api/admin/directory" && failSearch) {
        failSearch = false;
        return route.fulfill({
          status: 503,
          json: { error: "Temporarily unavailable. Please try again." },
        });
      }
      const payload = {
        "/api/config": { configured: true },
        "/api/account": {
          operator: true,
          email: "admin@example.test",
          workspaces: [],
        },
        "/api/catalog": catalog,
        "/api/admin/activity-feed": (() => {
          const rows = [
            { id: 3, action: "invite.issued", details: { email: "new@example.test", role: "member" }, occurred_at: new Date().toISOString(), actor: "owner@example.test", workspace_name: "Acme Study" },
            { id: 2, action: "catalog.changed", details: { feature: "feature1", available: false }, occurred_at: new Date().toISOString(), actor: "admin@example.test" },
            { id: 1, action: "catalog.changed", details: { feature: "feature3", free: true }, occurred_at: "2026-11-01T10:00:00Z", actor: "admin@example.test" },
          ];
          const kindOf = (row) => (row.action === "invite.issued" ? "Members" : row.details.free !== undefined ? "Free plan" : "Availability");
          const kind = body.kind || "";
          const filtered = rows.filter((row) => !kind || kindOf(row) === kind);
          const counts = {};
          for (const row of rows) counts[kindOf(row)] = (counts[kindOf(row)] || 0) + 1;
          const limit = body.limit || 10;
          const offset = body.offset || 0;
          return { total: filtered.length, counts, rows: filtered.slice(offset, offset + limit) };
        })(),
        "/api/admin/activity": (() => {
          const days = Array.from({ length: 30 }, (_, i) => {
            const day = new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10);
            return {
              day,
              events: i % 4 === 0 ? { Availability: 2, Members: 1 } : i % 3 === 0 ? { Billing: 1 } : {},
              created: i % 5 === 0 ? 2 : 0,
            };
          });
          let total = 120;
          for (const day of days) { total += day.created; day.total = total; day.pro = day.created ? 40 : 42; }
          return { from: days[0].day, to: days.at(-1).day, days, workspaces: total, pro: 42 };
        })(),
        "/api/admin/directory": {
          counts: { companies: 3, personal: 128, pro: 42, suspended: 2 },
          total: body.search || body.kind === "personal" ? 0 : rows.length,
          workspaces: body.search || body.kind === "personal" ? [] : rows,
          audit: [],
        },
        "/api/workspace": {
          ...rows[0],
          status: "active",
          features: ["feature0"],
          overrides: {},
          members: [],
          invites: [],
          audit: [],
        },
        "/api/workspace/action": {},
      }[path];
      return route.fulfill({ json: payload ?? {} });
    }
    const file =
      path === "/brand.png"
        ? "icons/notestream-128.png"
        : path === "/"
          ? "saas/public/index.html"
          : ["/foundation.css", "/select.css", "/select.js", "/chart.js", "/dialog.js", "/search.js"].includes(path)
            ? `shared/design-system${path}`
            : `saas/public${path}`;
    try {
      await route.fulfill({
        body: await readFile(file),
        contentType: path.endsWith(".png")
          ? "image/png"
          : path.endsWith(".js")
            ? "text/javascript"
            : path.endsWith(".css")
              ? "text/css"
              : "text/html",
      });
    } catch {
      await route.fulfill({ status: 404, body: "" });
    }
  });
  await page.goto("http://console.test");
  await page
    .getByRole("heading", { name: "Workspaces", exact: true })
    .waitFor();
  await page.screenshot({
    path: `${shots}/desktop-directory.png`,
    fullPage: true,
  });
  await page.getByLabel("Search workspaces").fill("missing");
  // No Enter and no button: typing alone searches.
  await page.getByText("No workspaces found", { exact: true }).waitFor();
  await page.getByRole("heading", { name: "No matching workspaces" }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("name")), "search");
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await page.getByText("Acme Learning", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Personal", exact: true }).click();
  await page.getByRole("heading", { name: "No matching workspaces" }).waitFor();
  await page.getByRole("button", { name: "Company", exact: true }).click();
  await page.getByText("Acme Learning", { exact: true }).waitFor();
  await page.getByRole("button", { name: "All types", exact: true }).click();
  await page.getByText("Acme Learning", { exact: true }).waitFor();
  failSearch = true;
  await page.getByLabel("Search workspaces").press("Enter");
  await page.locator("#notice.error").waitFor();
  assert.equal(await page.getByLabel("Search workspaces").isEnabled(), true);
  await page
    .getByRole("button", { name: "+ New company", exact: true })
    .click();
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "H1");
  await page.screenshot({
    path: `${shots}/desktop-company.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "Back to workspaces" }).click();
  await page.getByRole("button", { name: "Open", exact: true }).first().click();
  assert.equal(
    await page
      .getByRole("button", { name: "Suspend workspace" })
      .evaluate((el) => el.classList.contains("ns-button--danger")),
    true,
  );
  await page.locator(".catalog-group > summary").filter({ hasText: "Learning tools" }).click();
  await page.waitForTimeout(700); // let the entry animation finish
  await page.screenshot({ path: `${shots}/desktop-workspace.png`, fullPage: true });
  const override = page.getByRole("combobox", { name: "Study Studio override" });
  assert.equal(await override.evaluate((el) => getComputedStyle(el).appearance), "base-select");
  await override.click();
  await page.screenshot({ path: `${shots}/feature-picker.png`, fullPage: true });
  await page.keyboard.press("Escape");
  await override.selectOption("false");
  await page.getByText("Workspace updated.", { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() =>
      document.activeElement.getAttribute("aria-label"),
    ),
    "Study Studio override",
  );
  await page
    .getByRole("button", { name: "Product catalog", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Product catalog", exact: true })
    .waitFor();
  await page.screenshot({
    path: `${shots}/desktop-catalog.png`,
    fullPage: true,
  });
  assert.equal(
    await page.getByLabel("Study Studio availability").isVisible(),
    false,
  );
  await page
    .locator(".catalog-group > summary")
    .filter({ hasText: "Learning tools" })
    .click();
  // click(), not uncheck(): a dismissed confirm leaves the box checked.
  await page.getByLabel("Study Studio availability").click();
  const dialog = page.getByRole("dialog", { name: "Disable this feature?" });
  await dialog.waitFor();
  assert.equal(
    await page.evaluate(() => document.activeElement.textContent),
    "Cancel",
  );
  await page.screenshot({ path: `${shots}/confirm-dialog.png` });
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  // The page redraws just after the dialog closes, so wait for the box to be checked again.
  await page
    .locator('input[aria-label="Study Studio availability"]:checked')
    .waitFor();
  await page.getByLabel("Study Studio availability").click();
  await dialog.getByRole("button", { name: "Disable" }).click();
  await page.getByText("4 of 5 features enabled", { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel("Study Studio availability").isChecked(),
    false,
  );
  await page.getByLabel("Study Studio availability").check();
  await page.getByText("5 of 5 features enabled", { exact: true }).waitFor();
  await page.getByLabel("NoteStream Player availability").click();
  assert.match(await dialog.innerText(), /Hindi audio will turn off too/);
  await dialog.getByRole("button", { name: "Disable" }).click();
  await page.getByText("3 of 5 features enabled", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Hindi audio availability").isDisabled(), true);
  await page.getByText("Off because NoteStream Player is disabled.").waitFor();
  await page.getByLabel("NoteStream Player availability").check();
  await page.getByText("5 of 5 features enabled", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Platform activity", exact: true }).click();
  await page.getByText("NoteStream Player disabled", { exact: true }).waitFor();
  await page.getByRole("heading", { name: "Today" }).waitFor();
  await page.waitForTimeout(600);
  // Overview: four KPIs choose the chart, and the numbers match the data (31 changes, 12 new, 42 Pro, 132 total).
  const kpi = (n) => page.locator(".kpi").nth(n);
  assert.equal(await kpi(0).locator(".kpi-value").innerText(), "31");
  assert.equal(await kpi(1).locator(".kpi-value").innerText(), "12");
  assert.equal(await kpi(2).locator(".kpi-value").innerText(), "42");
  assert.equal(await kpi(3).locator(".kpi-value").innerText(), "132");
  assert.equal(await kpi(0).getAttribute("aria-pressed"), "true");
  await kpi(2).click();
  assert.equal(await kpi(2).getAttribute("aria-pressed"), "true");
  await page.getByText("42 active now", { exact: false }).waitFor();
  await kpi(0).click();
  // Bars: 30 days; a bar picks the day, and its chip clears the filter.
  assert.equal(await page.locator(".main-chart .ns-col").count(), 30);
  assert.notEqual(await page.locator(".main-chart .ns-col").nth(12).evaluate((el) => el.style.getPropertyValue("--fill")), "");
  await page.locator(".main-chart .ns-col").nth(29).click();
  await page.locator(".day-chip").waitFor();
  assert.equal(await page.locator(".main-chart .ns-col.is-selected").count(), 1);
  await page.locator(".day-chip button").click();
  await page.locator(".day-chip").waitFor({ state: "detached" });
  // Daily numbers is a tab in the chart card, not a permanent table.
  await page.getByRole("button", { name: "Daily numbers", exact: true }).click();
  assert.equal(await page.locator(".daily-table tbody tr").count(), 30);
  await page.getByRole("button", { name: "Chart", exact: true }).click();
  // Expand opens the chart full screen; Escape closes it.
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  assert.equal(await page.locator(".main-chart.expanded").count(), 1);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".main-chart.expanded").count(), 0);
  // A row opens the details drawer; Escape closes it.
  await page.locator(".feed-row").first().click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${shots}/desktop-activity.png`, fullPage: true });
  await page.locator(".main-chart .ns-col").nth(26).hover();
  await page.waitForTimeout(450);
  await page.locator(".main-chart").screenshot({ path: `${shots}/chart-hover.png` });
  await page.screenshot({ path: `${shots}/desktop-activity-hover.png`, fullPage: true });
  await page.getByRole("button", { name: /^Free plan/ }).click();
  await page.getByText("Invitation created", { exact: true }).waitFor({ state: "detached" });
  await page.getByText("Hindi audio added to the Free plan", { exact: true }).waitFor();
  assert.equal(await page.getByText("NoteStream Player disabled", { exact: true }).count(), 0);
  await page.getByRole("button", { name: /^All/ }).click();
  // Workspace events are in the feed too, with their workspace name and their own filter.
  await page.getByText("Invitation created", { exact: true }).waitFor();
  await page.getByText("Acme Study", { exact: false }).first().waitFor();
  await page.getByRole("button", { name: /^Members/ }).click();
  await page.getByText("Hindi audio added to the Free plan", { exact: true }).waitFor({ state: "detached" });
  await page.getByText("Invitation created", { exact: true }).waitFor();
  assert.equal(await page.getByText("NoteStream Player disabled", { exact: true }).count(), 0);
  await page.getByRole("button", { name: /^All/ }).click();
  // The feed is paged: the footer says which rows are shown, and Rows per page changes the page size.
  await page.getByText("Showing 1–3 of 3", { exact: true }).waitFor();
  await page.getByLabel("Rows per page").selectOption("5");
  await page.getByText("Showing 1–3 of 3", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Next", exact: true }).isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "Previous", exact: true }).isDisabled(), true);
  for (const width of [390, 320, 768]) {
    await page.setViewportSize({ width, height: 850 });
    for (const name of ["Workspaces", "Product catalog", "Platform activity"]) {
      await page.getByRole("button", { name, exact: true }).click();
      await page.getByRole("heading", { name, exact: true }).waitFor();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${name} overflow at ${width}: ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll("body *")].filter((el) => el.getBoundingClientRect().right > innerWidth).map((el) => [el.className, el.getBoundingClientRect().right])))}`,
      );
      await page.waitForTimeout(600);
      await page.screenshot({
        path: `${shots}/${width}-${name.replaceAll(" ", "-")}.png`,
        fullPage: true,
      });
    }
    await page.getByRole("button", { name: "Workspaces", exact: true }).click();
    await page
      .getByRole("button", { name: "+ New company", exact: true })
      .click();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `Company form overflow at ${width}`,
    );
  }
  // Each page has its own address, and Back, Forward and refresh follow it.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Product catalog", exact: true }).click();
  await page.waitForURL("**/#/catalog");
  await page.getByRole("button", { name: "Platform activity", exact: true }).click();
  await page.waitForURL("**/#/activity");
  await page.goBack();
  await page.getByRole("heading", { name: "Product catalog", exact: true }).waitFor();
  await page.goForward();
  await page.getByRole("heading", { name: "Platform activity", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Platform activity", exact: true }).waitFor();
  await page.goto("http://console.test/#/workspaces/workspace0/members");
  await page.getByRole("heading", { name: "Members and invitations" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    `PASS: directory, empty state, filter reset, error recovery, focus, danger styling and responsive screens. Screenshots: ${shots}`,
  );
} finally {
  await browser.close();
}
