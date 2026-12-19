import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const resolveModule = createRequire(import.meta.url).resolve;
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(scriptDir, '..');
const importedBrowser = await import(
  pathToFileURL(resolveModule(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright')).href
);
const { chromium } = importedBrowser.default || importedBrowser;
const dotenv = (
  await import(
    pathToFileURL(resolveModule('dotenv', { paths: [path.join(repo, 'apps/api')] })).href
  )
).default;
const env = dotenv.parse(fs.readFileSync(path.join(repo, '.env')));
const output =
  process.env.DOCCRM_BROWSER_OUTPUT || path.join(repo, 'docs/testing/browser-artifacts');
fs.mkdirSync(output, { recursive: true });
let phase = 'launch',
  page,
  browser;
const passed = [];
const stamp = Date.now();
const names = {
  customer: '[验收] 浏览器客户 ' + stamp,
  contact: '[验收] 浏览器联系人 ' + stamp,
  lead: '[验收] 浏览器线索 ' + stamp,
  company: '[验收] 转化企业 ' + stamp,
  opportunity: '[验收] 浏览器商机 ' + stamp,
  task: '[验收] 浏览器任务 ' + stamp,
  activity: '[验收] 浏览器跟进 ' + stamp,
};
const pass = (name) => {
  passed.push(name);
  console.log('PASS ' + name);
};
const dialog = () => page.locator('.t-dialog:visible');
const field = (key) => dialog().locator('.t-form-item__' + key);
async function fill(key, value) {
  await field(key).locator('input,textarea').first().fill(value);
}
async function select(key, label) {
  await field(key).locator('.t-select').click();
  const option = page.locator('.t-select-option:visible').filter({ hasText: label }).first();
  await option.waitFor();
  await option.click();
}
async function date(key, value) {
  await fill(key, value);
  await field(key).locator('input').press('Enter');
  await dialog().locator('.t-dialog__header').click();
}
async function submit(method, endpoint, button = '保存') {
  const waiting = page.waitForResponse(
    (r) => r.request().method() === method && new URL(r.url()).pathname === '/api/v1/' + endpoint,
    { timeout: 30000 },
  );
  await dialog().getByRole('button', { name: button, exact: true }).click();
  const response = await waiting;
  const body = await response.json();
  assert.equal(body.code, 0, 'Business action failed: ' + body.message);
  await dialog().waitFor({ state: 'hidden' });
  return body.data;
}
async function nav(resource) {
  await page.goto('http://127.0.0.1:5173/crm/' + resource, { waitUntil: 'networkidle' });
}
function row(name) {
  return page.locator('.t-table tbody tr').filter({ hasText: name });
}
async function login(email) {
  await page.goto('http://127.0.0.1:5173/login', { waitUntil: 'networkidle' });
  await page.getByPlaceholder('请输入邮箱', { exact: true }).fill(email);
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(env.SEED_ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL('**/workspace', { timeout: 30000 });
  await page.getByRole('heading', { name: '销售漏斗', exact: true }).waitFor();
}
async function logout() {
  await page.locator('.app-user').click();
  await page.getByText('退出登录', { exact: true }).click();
  await dialog().getByRole('button', { name: '确认退出', exact: true }).click();
  await page.waitForURL('**/login');
}
(async () => {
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
    phase = 'sales login and dashboard';
    await login('sales.demo@doccrm.local');
    pass(phase);
    for (const width of [1440, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'Horizontal overflow',
      );
      await page.screenshot({
        path: path.join(output, 'workspace-' + width + '.png'),
        fullPage: true,
      });
      pass('workspace layout ' + width);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    phase = 'create customer';
    await nav('customers');
    await page.getByRole('button', { name: '新建客户', exact: true }).click();
    await fill('name', names.customer);
    await fill('source', 'BROWSER_ACCEPTANCE');
    const customer = await submit('POST', 'customers');
    assert(Math.abs(Date.now() - Date.parse(customer.createdAt)) < 60000, 'UTC timestamp drift');
    pass(phase);
    phase = 'edit customer';
    await row(names.customer).getByText('编辑', { exact: true }).click();
    await fill('shortName', '浏览器验收');
    await submit('PATCH', 'customers/' + customer.id);
    pass(phase);
    phase = 'customer persists after refresh';
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByText(names.customer, { exact: true }).waitFor();
    pass(phase);
    phase = 'create primary contact';
    await nav('contacts');
    await page.getByRole('button', { name: '新建联系人', exact: true }).click();
    await fill('name', names.contact);
    await select('customerId', names.customer);
    await fill('phone', '13900001234');
    await field('isPrimary').locator('.t-switch').click();
    const contact = await submit('POST', 'contacts');
    assert.equal(contact.customerId, customer.id);
    pass(phase);
    phase = 'create lead';
    await nav('leads');
    await page.getByRole('button', { name: '新建线索', exact: true }).click();
    await fill('name', names.lead);
    await fill('companyName', names.company);
    await fill('contactName', '[验收] 潜在联系人');
    await fill('estimatedAmount', '25000.25');
    const lead = await submit('POST', 'leads');
    pass(phase);
    for (const [label, status] of [
      ['跟进中', 'FOLLOWING'],
      ['已合格', 'QUALIFIED'],
    ]) {
      phase = 'lead status ' + status;
      await row(names.lead).getByText('编辑', { exact: true }).click();
      await select('status', label);
      if (status === 'QUALIFIED') await fill('qualification', '[验收] 已确认需求、预算和采购周期');
      const saved = await submit('PATCH', 'leads/' + lead.id);
      assert.equal(saved.status, status);
      pass(phase);
    }
    phase = 'add lead follow-up';
    await nav('activities');
    await page.getByRole('button', { name: '新建跟进记录', exact: true }).click();
    await fill('name', names.activity);
    await select('leadId', names.lead);
    await fill('content', '[验收] 已完成电话沟通，下一步确认方案。');
    await submit('POST', 'activities');
    pass(phase);
    phase = 'convert qualified lead';
    await nav('leads');
    await row(names.lead).getByText('转化', { exact: true }).click();
    const converted = await submit('POST', 'leads/' + lead.id + '/convert', '确认转化');
    assert.equal(converted.contact.customerId, converted.customer.id);
    assert(converted.opportunity.id);
    pass(phase);
    phase = 'create opportunity';
    await nav('opportunities');
    await page.getByRole('button', { name: '新建商机', exact: true }).click();
    await fill('name', names.opportunity);
    await select('customerId', names.customer);
    await fill('amount', '10000.01');
    await date('expectedCloseDate', '2026-12-20');
    const opportunity = await submit('POST', 'opportunities');
    assert.equal(opportunity.expectedCloseDate, '2026-12-20');
    pass(phase);
    for (const stage of ['QUALIFICATION', 'PROPOSAL', 'NEGOTIATION', 'WON']) {
      phase = 'advance opportunity ' + stage;
      await row(names.opportunity).getByText('推进', { exact: true }).click();
      if (stage === 'WON')
        await dialog().locator('textarea').fill('[验收] 客户确认采购并完成成交确认');
      const op = await submit('POST', 'opportunities/' + opportunity.id + '/stage', '确认推进');
      assert.equal(op.stage, stage);
      pass(phase);
    }
    phase = 'create task';
    await nav('tasks');
    await page.getByRole('button', { name: '新建任务', exact: true }).click();
    await fill('name', names.task);
    await select('customerId', names.customer);
    await date('dueAt', '2026-12-21 10:00');
    const task = await submit('POST', 'tasks');
    assert.equal(task.dueAt, '2026-12-21T02:00:00.000Z');
    pass(phase);
    phase = 'complete task';
    await row(names.task).getByText('编辑', { exact: true }).click();
    await select('status', '已完成');
    const complete = await submit('PATCH', 'tasks/' + task.id);
    assert(complete.completedAt);
    pass(phase);
    phase = 'view customer documents and audit';
    await nav('customers');
    await page.getByText(names.customer, { exact: true }).click();
    await page.locator('.t-tabs__nav-item').getByText('协同文档', { exact: true }).click();
    await page
      .locator('.document-bindings__notice')
      .filter({ hasText: '编辑器会话不会开放' })
      .waitFor();
    await page.getByText('变更与审计', { exact: true }).click();
    await page.getByText('业务记录创建', { exact: true }).waitFor();
    pass(phase);
    await page.screenshot({ path: path.join(output, 'customer-audit.png'), fullPage: true });
    phase = 'logout and restore login';
    await page.goto('http://127.0.0.1:5173/workspace', { waitUntil: 'networkidle' });
    await logout();
    await login('sales.demo@doccrm.local');
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: '销售漏斗', exact: true }).waitFor();
    pass(phase);
    phase = 'administrator user management';
    await logout();
    await login(env.SEED_ADMIN_EMAIL);
    await page.goto('http://127.0.0.1:5173/admin/users', { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: '用户管理', exact: true }).waitFor();
    assert((await page.locator('.t-table tbody tr').count()) > 0);
    pass(phase);
    const result = {
      status: 'PASS',
      browser: 'Microsoft Edge / Playwright',
      passed,
      createdAt: new Date().toISOString(),
      recordNames: names,
    };
    fs.writeFileSync(path.join(output, 'browser-results.json'), JSON.stringify(result, null, 2));
    console.log('Browser acceptance passed: ' + passed.length + ' checks');
  } catch (error) {
    if (page)
      await page
        .screenshot({ path: path.join(output, 'failure.png'), fullPage: true })
        .catch(() => {});
    fs.writeFileSync(
      path.join(output, 'browser-results.json'),
      JSON.stringify({ status: 'FAIL', phase, passed, errorType: error.name }, null, 2),
    );
    console.error(
      'Browser acceptance failed at ' +
        phase +
        ' (' +
        error.name +
        '). No credential values logged.',
    );
    if (page) console.log((await page.locator('body').innerText()).slice(-1800));
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
  }
})();
