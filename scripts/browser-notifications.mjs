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
  process.env.DOCCRM_BROWSER_OUTPUT ||
  path.join(repo, 'docs/testing/notification-browser-artifacts');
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
  const r = await fetch('http://127.0.0.1:3000/api/v1/' + url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
  });
  const result = await r.json();
  assert.equal(result.code, 0, 'Setup request failed ' + result.message);
  return result.data;
}
try {
  const session = await api(null, 'auth/login', {
      email: 'sales.demo@doccrm.local',
      password: env.SEED_ADMIN_PASSWORD,
    }),
    stamp = Date.now();
  const customer = await api(session.accessToken, 'customers', {
      name: '[验收] 通知客户 ' + stamp,
      status: 'PROSPECT',
    }),
    name = '[验收] 到期通知任务 ' + stamp;
  const task = await api(session.accessToken, 'tasks', {
    name,
    customerId: customer.id,
    dueAt: new Date(Date.now() - 60000).toISOString(),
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
  phase = 'real browser login and private notification inbox';
  await page.goto('http://127.0.0.1:5173/login', { waitUntil: 'networkidle' });
  await page.getByPlaceholder('请输入邮箱', { exact: true }).fill('sales.demo@doccrm.local');
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(env.SEED_ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL('**/workspace');
  await page.getByRole('button', { name: '消息通知', exact: true }).click();
  pass(phase);
  phase = 'scheduled Bull deadline reminder appears with authorized business name';
  const item = page.locator('.notice-item').filter({ hasText: name });
  for (let n = 0; n < 35 && !(await item.count()); n++) {
    await page.waitForTimeout(2000);
    const response = page.waitForResponse(
      (r) =>
        r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/v1/notifications',
    );
    await page
      .locator('.t-drawer--open')
      .getByRole('button', { name: '刷新', exact: true })
      .click();
    await response;
  }
  await item.waitFor();
  assert((await item.getAttribute('class')).includes('notice-item--unread'));
  pass(phase);
  await page.screenshot({ path: path.join(output, 'notifications.png'), fullPage: true });
  phase = 'click marks only own message and opens protected business record';
  const response = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/notifications/read',
  );
  await item.click();
  const marked = await (await response).json();
  assert.equal(marked.code, 0);
  assert.equal(marked.data.count, 1);
  await page.waitForURL('**/crm/tasks?recordId=' + task.id);
  await page.locator('.t-drawer--open').getByText(name, { exact: true }).first().waitFor();
  pass(phase);
  await page.locator('.t-drawer--open .t-drawer__close-btn').click();
  await page.locator('.t-drawer--open').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '消息通知', exact: true }).click();
  await item.waitFor();
  assert(!(await item.getAttribute('class')).includes('notice-item--unread'));
  pass('read state remains after reopening inbox');
  fs.writeFileSync(
    path.join(output, 'notifications-results.json'),
    JSON.stringify(
      { status: 'PASS', passed, createdAt: new Date().toISOString(), taskName: name },
      null,
      2,
    ),
  );
  console.log('Notification browser acceptance passed: ' + passed.length + ' checks');
} catch (e) {
  if (page)
    await page
      .screenshot({ path: path.join(output, 'failure.png'), fullPage: true })
      .catch(() => {});
  fs.writeFileSync(
    path.join(output, 'notifications-results.json'),
    JSON.stringify({ status: 'FAIL', phase, passed, errorType: e.name }, null, 2),
  );
  console.error(
    'Notification browser acceptance failed at ' +
      phase +
      ' (' +
      e.name +
      '). Credentials omitted.',
  );
  console.log(e.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
