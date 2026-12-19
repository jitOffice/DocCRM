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
).default;
const env = dotenv.parse(
    fs.readFileSync(process.env.DOCCRM_BROWSER_ENV_FILE || path.join(repo, '.env')),
  ),
  output =
    process.env.DOCCRM_BROWSER_OUTPUT || path.join(repo, 'docs/testing/finance-browser-artifacts');
fs.mkdirSync(output, { recursive: true });
const base = 'http://127.0.0.1:5173',
  apiBase = 'http://127.0.0.1:3000/api/v1',
  stamp = Date.now();
const names = {
  customer: '[验收] 财务客户 ' + stamp,
  quote: '[验收] 报价 ' + stamp,
  contract: '[验收] 合同 ' + stamp,
  plan: '[验收] 应收一期 ' + stamp,
  finance: '[验收] 财务测试员 ' + stamp,
};
const financeEmail = 'finance.acceptance.' + stamp + '@doccrm.local';
assert.equal(
  env.DB_DATABASE,
  'doccrm_test',
  'Browser fixtures require the isolated doccrm_test database',
);
let browser,
  page,
  phase = 'setup';
const passed = [],
  errors = [];
const pass = (name) => {
  passed.push(name);
  console.log('PASS ' + name);
};
async function api(token, method, url, body) {
  const response = await fetch(apiBase + '/' + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  assert.equal(result.code, 0, 'API ' + url + ' failed ' + result.message);
  return result.data;
}
const dialog = () => page.locator('.t-dialog:visible'),
  field = (key) => dialog().locator('.t-form-item__' + key);
async function fill(key, value) {
  await field(key).locator('input,textarea').first().fill(value);
}
async function date(key, value) {
  await fill(key, value);
  await field(key).locator('input').press('Enter');
  await dialog().locator('.t-dialog__header').click();
}
async function select(key, label) {
  await field(key).locator('.t-select').click();
  await page.locator('.t-select-option:visible').filter({ hasText: label }).first().click();
}
async function submit(method, url, button = '保存', keep = false) {
  const waiting = page.waitForResponse(
    (r) => r.request().method() === method && new URL(r.url()).pathname === '/api/v1/' + url,
  );
  await dialog().getByRole('button', { name: button, exact: true }).click();
  const response = await waiting,
    body = await response.json();
  assert.equal(body.code, 0, 'Business request ' + url + ' failed ' + body.message);
  if (!keep) await dialog().waitFor({ state: 'hidden' });
  return body.data;
}
async function login(email) {
  await page.goto(base + '/login', { waitUntil: 'networkidle' });
  await page.getByPlaceholder('请输入邮箱', { exact: true }).fill(email);
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(env.SEED_ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL('**/workspace');
}
async function freshLogin(email) {
  await page.context().clearCookies();
  await page.goto(base + '/login');
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await login(email);
}
async function nav(url) {
  await page.goto(base + url, { waitUntil: 'networkidle' });
}
async function detail(name) {
  await page.getByText(name, { exact: true }).first().click();
  await page.locator('.t-drawer--open').waitFor();
}
async function closeDrawer() {
  await page.locator('.t-drawer--open .t-drawer__close-btn').click();
  await page.locator('.t-drawer--open').waitFor({ state: 'hidden' });
}
async function transition(name, url, signed = false) {
  await page.locator('.t-drawer--open').getByRole('button', { name, exact: true }).click();
  if (signed)
    await dialog().getByText('我已核对真实线下签署的合同及原件档案编号', { exact: true }).click();
  return submit('POST', url, '确认操作');
}
async function share(url) {
  await page
    .locator('.t-drawer--open')
    .getByRole('button', { name: '共享权限', exact: true })
    .click();
  await select('userId', names.finance);
  await submit('POST', url, '保存共享', true);
  await dialog()
    .getByText(names.finance + ' · 查看 · 长期有效', { exact: false })
    .waitFor();
  await dialog().getByRole('button', { name: '取消', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
}
try {
  const admin = await api(null, 'POST', 'auth/login', {
    email: env.SEED_ADMIN_EMAIL,
    password: env.SEED_ADMIN_PASSWORD,
  });
  const roles = await api(admin.accessToken, 'GET', 'admin/roles?pageSize=100');
  const finRole = roles.items.find((r) => r.code === 'FINANCE');
  assert(finRole);
  const finUser = await api(admin.accessToken, 'POST', 'admin/users', {
    username: 'finance_acceptance_' + stamp,
    email: financeEmail,
    displayName: names.finance,
    password: env.SEED_ADMIN_PASSWORD,
  });
  await api(admin.accessToken, 'POST', 'admin/users/' + finUser.id + '/roles', {
    roleIds: [finRole.id],
  });
  pass('administrator explicitly assigns FINANCE to a marked acceptance account');
  const sales = await api(null, 'POST', 'auth/login', {
    email: 'sales.demo@doccrm.local',
    password: env.SEED_ADMIN_PASSWORD,
  });
  const customer = await api(sales.accessToken, 'POST', 'customers', {
    name: names.customer,
    status: 'PROSPECT',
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
  page.on('pageerror', (e) => {
    errors.push(e.name);
    console.error('BROWSER ' + e.message);
  });
  phase = 'sales quote creation';
  await login('sales.demo@doccrm.local');
  await nav('/finance/quotes');
  await page.getByRole('button', { name: '新建报价', exact: true }).click();
  await fill('name', names.quote);
  await select('customerId', names.customer);
  await date('validUntil', '2099-12-31');
  const line = dialog().locator('.finance-line').nth(1);
  await line.locator('input').nth(0).fill('实施服务');
  await line.locator('input').nth(1).fill('3');
  await line.locator('input').nth(2).fill('0.10');
  await dialog().getByRole('button', { name: '计算金额', exact: true }).click();
  await dialog().getByText('未税 0.30 · 税额 0.00 · 含税 0.30', { exact: true }).waitFor();
  const quote = await submit('POST', 'quotes');
  assert.equal(quote.totalAmount, '0.30');
  pass(phase);
  phase = 'quote send and acceptance';
  await detail(names.quote);
  await transition('已发送', 'quotes/' + quote.id + '/status');
  await transition('已接受', 'quotes/' + quote.id + '/status');
  pass(phase);
  await closeDrawer();
  phase = 'contract quote version and offline signature registration';
  await nav('/finance/contracts');
  await page.getByRole('button', { name: '新建合同', exact: true }).click();
  await fill('name', names.contract);
  await select('customerId', names.customer);
  await select('quoteId', names.quote);
  await date('signDate', '2026-01-01');
  await fill('archiveReference', '[验收虚构原件编号]-' + stamp);
  const contract = await submit('POST', 'contracts');
  assert.equal(contract.amount, '0.30');
  assert(contract.quoteRevisionId);
  await detail(names.contract);
  await transition('登记线下签署', 'contracts/' + contract.id + '/status', true);
  pass(phase);
  phase = 'explicit contract sharing';
  await share('contracts/' + contract.id + '/shares');
  pass(phase);
  await closeDrawer();
  phase = 'explicit customer sharing';
  await nav('/crm/customers');
  await detail(names.customer);
  await share('customers/' + customer.id + '/shares');
  pass(phase);
  phase = 'finance authorized login and payment plan';
  await freshLogin(financeEmail);
  await nav('/finance/payments');
  await page.getByRole('button', { name: '新建付款计划', exact: true }).click();
  await fill('name', names.plan);
  await select('contractId', names.contract);
  await fill('amount', '0.30');
  await date('dueDate', '2026-01-01');
  const plan = await submit('POST', 'payments/plans');
  await detail(names.plan);
  pass(phase);
  phase = 'partial receipt reconciliation';
  await page
    .locator('.t-drawer--open')
    .getByRole('button', { name: '登记回款', exact: true })
    .click();
  await fill('amount', '0.10');
  await fill('reference', '[验收] BANK-' + stamp);
  const receipt = await submit('POST', 'payments/receipts', '登记并核销');
  assert.equal(receipt.amount, '0.10');
  assert.equal(receipt.planId, plan.id);
  await page.locator('.t-drawer--open').getByText('0.10 / 0.20', { exact: true }).waitFor();
  pass(phase);
  phase = 'reasoned reversal preserves original record';
  await page.getByText('回款与冲销', { exact: true }).click();
  await page
    .locator('.t-drawer--open')
    .getByRole('button', { name: '冲销回款', exact: true })
    .click();
  await dialog().locator('textarea').fill('[验收] 测试更正凭证金额');
  await submit('POST', 'payments/receipts/' + receipt.id + '/reverse', '确认操作');
  await page.getByText('回款与冲销', { exact: true }).click();
  await page.getByText('冲销：[验收] 测试更正凭证金额', { exact: false }).waitFor();
  pass(phase);
  phase = 'corrected receipt settles exact remaining amount';
  await page
    .locator('.t-drawer--open')
    .getByRole('button', { name: '登记回款', exact: true })
    .click();
  await fill('amount', '0.30');
  await fill('reference', '[验收] BANK-' + stamp);
  await submit('POST', 'payments/receipts', '登记并核销');
  await page.locator('.t-drawer--open').getByText('0.30 / 0.00', { exact: true }).waitFor();
  pass(phase);
  phase = 'receipt history and persistent refresh';
  await page.getByText('回款与冲销', { exact: true }).click();
  await page.screenshot({ path: path.join(output, 'finance-receipts.png'), fullPage: true });
  await closeDrawer();
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByText(names.plan, { exact: true }).waitFor();
  for (const width of [1440, 1280]) {
    await page.setViewportSize({ width, height: 1000 });
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Horizontal overflow',
    );
    await page.screenshot({
      path: path.join(output, 'finance-plans-' + width + '.png'),
      fullPage: true,
    });
  }
  pass(phase);
  phase = 'sales verifies contract settled';
  await freshLogin('sales.demo@doccrm.local');
  await nav('/finance/contracts');
  await detail(names.contract);
  const completed = await transition('核对结清', 'contracts/' + contract.id + '/status');
  assert.equal(completed.status, 'COMPLETED');
  pass(phase);
  assert.equal(errors.length, 0, 'Unexpected browser errors');
  pass('no browser runtime errors');
  fs.writeFileSync(
    path.join(output, 'finance-results.json'),
    JSON.stringify(
      {
        status: 'PASS',
        passed,
        createdAt: new Date().toISOString(),
        recordNames: names,
        financeAcceptanceEmail: financeEmail,
      },
      null,
      2,
    ),
  );
  console.log('Finance browser acceptance passed: ' + passed.length + ' checks');
} catch (e) {
  if (page)
    await page
      .screenshot({ path: path.join(output, 'failure.png'), fullPage: true })
      .catch(() => {});
  fs.writeFileSync(
    path.join(output, 'finance-results.json'),
    JSON.stringify({ status: 'FAIL', phase, passed, errorType: e.name }, null, 2),
  );
  console.error(
    'Finance browser acceptance failed at ' + phase + ' (' + e.name + '). Credentials omitted.',
  );
  console.log('Diagnostic: ' + e.message);
  if (page) console.log((await page.locator('body').innerText()).slice(-1600));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
