import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { fixture } from "./screenshot-data.mjs";
import { mockTauri } from "./screenshot-ipc.mjs";

const port = Number(process.env.MINTNOTES_SCREENSHOT_PORT ?? 1427);
const url = `http://127.0.0.1:${port}`;
const out = new URL("../docs/screenshots/", import.meta.url);
const seed = fixture();
const npm = spawn(
  process.platform === "win32" ? "npm.cmd" : "npm",
  ["run", "dev", "--", "--host", "127.0.0.1", "--port", String(port)],
  { detached: process.platform !== "win32", stdio: "inherit" },
);
function stop() {
  if (npm.exitCode !== null || !npm.pid) return;
  if (process.platform !== "win32") process.kill(-npm.pid, "SIGTERM");
  else npm.kill();
}
let browser;
try {
  for (let i = 0; ; i++) {
    if (npm.exitCode !== null || i > 120)
      throw new Error("Vite did not start.");
    if (
      await fetch(url)
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await mkdir(out, { recursive: true });
  const binary =
    process.env.MINTNOTES_CHROMIUM ??
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  browser = await chromium.launch({
    executablePath: binary,
    headless: true,
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    colorScheme: "dark",
  });
  const asset = await context.newPage();
  await asset.setContent(
    `<!doctype html><body style="margin:0;background:#1e1f22;color:#f3f4f6;font:15px monospace"><section style="padding:16px 20px;background:#25262a">Sprint validation · local test</section><pre style="padding:4px 20px;line-height:1.65"><span style="color:#9bdcbc">✓</span> accepts an end date after the start\n<span style="color:#e9be6d">×</span> rejects a reversed date range\n\nExpected: "End date must follow start date"\nReceived: Sprint created</pre>`,
  );
  const screenshot = await asset
    .locator("body")
    .screenshot({
      clip: { x: 0, y: 0, width: 560, height: 185 },
      animations: "disabled",
    })
    .catch(() =>
      asset.screenshot({
        clip: { x: 0, y: 0, width: 560, height: 185 },
        animations: "disabled",
      }),
    );
  await asset.close();
  await context.addInitScript(mockTauri, {
    ...seed,
    image: "data:image/png;base64," + screenshot.toString("base64"),
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error(error);
  });
  await page.goto(url);
  const nav = (name) =>
    page
      .getByRole("navigation", { name: "Workspace" })
      .getByRole("button", { name, exact: true });
  const settings = () =>
    page.getByRole("button", { name: "Settings", exact: true }).click();
  const top = page.locator(".topbar");
  async function shot(name, p = page) {
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({
      path: new URL(name, out).pathname,
      animations: "disabled",
    });
    console.log(name);
  }
  async function theme(value, returnTo) {
    await settings();
    await page.getByRole("button", { name: value, exact: true }).click();
    if (returnTo) await nav(returnTo).click();
  }

  await nav("Coding").click();
  // Creation uses a context-specific form. A backward move accepts an empty reason.
  await top.getByRole("button", { name: /New Task/ }).click();
  await page.getByRole("dialog", { name: "New Coding Task" }).waitFor();
  await page.keyboard.press("Escape");
  const ticketFilters = page.locator(
    '.filter-chips[aria-label="Ticket filters"]',
  );
  const openFilter = ticketFilters.getByRole("button", {
    name: "Open",
    exact: true,
  });
  await openFilter.click();
  const openTicket = page.getByRole("button", {
    name: /Verify the keyboard path on Linux/,
  });
  await openTicket.waitFor();
  await page
    .getByRole("button", { name: /Allow to create a new Sprint/ })
    .waitFor({ state: "hidden" });
  await page
    .getByRole("textbox", { name: "Ticket title" })
    .fill("Check the Open filter");
  await page.getByRole("button", { name: "Add ticket", exact: true }).click();
  const newTicket = page.getByRole("button", {
    name: "Check the Open filter",
    exact: true,
  });
  await newTicket.waitFor();
  const stage = page.getByRole("combobox", { name: "Stage", exact: true });
  assert.equal(await stage.inputValue(), "open");
  await stage.selectOption("in_progress");
  await newTicket.waitFor({ state: "hidden" });
  await stage.selectOption("open");
  await newTicket.waitFor();
  await ticketFilters.getByRole("button", { name: "All", exact: true }).click();
  await page
    .getByRole("button", { name: /Allow to create a new Sprint/ })
    .click();
  const current = page.locator(".current-comment");
  await current.getByText("Tested on commit", { exact: false }).waitFor();
  await page
    .getByRole("button", { name: "Resolve & Next", exact: true })
    .click();
  await current
    .getByText(
      "Please add acceptance criteria to stories you resolve in the future.",
      { exact: true },
    )
    .waitFor();
  await page
    .getByRole("button", { name: "Resolve & Next", exact: true })
    .click();
  await current
    .getByText("Bitte künftig Start- und Enddatum gemeinsam validieren.", {
      exact: true,
    })
    .waitFor();
  await page
    .getByRole("button", { name: "Resolve last comment", exact: true })
    .click();
  await page.getByText("All 7 resolved locally", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: /XIVY-12309 Clean up sprint date validation/ })
    .click();
  await page
    .getByRole("combobox", { name: "Stage", exact: true })
    .selectOption("in_progress");
  await page.getByRole("dialog", { name: "Move task back" }).waitFor();
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () =>
      document.querySelector('select[aria-label="Stage"]')?.value ===
      "in_progress",
  );
  // Start a fresh IPC fixture before generating the gallery.
  await page.reload();
  await nav("Coding").click();
  await page.getByRole("heading", { name: "Open Comments" }).waitFor();
  await shot("01-coding-3pane-dark.png");
  await theme("Light", "Coding");
  await shot("02-coding-3pane-light.png");
  await theme("Dark", "Coding");

  await page
    .getByRole("button", { name: /XIVY-12309 Clean up sprint date validation/ })
    .click();
  await page.getByRole("button", { name: /Move back to Working/ }).waitFor();
  await page
    .getByRole("checkbox", { name: "Resolve comment", exact: true })
    .first()
    .waitFor();
  await shot("03-coding-ready-for-merge-late-comment.png");
  await top.getByRole("button", { name: "Board", exact: true }).click();
  await page
    .getByRole("button", {
      name: /XIVY-12188 Stabilize issue attachment names/,
    })
    .click();
  await page.getByText("All 2 resolved locally", { exact: true }).waitFor();
  await shot("04-coding-board-view.png");
  await top.getByRole("button", { name: "List", exact: true }).click();

  await nav("General").click();
  await shot("05-general-dark.png");
  await theme("Light", "General");
  await shot("06-general-light.png");
  await theme("Dark", "Coding");

  await page.evaluate((html) => {
    window.fixtureClipboard = { html, text: "GitHub XIVY-12345 Pull request" };
  }, seed.prHtml);
  await top.getByRole("button", { name: "Smart Paste", exact: true }).click();
  await page
    .getByText("1 new · 1 already imported · 1 updated", { exact: true })
    .waitFor();
  await page
    .getByRole("heading", { name: "Tips & Suggestions Detected" })
    .waitFor();
  await shot("07-smart-paste-comment-dedupe.png");
  await page.keyboard.press("Escape");

  const jira = await readFile(
    new URL("../src/lib/__tests__/jira-full.html", import.meta.url),
    "utf8",
  );
  await page.evaluate((html) => {
    window.fixtureClipboard = { html, text: "Jira XIVY-12345" };
  }, jira);
  await top.getByRole("button", { name: "Smart Paste", exact: true }).click();
  await page.getByText("Detected · Jira Story", { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel("Title", { exact: true }).inputValue(),
    "Allow to create a new Sprint",
  );
  assert.equal(
    await page
      .getByRole("dialog", { name: "Smart Paste" })
      .getByLabel("Ticket key", { exact: true })
      .inputValue(),
    "XIVY-12345",
  );
  await shot("08-jira-auto-fill-preview.png");
  await page.keyboard.press("Escape");

  await nav("Tips").click();
  await shot("09-tips-dark.png");
  await theme("Light", "Tips");
  await shot("10-tips-light.png");
  await theme("Dark", "Upcoming");
  await shot("11-upcoming-list.png");
  await page.getByRole("button", { name: "Calendar", exact: true }).click();
  await page.locator(".calendar-grid").waitFor();
  await shot("12-upcoming-calendar.png");
  await nav("Trash").click();
  await page
    .getByRole("button", { name: "Old sprint planning screenshot" })
    .click();
  await page.getByRole("img", { name: "Pasted screenshot" }).waitFor();
  await shot("13-trash-and-pasted-image.png");

  const popup = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    colorScheme: "dark",
  });
  await popup.addInitScript(mockTauri, { ...seed, image: "" });
  const reminder = await popup.newPage();
  await reminder.goto(url + "?window=reminder");
  await reminder.getByText("MintNotes Reminder", { exact: true }).waitFor();
  await reminder.addStyleTag({
    content: `#root{justify-content:flex-end;align-items:flex-end;padding:20px 24px}.reminder-card{width:422px;height:218px;min-height:0;align-self:flex-end}`,
  });
  await shot("14-notification-60s-popup.png", reminder);
  await popup.close();

  await page.keyboard.press("Control+k");
  await page.getByRole("textbox", { name: "Search MintNotes" }).fill("sprint");
  await page.locator(".commands button").first().waitFor();
  await shot("15-search-ctrl-k.png");
  await page.keyboard.press("Escape");
  await nav("Coding").click();
  await page.keyboard.press("Control+Space");
  await page.getByRole("dialog", { name: "Quick Actions" }).waitFor();
  await shot("16-quick-actions-ctrl-space.png");
  await page.keyboard.press("Escape");

  await settings();
  await shot("17-settings.png");
  await page.getByText("Custom Pages", { exact: true }).click();
  await page
    .getByRole("button", { name: "Add Custom Page", exact: true })
    .click();
  await page.getByRole("dialog", { name: "Add Custom Page" }).waitFor();
  assert.match(
    await page.evaluate(() => window.fixtureCopied),
    /What custom page do you want to add to MintNotes/,
  );
  await page
    .getByRole("textbox", { name: "Custom Page HTML" })
    .fill(seed.pageHtml);
  await page
    .getByRole("button", { name: "Update preview", exact: true })
    .click();
  const preview = page.frameLocator('iframe[title="Custom Page preview"]');
  await preview.getByRole("heading", { name: "Focus Scratchpad" }).waitFor();
  await preview.getByRole("button", { name: "Save focus" }).click();
  await preview.getByText("Saved locally", { exact: true }).waitFor();
  await shot("18-custom-page-builder-and-live-page.png");
  await page
    .getByRole("dialog", { name: "Add Custom Page" })
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await nav("Focus Scratchpad").click();
  const custom = page.frameLocator('iframe[title="Focus Scratchpad"]');
  await custom.getByRole("heading", { name: "Focus Scratchpad" }).waitFor();
  await custom
    .getByRole("textbox", { name: "Current focus" })
    .fill("Read the new comments");
  await custom.getByRole("button", { name: "Save focus" }).click();
  await custom.getByText("Saved locally", { exact: true }).waitFor();
  await nav("Coding").click();
  await nav("Focus Scratchpad").click();
  await custom.getByRole("textbox", { name: "Current focus" }).waitFor();
  await page.waitForFunction(
    () =>
      document
        .querySelector('iframe[title="Focus Scratchpad"]')
        ?.getAttribute("sandbox") === "allow-scripts",
  );
  assert.equal(
    await custom.getByRole("textbox", { name: "Current focus" }).inputValue(),
    "Read the new comments",
  );

  await settings();
  await page
    .getByRole("switch", { name: "Enable AI Agent Integration" })
    .check();
  await top.getByRole("button", { name: "AI Agent", exact: true }).click();
  await page.getByRole("textbox", { name: "AI actions JSON" }).fill(seed.agent);
  await page
    .getByRole("button", { name: "Review actions", exact: true })
    .click();
  await page.getByRole("heading", { name: "Review & Diff" }).waitFor();
  await shot("19-ai-agent-modal.png");
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  stop();
}
