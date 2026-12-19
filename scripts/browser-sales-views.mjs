import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const resolve = createRequire(import.meta.url).resolve,
  repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const imported = await import(
    pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright')).href
  ),
  { chromium } = imported.default || imported;
const dotenv = (
    await import(pathToFileURL(resolve('dotenv', { paths: [path.join(repo, 'apps/api')] })).href)
  ).default,
  env = dotenv.parse(
    fs.readFileSync(process.env.DOCCRM_BROWSER_ENV_FILE || path.join(repo, '.env')),
  );
assert.equal(
  env.DB_DATABASE,
  'doccrm_test',
  'Browser fixtures require the isolated doccrm_test database',
);
const output =
  process.env.DOCCRM_BROWSER_OUTPUT || path.join(repo, 'docs/testing/sales-view-browser-artifacts');
fs.mkdirSync(output, { recursive: true });
const passed = [],
  pass = (name) => {
    passed.push(name);
    console.log('PASS ' + name);
  };
let browser,
  page,
  phase = 'setup';
async function api(token, url, body) {
  const response = await fetch('http://127.0.0.1:3000/api/v1/' + url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  assert.equal(result.code, 0, 'Setup failed ' + result.message);
  return result.data;
}
try {
  const session = await api(null, 'auth/login', {
      email: 'sales.demo@doccrm.local',
      password: env.SEED_ADMIN_PASSWORD,
    }),
    stamp = Date.now(),
    name = '[验收] 看板商机 ' + stamp,
    leadName = '[验收] 来源线索 ' + stamp;
  const customer = await api(session.accessToken, 'customers', {
    name: '[验收] 看板客户 ' + stamp,
    status: 'PROSPECT',
  });
  const opportunity = await api(session.accessToken, 'opportunities', {
    name,
    customerId: customer.id,
    amount: '123.45',
    currency: 'CNY',
    expectedCloseDate: '2099-12-31',
  });
  await api(session.accessToken, 'leads', {
    name: leadName,
    companyName: '[验收] 来源公司',
    contactName: '测试联系人',
    source: '[验收] 渠道 ' + stamp,
  });
  browser = await chromium.launch({
    channel: process.env.DOCCRM_BROWSER_CHANNEL || 'msedge',
    headless: true,
  });
  page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    timezoneId: 'Asia/Shanghai',
  });
  page.setDefaultTimeout(20000);
  phase = 'sales login';
  await page.goto('http://127.0.0.1:5173/login', { waitUntil: 'networkidle' });
  await page.getByPlaceholder('请输入邮箱', { exact: true }).fill('sales.demo@doccrm.local');
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(env.SEED_ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL('**/workspace');
  phase = 'real stage board and responsive container';
  await page.goto('http://127.0.0.1:5173/crm/opportunities', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '阶段看板', exact: true }).click();
  await page.locator('.board-card').filter({ hasText: name }).waitFor();
  assert.equal(await page.locator('.board-column').count(), 6);
  for (const width of [1440, 1280]) {
    await page.setViewportSize({ width, height: 1000 });
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Page overflow',
    );
    const boardBox = await page.locator('.opportunity-board').boundingBox();
    assert(
      boardBox && boardBox.height <= 720,
      'Board should keep its horizontal navigation within the viewport',
    );
    await page.screenshot({
      path: path.join(output, 'opportunity-board-' + width + '.png'),
      fullPage: true,
    });
  }
  pass(phase);
  phase = 'board stage advance uses guarded transaction';
  await page
    .locator('.board-card')
    .filter({ hasText: name })
    .getByRole('button', { name: '推进阶段', exact: true })
    .click();
  const dialog = page.locator('.t-dialog:visible'),
    response = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        new URL(r.url()).pathname === '/api/v1/opportunities/' + opportunity.id + '/stage',
    );
  await dialog.getByRole('button', { name: '确认推进', exact: true }).click();
  assert.equal((await (await response).json()).data.stage, 'QUALIFICATION');
  await dialog.waitFor({ state: 'hidden' });
  await page
    .locator('.board-column')
    .filter({ has: page.getByRole('heading', { name: '资格确认', exact: true }) })
    .locator('.board-card')
    .filter({ hasText: name })
    .waitFor();
  pass(phase);
  phase = 'board can return to real list';
  await page.getByRole('button', { name: '列表', exact: true }).click();
  await page.locator('.t-table tbody tr').filter({ hasText: name }).waitFor();
  pass(phase);
  phase = 'source summary follows real search filters';
  await page.goto('http://127.0.0.1:5173/crm/leads', { waitUntil: 'networkidle' });
  await page.getByPlaceholder('搜索线索名称', { exact: true }).fill(leadName);
  await page.getByPlaceholder('搜索线索名称', { exact: true }).press('Enter');
  await page.getByText('线索来源统计 · 1 条', { exact: true }).click();
  await page
    .locator('.source-row')
    .filter({ hasText: '[验收] 渠道 ' + stamp })
    .waitFor();
  await page.screenshot({ path: path.join(output, 'lead-sources.png'), fullPage: true });
  pass(phase);
  phase = 'mine view applies owner filter inside current authorization';
  const mineResponse = page.waitForResponse(
    (r) =>
      r.request().method() === 'GET' &&
      new URL(r.url()).pathname === '/api/v1/leads' &&
      new URL(r.url()).searchParams.has('ownerId'),
  );
  const [mineResult] = await Promise.all([
    mineResponse,
    page.getByRole('button', { name: '我的线索', exact: true }).click(),
  ]);
  const mine = await mineResult.json();
  assert.equal(mine.code, 0);
  assert.equal(mine.data.total, 1);
  assert(mine.data.items.every((r) => r.ownerId === opportunity.ownerId));
  pass(phase);
  fs.writeFileSync(
    path.join(output, 'sales-views-results.json'),
    JSON.stringify(
      {
        status: 'PASS',
        passed,
        createdAt: new Date().toISOString(),
        opportunityName: name,
        leadName,
      },
      null,
      2,
    ),
  );
  console.log('Sales views browser acceptance passed: ' + passed.length + ' checks');
} catch (e) {
  if (page)
    await page
      .screenshot({ path: path.join(output, 'failure.png'), fullPage: true })
      .catch(() => {});
  fs.writeFileSync(
    path.join(output, 'sales-views-results.json'),
    JSON.stringify({ status: 'FAIL', phase, passed, errorType: e.name }, null, 2),
  );
  console.error(
    'Sales views browser acceptance failed at ' + phase + ' (' + e.name + '). Credentials omitted.',
  );
  console.log(e.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
