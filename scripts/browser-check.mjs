// Runs the demo page in Chromium, Firefox, WebKit and WebKit on an iPhone
// profile: keyboard and touch selection, fails-quietly behaviour, the dist
// IIFE bundle, and axe scans. Run it through scripts/browser-check.sh.
import { chromium, firefox, webkit, devices } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import { readFileSync } from "node:fs";

const REPO = process.env.REPO ?? "/repo";
const BASE = process.env.BASE ?? "http://host.docker.internal:5173";
const LIVE = process.env.ENDPOINT ?? "";
const KEY = process.env.KEY ?? "kbo_pk_test_local";
const NAME_Q = process.env.NAME_Q ?? "electr";
const NUM_Q = process.env.NUM_Q ?? "0403.170.701";
const NUM_VAT = process.env.NUM_VAT ?? "BE0403170701";
const demoUrl = (endpoint) => `${BASE}/demo/?key=${KEY}&endpoint=${encodeURIComponent(endpoint)}`;
const DEMO = LIVE ? demoUrl(LIVE) : `${BASE}/demo/`;
const DEAD = demoUrl("http://127.0.0.1:9/v1/autocomplete");
const sample = JSON.parse(readFileSync(`${REPO}/demo/sample.json`, "utf8"));

const targets = [
  { label: "Chromium", type: chromium, ctx: {} },
  { label: "Firefox", type: firefox, ctx: {} },
  { label: "WebKit", type: webkit, ctx: {} },
  { label: "WebKit iPhone 15", type: webkit, ctx: devices["iPhone 15"], touch: true },
];
const only = process.env.ONLY?.split(",");
const report = [];
let failures = 0;

function check(r, name, ok, detail = "") {
  r.checks.push({ name, ok: !!ok, detail });
  if (!ok) failures++;
}

async function axe(page, r, state) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const res = await new AxeBuilder({ page }).analyze();
  r.axe[state] = res.violations.map((x) => ({
    id: x.id,
    impact: x.impact,
    tags: x.tags.filter((g) => /^wcag\d/.test(g) || g === "best-practice"),
    targets: x.nodes.map((n) => n.target.join(" ")),
    summary: x.nodes[0]?.failureSummary ?? "",
  }));
  if (r.axe[state].some((v) => v.tags.some((g) => g.startsWith("wcag")))) failures++;
}

async function typeInto(page, sel, text, touch) {
  const input = page.locator(sel);
  if (touch) await input.tap();
  else await input.click();
  await input.fill("");
  await input.pressSequentially(text, { delay: 30 });
}

async function widgetOf(page, sel) {
  const id = await page.locator(sel).getAttribute("aria-controls");
  const list = page.locator(`#${id}`);
  return { list, options: list.locator("[role=option]"), popup: list.locator("xpath=..") };
}

async function pick(page, w, touch) {
  if (touch) return w.options.first().tap();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
}

async function checkDemo(context, r, touch) {
  const page = await context.newPage();
  const warnings = [];
  page.on("console", (m) => ["warning", "error"].includes(m.type()) && warnings.push(m.text()));
  page.on("pageerror", (e) => warnings.push(`pageerror: ${e.message}`));
  await page.goto(DEMO);
  check(r, "demo has the declarative input", (await page.locator("#company[data-kbo-autocomplete][role=combobox]").count()) === 1);
  check(r, "demo has the programmatic input", (await page.locator("#fr-company[role=combobox]").count()) === 1);
  await axe(page, r, "closed");

  const w = await widgetOf(page, "#company");
  const input = page.locator("#company");
  await typeInto(page, "#company", NAME_Q, touch);
  await w.options.first().waitFor({ timeout: 5000 });
  const n = await w.options.count();
  check(r, `"${NAME_Q}" shows results`, n > 0, `${n} results`);
  check(r, "aria-expanded is true when open", (await input.getAttribute("aria-expanded")) === "true");
  await axe(page, r, "open");
  const box = await w.popup.boundingBox();
  const vp = page.viewportSize();
  check(r, "popup fits the viewport width", box && box.x >= 0 && box.x + box.width <= vp.width + 1, JSON.stringify(box));
  const optBox = await w.options.first().boundingBox();
  check(r, "options are at least 44 px tall", optBox && optBox.height >= 43.5, `${optBox?.height}px`);

  const picked = (await w.options.first().locator(".kbo-ac-name").textContent()).trim();
  if (touch) {
    await w.options.first().tap();
  } else {
    await page.keyboard.press("ArrowDown");
    await axe(page, r, "highlighted");
    const a1 = await input.getAttribute("aria-activedescendant");
    await page.keyboard.press("ArrowDown");
    const a2 = await input.getAttribute("aria-activedescendant");
    await page.keyboard.press("ArrowUp");
    const a3 = await input.getAttribute("aria-activedescendant");
    check(r, "ArrowDown and ArrowUp move the highlight", a1?.endsWith("opt-0") && (n < 2 || a2?.endsWith("opt-1")) && a3?.endsWith("opt-0"), `${a1} ${a2} ${a3}`);
    check(r, "the highlighted option has aria-selected", (await w.options.first().getAttribute("aria-selected")) === "true");
    await page.keyboard.press("Enter");
  }
  const vals = await page.evaluate(() =>
    Object.fromEntries(["company", "vat", "street", "zipcode", "city", "country"].map((i) => [i, document.getElementById(i).value])),
  );
  check(r, `${touch ? "a tap" : "Enter"} fills the fields`, vals.company === picked && /^BE\d{10}$/.test(vals.vat) && vals.street && vals.zipcode && vals.city && vals.country === "BE", JSON.stringify(vals));
  check(r, "the list closes after a pick", !(await w.list.isVisible()));
  check(r, "focus stays on the input", (await page.evaluate(() => document.activeElement?.id)) === "company");

  await typeInto(page, "#company", NUM_Q, touch);
  await w.options.first().waitFor({ timeout: 5000 });
  check(r, `"${NUM_Q}" shows one highlighted result`, (await w.options.count()) === 1 && (await w.options.first().getAttribute("aria-selected")) === "true");
  if (touch) await w.options.first().tap();
  else await page.keyboard.press("Enter");
  check(r, "a number pick fills the VAT number", (await page.locator("#vat").inputValue()) === NUM_VAT, await page.locator("#vat").inputValue());

  await typeInto(page, "#company", NAME_Q, touch);
  await w.options.first().waitFor({ timeout: 5000 });
  await page.keyboard.press("Escape");
  check(r, "Escape closes and keeps the text", !(await w.list.isVisible()) && (await input.getAttribute("aria-expanded")) === "false" && (await input.inputValue()) === NAME_Q);
  await page.keyboard.press("ArrowDown");
  check(r, "ArrowDown reopens the list", await w.list.isVisible());
  if (touch) {
    await page.locator("#city").tap();
    check(r, "a tap elsewhere closes the list", !(await w.list.isVisible()));
  } else {
    await page.keyboard.press("Tab");
    check(r, "Tab closes and moves to the next field", !(await w.list.isVisible()) && (await page.evaluate(() => document.activeElement?.id)) === "vat");
  }

  const fr = await widgetOf(page, "#fr-company");
  let lang = null;
  page.on("request", (q) => q.url().includes("/v1/autocomplete") && (lang = new URL(q.url()).searchParams.get("lang")));
  await typeInto(page, "#fr-company", NAME_Q, touch);
  await fr.options.first().waitFor({ timeout: 5000 });
  const credit = await fr.popup.locator(".kbo-ac-credit").textContent();
  check(r, "the programmatic widget is in French", credit.includes("BCE") && (!LIVE || lang === "fr"), `lang=${lang} credit=${credit}`);
  await pick(page, fr, touch);
  const ev = await page.locator("#event").textContent();
  check(r, "the programmatic pick fires kbo:select", ev.includes("kbo:select") && ev.includes('"vat_number"'));
  check(r, "no console warnings or errors", warnings.length === 0, warnings.join(" | "));
  await page.close();
}

async function checkUnreachable(context, r, touch) {
  const page = await context.newPage();
  const warnings = [];
  page.on("console", (m) => m.type() === "warning" && warnings.push(m.text()));
  await page.goto(DEAD);
  await typeInto(page, "#company", `${NAME_Q}abel`, touch);
  await page.waitForTimeout(1500);
  const w = await widgetOf(page, "#company");
  check(r, "API unreachable: no list, the text stays", !(await w.list.isVisible()) && (await page.locator("#company").inputValue()) === `${NAME_Q}abel`);
  check(r, "API unreachable: a console warning", warnings.some((m) => m.includes("firmatlas-autocomplete")), warnings.join(" | "));
  if (!touch) {
    await page.keyboard.press("Tab");
    await page.keyboard.type("BE0123456789");
    check(r, "API unreachable: the form works by keyboard", (await page.locator("#vat").inputValue()) === "BE0123456789");
  }
  await page.close();
}

async function checkRefused(context, r, touch) {
  const page = await context.newPage();
  const warnings = [];
  let calls = 0;
  page.on("console", (m) => m.type() === "warning" && warnings.push(m.text()));
  await page.route("**/v1/autocomplete**", (route) => {
    calls++;
    return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: { code: "origin_not_allowed", message: "This key is not allowed for this origin." } }) });
  });
  await page.goto(demoUrl(`${BASE}/v1/autocomplete`));
  await typeInto(page, "#company", NAME_Q, touch);
  await page.waitForTimeout(800);
  await page.locator("#company").pressSequentially("abel", { delay: 30 });
  await page.waitForTimeout(800);
  check(r, "key refused: one request, then a plain field", calls === 1 && (await page.locator("#company").inputValue()) === `${NAME_Q}abel` && warnings.some((m) => m.includes("normal input")), `calls=${calls}`);
  await page.close();
}

async function checkIife(context, r, touch) {
  const page = await context.newPage();
  const endpoint = LIVE || `${BASE}/v1/autocomplete`;
  const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>IIFE check</title></head><body><main>
<label>Company <input id="company" data-kbo-autocomplete data-kbo-key="${KEY}" data-kbo-endpoint="${endpoint}" data-kbo-fill-vat="#vat" data-kbo-fill-city="#city"></label>
<label>VAT <input id="vat"></label><label>City <input id="city"></label></main>
<script src="/dist/firmatlas-autocomplete.iife.js" defer></script></body></html>`;
  await page.route(`${BASE}/iife-check.html`, (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.route(`${BASE}/dist/firmatlas-autocomplete.iife.js`, (route) =>
    route.fulfill({ contentType: "text/javascript", body: readFileSync(`${REPO}/dist/firmatlas-autocomplete.iife.js`, "utf8") }),
  );
  await page.route("**/v1/autocomplete**", async (route) => {
    if (LIVE) return route.fulfill({ response: await route.fetch() });
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ data: sample["nl|electrabel"] }) });
  });
  await page.goto(`${BASE}/iife-check.html`);
  const w = await widgetOf(page, "#company");
  await typeInto(page, "#company", NAME_Q, touch);
  await w.options.first().waitFor({ timeout: 5000 });
  await pick(page, w, touch);
  check(r, "dist IIFE bundle: a declarative pick fills VAT and city", /^BE\d{10}$/.test(await page.locator("#vat").inputValue()) && (await page.locator("#city").inputValue()) !== "");
  await page.close();
}

for (const t of targets) {
  if (only && !only.includes(t.label)) continue;
  const browser = await t.type.launch();
  const r = { browser: t.label, version: browser.version(), checks: [], axe: {} };
  try {
    const context = await browser.newContext(t.ctx);
    await checkDemo(context, r, t.touch);
    await checkUnreachable(context, r, t.touch);
    await checkRefused(context, r, t.touch);
    await checkIife(context, r, t.touch);
  } catch (e) {
    failures++;
    r.error = String(e.stack ?? e);
  }
  await browser.close();
  report.push(r);
}

if (process.env.JSON) console.log(JSON.stringify(report, null, 2));
for (const r of report) {
  const bad = r.checks.filter((c) => !c.ok);
  console.log(`${r.browser} ${r.version}: ${r.checks.length - bad.length}/${r.checks.length} checks pass`);
  for (const b of bad) console.log(`  FAIL ${b.name} ${b.detail}`);
  if (r.error) console.log(`  ERROR ${r.error.split("\n")[0]}`);
  for (const [state, v] of Object.entries(r.axe)) {
    console.log(`  axe, list ${state}: ${v.map((x) => `${x.id} (${x.impact}, ${x.tags.join(" ")}) on ${x.targets.join(", ")}`).join("; ") || "no violations"}`);
  }
}
process.exit(failures ? 1 : 0);
