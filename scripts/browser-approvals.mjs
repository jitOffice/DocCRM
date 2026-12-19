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
);
assert.equal(
  env.DB_DATABASE,
  'doccrm_test',
  'Browser fixtures require the isolated doccrm_test database',
);
const output = process.env.DOCCRM_BROWSER_OUTPUT || path.join(repo, 'test-results/approvals');
fs.mkdirSync(output, { recursive: true });
const base = 'http://127.0.0.1:5173',
  apiBase = 'http://127.0.0.1:3000/api/v1',
  stamp = Date.now(),
  passed = [],
  errors = [];
let browser,
  page,
  phase = 'setup';
const pass = (name) => {
  passed.push(name);
  console.log('PASS ' + name);
};
async function api(token, method, url, body) {
  const r = await fetch(apiBase + '/' + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const d = await r.json();
  assert.equal(d.code, 0, url + ': ' + d.message);
  return d.data;
}
async function login(email) {
  await page.context().clearCookies();
  await page.goto(base + '/login');
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload();
  await page.getByPlaceholder('请输入邮箱', { exact: true }).fill(email);
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(env.SEED_ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL('**/workspace');
}
const dialog = () => page.locator('.t-dialog:visible');
async function select(locator, label) {
  await locator.scrollIntoViewIfNeeded();
  await locator.click();
  // TDesign keeps the previous popup mounted during its close transition.
  await page.waitForTimeout(250);
  await page.locator('.t-select-option:visible').filter({ hasText: label }).last().click();
}
async function submitDialog(button, endpoint) {
  const pending = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/' + endpoint,
  );
  await dialog().getByRole('button', { name: button, exact: true }).click();
  const r = await pending,
    d = await r.json();
  assert.equal(d.code, 0, d.message);
  return d.data;
}
async function action(name, opinion, endpoint) {
  await page.getByRole('button', { name, exact: true }).click();
  await dialog().locator('textarea').fill(opinion);
  await submitDialog('确认操作', endpoint);
  await dialog().waitFor({ state: 'hidden' });
}
try {
  browser = await chromium.launch({
    channel: process.env.DOCCRM_BROWSER_CHANNEL || 'msedge',
    headless: true,
  });
  page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    timezoneId: 'Asia/Shanghai',
  });
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  const sales = await api(null, 'POST', 'auth/login', {
      email: 'sales.demo@doccrm.local',
      password: env.SEED_ADMIN_PASSWORD,
    }),
    admin = await api(null, 'POST', 'auth/login', {
      email: env.SEED_ADMIN_EMAIL,
      password: env.SEED_ADMIN_PASSWORD,
    });
  phase = 'template editor creation, node addition and publication';
  await login(env.SEED_ADMIN_EMAIL);
  await page.goto(base + '/approvals/templates', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '创建模板', exact: true }).click();
  await dialog()
    .locator('.t-input input')
    .first()
    .fill('浏览器审批流程 ' + stamp);
  await dialog().locator('.node-editor input').first().fill('第一节点');
  await select(dialog().locator('.node-editor .t-select').nth(1), '审批人一');
  await dialog().locator('.t-dialog__header').click();
  await dialog().getByRole('button', { name: '添加审批节点', exact: true }).click();
  const second = dialog().locator('.node-editor').nth(1);
  await second.locator('input').first().fill('第二节点');
  await select(second.locator('.t-select').nth(1), '审批人二');
  await dialog().locator('.t-dialog__header').click();
  const t = await submitDialog('保存', 'approvals/templates');
  await dialog().waitFor({ state: 'hidden' });
  const row = page.locator('tr').filter({ hasText: '浏览器审批流程 ' + stamp });
  await row.getByText('发布', { exact: true }).click();
  await row.getByText('已发布', { exact: true }).waitFor();
  pass(phase);
  const customer = await api(sales.accessToken, 'POST', 'customers', {
      name: '浏览器审批客户 ' + stamp,
      status: 'PROSPECT',
    }),
    quote = await api(sales.accessToken, 'POST', 'quotes', {
      name: '浏览器审批报价 ' + stamp,
      customerId: customer.id,
      validUntil: '2099-12-31',
      items: [{ name: '实施服务', quantity: '2', unitPrice: '120.50' }],
    });
  phase = 'quote detail submits a real approval and renders immutable line snapshot';
  await login('sales.demo@doccrm.local');
  await page.goto(base + '/finance/quotes?recordId=' + quote.id, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '发起审批', exact: true }).click();
  await select(dialog().locator('.t-select'), '浏览器审批流程 ' + stamp);
  const i = await submitDialog('提交审批', 'approvals/submit');
  await page.waitForURL('**/approvals/detail/' + i.id);
  await page.getByText('实施服务', { exact: true }).waitFor();
  await page.screenshot({ path: path.join(output, 'approval-detail.png'), fullPage: true });
  pass(phase);
  phase = 'first reviewer inbox, opinion dialog, processed list and notification jump';
  await login('first@approval.test');
  await page.goto(base + '/approvals/inbox', { waitUntil: 'networkidle' });
  await page.getByText(quote.name, { exact: true }).click();
  await action('同意', '已核对报价明细', 'approvals/' + i.id + '/approve');
  await page.goto(base + '/approvals/processed', { waitUntil: 'networkidle' });
  await page
    .locator('tr')
    .filter({ hasText: quote.name })
    .getByText('已通过 · 已核对报价明细', { exact: false })
    .waitFor();
  await page.getByRole('button', { name: '消息通知', exact: true }).click();
  await page.locator('.notice-item').filter({ hasText: quote.name }).first().click();
  await page.waitForURL('**/approvals/detail/' + i.id);
  pass(phase);
  phase = 'second reviewer completes workflow and applicant sees final state';
  await login('second@approval.test');
  await page.goto(base + '/approvals/inbox', { waitUntil: 'networkidle' });
  await page.getByText(quote.name, { exact: true }).click();
  await action('同意', '复核通过', 'approvals/' + i.id + '/approve');
  await page.getByText('已通过', { exact: true }).first().waitFor();
  const q = await api(sales.accessToken, 'GET', 'quotes/' + quote.id);
  assert.equal(q.status, 'SENT');
  assert.equal(q.approvalStatus, 'APPROVED');
  pass(phase);
  phase = 'mobile detail and workbench remain within viewport';
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(base + '/approvals/detail/' + i.id, { waitUntil: 'networkidle' });
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Detail horizontal overflow',
    );
    await page.screenshot({
      path: path.join(output, 'approval-mobile-' + width + '.png'),
      fullPage: true,
    });
    await page.goto(base + '/approvals/processed', { waitUntil: 'networkidle' });
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'List horizontal overflow',
    );
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  pass(phase);
  phase = 'template version editing preserves running instances and supports node removal';
  await login(env.SEED_ADMIN_EMAIL);
  await page.goto(base + '/approvals/templates', { waitUntil: 'networkidle' });
  await page
    .locator('tr')
    .filter({ hasText: '浏览器审批流程 ' + stamp })
    .getByText('编辑', { exact: true })
    .click();
  await dialog()
    .locator('.node-editor')
    .nth(1)
    .getByRole('button', { name: '删除节点', exact: true })
    .click();
  assert.equal(await dialog().locator('.node-editor').count(), 1);
  const patch = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().endsWith('/approvals/templates/' + t.id),
  );
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  assert.equal((await (await patch).json()).data.version, 2);
  await dialog().waitFor({ state: 'hidden' });
  const original = await api(admin.accessToken, 'GET', 'approvals/templates/' + t.id);
  assert.equal(original.nodes.length, 2);
  pass(phase);
  phase = 'contract reject, history, resubmission and withdrawal in browser';
  const ct = await api(admin.accessToken, 'POST', 'approvals/templates', {
    name: '合同审批 ' + stamp,
    description: '浏览器验收',
    businessType: 'contract',
    nodes: [
      {
        name: '合同条款评审',
        approverType: 'USER',
        approverIds: [
          (await api(admin.accessToken, 'GET', 'approvals/template-choices')).users.find(
            (u) => u.displayName === '审批人一',
          ).id,
        ],
        rule: 'ANY',
      },
    ],
  });
  await api(admin.accessToken, 'POST', 'approvals/templates/' + ct.id + '/publish');
  const contract = await api(sales.accessToken, 'POST', 'contracts', {
      name: '浏览器合同 ' + stamp,
      customerId: customer.id,
      amount: '241.00',
    }),
    ci = await api(sales.accessToken, 'POST', 'approvals/submit', {
      templateId: ct.id,
      businessType: 'contract',
      businessId: contract.id,
      expectedVersion: 1,
    });
  await login('first@approval.test');
  await page.goto(base + '/approvals/detail/' + ci.id, { waitUntil: 'networkidle' });
  await action('驳回', '请补充交付条款', 'approvals/' + ci.id + '/reject');
  await login('sales.demo@doccrm.local');
  await page.goto(base + '/approvals/initiated', { waitUntil: 'networkidle' });
  await page.getByText(contract.name, { exact: true }).click();
  await page.getByText('请补充交付条款', { exact: false }).first().waitFor();
  const changed = await api(sales.accessToken, 'PATCH', 'contracts/' + contract.id, {
      name: contract.name + ' 修订',
      expectedVersion: 1,
      description: '补充交付条款',
    }),
    again = await api(sales.accessToken, 'POST', 'approvals/submit', {
      templateId: ct.id,
      businessType: 'contract',
      businessId: contract.id,
      expectedVersion: changed.version,
      previousInstanceId: ci.id,
    });
  await page.goto(base + '/approvals/detail/' + again.id, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '查看原审批记录', exact: true }).waitFor();
  await action('撤回', '完善资料', 'approvals/' + again.id + '/withdraw');
  pass(phase);
  phase = 'unrelated user cannot inspect an approval by changing its URL';
  await login('outsider@approval.test');
  await page.goto(base + '/approvals/detail/' + i.id, { waitUntil: 'networkidle' });
  await page.getByText('审批不存在或无权查看', { exact: false }).first().waitFor();
  assert.equal(await page.getByText('实施服务', { exact: true }).count(), 0);
  await page.goto(base + '/approvals/templates', { waitUntil: 'networkidle' });
  await page.waitForURL('**/workspace');
  pass(phase);
  assert.deepEqual(errors, []);
  pass('no browser runtime errors');
  fs.writeFileSync(
    path.join(output, 'approval-results.json'),
    JSON.stringify({ status: 'PASS', passed, createdAt: new Date().toISOString() }, null, 2),
  );
} catch (e) {
  if (page)
    await page
      .screenshot({ path: path.join(output, 'failure.png'), fullPage: true })
      .catch(() => {});
  fs.writeFileSync(
    path.join(output, 'approval-results.json'),
    JSON.stringify({ status: 'FAIL', phase, passed, error: e.message }, null, 2),
  );
  console.error(phase + ': ' + e.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
