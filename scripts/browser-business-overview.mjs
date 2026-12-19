import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const resolve = createRequire(import.meta.url).resolve;
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const imported = await import(
  pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright')).href
);
const { chromium } = imported.default || imported;
const dotenv = (
  await import(pathToFileURL(resolve('dotenv', { paths: [path.join(repo, 'apps/api')] })).href)
).default;
const env = dotenv.parse(
  fs.readFileSync(process.env.DOCCRM_BROWSER_ENV_FILE || path.join(repo, '.env')),
);
const base = process.env.DOCCRM_BROWSER_BASE_URL || 'http://127.0.0.1:5173';
const output =
  process.env.DOCCRM_BROWSER_OUTPUT ||
  path.join(repo, 'docs/testing/business-overview-browser-artifacts');
fs.mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.DOCCRM_BROWSER_CHANNEL || 'msedge',
  headless: true,
});
const page = await browser.newPage({
  viewport: { width: 1920, height: 1200 },
  timezoneId: 'Asia/Shanghai',
});
page.setDefaultTimeout(20000);
const passed = [],
  layouts = [],
  errors = [];
const pass = (name) => {
  passed.push(name);
  console.log('PASS ' + name);
};
page.on('pageerror', (error) => errors.push(error.message));
let phase = 'login';

function isOverview(response) {
  return new URL(response.url()).pathname === '/api/v1/business-overview';
}
async function openOverview() {
  const waiting = page.waitForResponse(isOverview);
  await page.goto(base + '/business-overview');
  const response = await waiting;
  assert.equal(response.status(), 200);
  const result = await response.json();
  assert.equal(result.code, 0);
  await page.locator('.overview-masonry').waitFor();
  return result.data;
}

async function geometry() {
  return page.locator('.overview-masonry').evaluate((root) => {
    const columns = [...root.querySelectorAll('.overview-masonry__column')];
    const cards = columns.flatMap((column) => [...column.children]);
    const box = root.getBoundingClientRect();
    const issues = [];
    for (const column of columns) {
      const items = [...column.children];
      items.forEach((card, index) => {
        const rect = card.getBoundingClientRect();
        const previous = items[index - 1]?.getBoundingClientRect();
        if (previous && Math.abs(rect.top - previous.bottom - 16) > 1) issues.push('vertical gap');
        if (rect.left < box.left - 1 || rect.right > box.right + 1) issues.push('card overflow');
        if (card.scrollWidth > card.clientWidth + 1) issues.push('content overflow');
        const action = card.querySelector('.overview-card__action');
        const title = card.querySelector('.t-card__title');
        if (action && title) {
          const a = action.getBoundingClientRect(),
            t = title.getBoundingClientRect();
          if (a.left < t.right - 1 && a.top < t.bottom - 1 && a.bottom > t.top + 1)
            issues.push('header overlap');
          if (a.right > rect.right + 1) issues.push('action overflow');
        }
        const body = card.querySelector('.t-card__body');
        for (const child of body.children) {
          if (child.getBoundingClientRect().bottom > rect.bottom + 1)
            issues.push('clipped content');
        }
      });
    }
    const content = document.querySelector('.app-content');
    if (content && content.scrollWidth > content.clientWidth + 1)
      issues.push('page content overflow');
    return {
      width: root.clientWidth,
      groups: columns.map((column) =>
        [...column.children].map((card) => card.dataset.businessKind),
      ),
      heights: cards.map((card) => Math.round(card.getBoundingClientRect().height)),
      issues,
    };
  });
}

try {
  await page.goto(base + '/login');
  await page
    .getByPlaceholder('请输入邮箱', { exact: true })
    .fill(process.env.DOCCRM_BROWSER_EMAIL || env.SEED_ADMIN_EMAIL);
  await page
    .getByPlaceholder('请输入密码', { exact: true })
    .fill(process.env.DOCCRM_BROWSER_PASSWORD || env.SEED_ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL('**/workspace');
  let data = await openOverview();
  const kinds = Object.keys(data.sections);
  phase = 'real API metrics and permission messages';
  for (const [kind, section] of Object.entries(data.sections)) {
    const card = page.locator(`[data-business-kind="${kind}"]`);
    if (section.authorized) {
      assert.equal(await card.locator('.kpi').innerText(), String(section.current.count));
      assert((await card.innerText()).includes('当前可见总量 ' + section.totalVisible));
      assert.equal(await card.locator('.overview-card__action').count(), 1);
    } else {
      assert((await card.innerText()).includes('未授权，无法查看此业务指标'));
      assert.equal(await card.locator('.overview-card__action').count(), 0);
    }
  }
  pass(phase);
  for (const [width, expected] of [
    [1920, 4],
    [1440, 3],
    [1024, 2],
    [768, 2],
    [390, 1],
    [320, 1],
  ]) {
    phase = width + 'px responsive masonry';
    await page.setViewportSize({ width, height: 1200 });
    await page.waitForFunction(
      (count) => document.querySelectorAll('.overview-masonry__column').length === count,
      expected,
    );
    const layout = await geometry();
    assert.deepEqual(layout.issues, [], phase);
    assert.equal(layout.groups.flat().length, kinds.length);
    const expectedGroups =
      expected === 4
        ? [
            ['customer', 'contract', 'ticket'],
            ['lead', 'receipt', 'success'],
            ['opportunity'],
            ['quote', 'delivery', 'payment'],
          ]
        : Array.from({ length: expected }, (_, index) =>
            kinds.filter((_, i) => i % expected === index),
          );
    assert.deepEqual(layout.groups, expectedGroups);
    if (width === 1920) {
      assert.deepEqual(layout.groups[2], ['opportunity']);
      assert.deepEqual(layout.groups[3], ['quote', 'delivery', 'payment']);
    }
    assert(new Set(layout.heights).size > 1, 'Use real cards of varying heights');
    layouts.push({ viewport: width, columns: expected, ...layout });
    await page.screenshot({
      path: path.join(output, 'business-overview-' + width + '.png'),
      fullPage: true,
    });
    pass(phase);
  }
  phase = 'independent columns after a live card height change';
  await page.setViewportSize({ width: 1920, height: 1200 });
  await page.waitForFunction(
    () => document.querySelectorAll('.overview-masonry__column').length === 4,
  );
  const before = await page.locator('[data-business-kind="receipt"]').boundingBox();
  // Change only browser-local geometry; do not intercept APIs or write database records.
  await page.locator('[data-business-kind="customer"]').evaluate((card) => {
    card.style.minHeight = '900px';
  });
  assert.deepEqual((await geometry()).issues, []);
  const after = await page.locator('[data-business-kind="receipt"]').boundingBox();
  assert.equal(after.y, before.y, 'A taller first-column card must not move the second column');
  await page.locator('[data-business-kind="customer"]').evaluate((card) => {
    card.style.minHeight = '';
  });
  assert.deepEqual((await geometry()).issues, []);
  pass(phase);

  for (const [kind, section] of Object.entries(data.sections)) {
    if (!section.authorized) continue;
    phase = kind + ' detail action';
    const waiting = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/v1/business-overview/records/' + kind,
    );
    await page.locator(`[data-business-kind="${kind}"] .overview-card__action`).click();
    const result = await (await waiting).json();
    assert.equal(result.code, 0);
    await page.locator('.t-drawer--open').waitFor();
    assert.equal(await page.locator('.t-drawer--open article').count(), result.data.items.length);
    if (kind === 'customer' && result.data.items.length) {
      const row = result.data.items[0];
      await page.locator('.t-drawer--open article .t-link').first().click();
      await page.waitForURL(
        (url) => url.pathname === '/crm/customers' && url.searchParams.get('recordId') === row.id,
      );
      data = await openOverview();
    } else {
      await page.locator('.t-drawer--open .t-drawer__mask').click({ position: { x: 10, y: 10 } });
      await page.locator('.t-drawer--open').waitFor({ state: 'hidden' });
    }
    pass(phase);
  }
  assert.deepEqual(errors, [], 'No browser runtime errors');
  fs.writeFileSync(
    path.join(output, 'report.json'),
    JSON.stringify({ passed, layouts, errors }, null, 2),
  );
} catch (error) {
  console.error('FAIL ' + phase + ': ' + error.message);
  fs.writeFileSync(
    path.join(output, 'report.json'),
    JSON.stringify({ passed, layouts, errors, failed: phase, message: error.message }, null, 2),
  );
  await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true });
  process.exitCode = 1;
} finally {
  await browser.close();
}
