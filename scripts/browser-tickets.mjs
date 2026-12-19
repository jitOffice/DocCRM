import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiRequire = createRequire(join(repo, 'apps/api/package.json'));
const webRequire = createRequire(join(repo, 'apps/web/package.json'));
const viteLib = await import(pathToFileURL(webRequire.resolve('vite')).href);
const viteApi = viteLib.default || viteLib;
const browserLib = await import(
  pathToFileURL(
    createRequire(import.meta.url).resolve(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright'),
  ).href
);
const { chromium } = browserLib.default || browserLib;
const output = process.env.DOCCRM_BROWSER_OUTPUT || join(repo, 'test-results/tickets');
await mkdir(output, { recursive: true });
const child = spawn(
  process.execPath,
  [apiRequire.resolve('ts-node/dist/bin.js'), '--files', 'test/tickets-browser.ts'],
  {
    cwd: join(repo, 'apps/api'),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DB_DATABASE: 'doccrm_test',
      REDIS_DB: '1',
      CORS_ORIGINS: 'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5185',
      JITWORD_ENABLED: 'false',
    },
  },
);
const ready = new Promise((resolveReady, reject) => {
  let text = '';
  const timeout = setTimeout(() => reject(new Error('API startup timeout')), 60000);
  child.stdout.on('data', (chunk) => {
    text += chunk.toString();
    const match = /TICKETS_BROWSER_READY=(\d+)/.exec(text);
    if (match) {
      clearTimeout(timeout);
      resolveReady(Number(match[1]));
    }
  });
  child.once('exit', () => {
    clearTimeout(timeout);
    reject(new Error('Isolated API exited'));
  });
  child.once('error', reject);
});
const passed = [],
  errors = [];
let browser,
  vite,
  page,
  phase = 'startup';
const pass = () => {
  passed.push(phase);
  console.log('PASS ' + phase);
};
try {
  const port = await ready;
  vite = await viteApi.createServer({
    root: join(repo, 'apps/web'),
    configFile: join(repo, 'apps/web/vite.config.ts'),
    server: {
      host: '127.0.0.1',
      port: 5185,
      strictPort: true,
      proxy: { '/api': { target: 'http://127.0.0.1:' + port, changeOrigin: true } },
    },
  });
  await vite.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    timezoneId: 'Asia/Shanghai',
  });
  page.setDefaultTimeout(25000);
  page.on('pageerror', (error) => errors.push(error.message));
  const dialog = () => page.locator('.t-dialog:visible');
  const field = (label) =>
    dialog()
      .locator('.t-form__item')
      .filter({ has: page.locator('.t-form__label').filter({ hasText: label }) })
      .locator('input')
      .first();
  async function login(name) {
    await page.goto('http://127.0.0.1:5185/login');
    await page.getByPlaceholder('请输入邮箱', { exact: true }).fill(name + '@ticket-browser.test');
    await page
      .getByPlaceholder('请输入密码', { exact: true })
      .fill('Ticket-Browser-Synthetic-123!');
    const response = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/v1/auth/login',
    );
    await page.getByRole('button', { name: '登录', exact: true }).click();
    const token = (await (await response).json()).data.accessToken;
    await page.waitForURL('**/workspace');
    return token;
  }
  const token = await login('owner');
  async function prepare(path, body) {
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/${path}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 201, 'real setup ' + path);
    return (await response.json()).data;
  }
  const customer = await prepare('customers', { name: '工单浏览器虚构客户' });
  const contact = await prepare('contacts', { name: '虚构联系人', customerId: customer.id });
  const contract = await prepare('contracts', {
    name: '工单浏览器虚构合同',
    customerId: customer.id,
    amount: '100.00',
    signDate: '2026-01-01',
    archiveReference: 'SYNTHETIC-TICKET-ARCHIVE',
  });
  await prepare('contracts/' + contract.id + '/status', {
    status: 'SIGNED',
    signedConfirmed: true,
  });
  phase = 'real ticket creation, related customer/contact/contract and persistent details';
  await page.goto('http://127.0.0.1:5185/service/tickets');
  await page.getByRole('button', { name: '新建服务工单', exact: true }).click();
  await field('工单名称').fill('浏览器服务问题');
  await dialog().locator('textarea').fill('需要处理的虚构客户问题 <img src=x onerror=alert(1)>');
  for (const [placeholder, text] of [
    ['搜索工单客户', customer.name],
    ['搜索当前客户联系人', contact.name],
    ['搜索当前客户合同', contract.name],
  ]) {
    await dialog().getByPlaceholder(placeholder).click();
    await page.locator('.t-select-option').filter({ hasText: text }).click();
  }
  const created = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/service/tickets',
  );
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  const ticket = (await (await created).json()).data;
  await dialog().waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '受理工单', exact: true }).waitFor();
  assert.equal(await page.locator('img[src=x]').count(), 0);
  pass();
  phase = 'real PDF attachment upload and authorized byte download';
  await page.getByText('工单附件', { exact: true }).click();
  await page.getByRole('button', { name: '上传工单附件', exact: true }).click();
  const pdf = Buffer.from('%PDF-1.4\nSynthetic ticket attachment\n%%EOF');
  await dialog()
    .locator('input[type=file]')
    .setInputFiles({ name: 'ticket-evidence.pdf', mimeType: 'application/pdf', buffer: pdf });
  await dialog().locator('textarea').fill('客户问题的虚构附件');
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载附件', exact: true }).click();
  const download = await downloadEvent;
  assert.deepEqual(await readFile(await download.path()), pdf);
  pass();
  phase = 'assignment transfers access and the new owner accepts';
  await page.getByRole('button', { name: '分配 / 转派', exact: true }).click();
  await dialog().getByPlaceholder('搜索有权读取关联资料的人员').click();
  await page.locator('.t-select-option').filter({ hasText: '测试接收人' }).click();
  await dialog().locator('textarea').fill('转派给有权读取业务资料的人员');
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  await page.context().clearCookies();
  await login('other');
  await page.goto('http://127.0.0.1:5185/service/tickets');
  await page.getByText('浏览器服务问题', { exact: true }).first().click();
  async function action(name, reason, confirm = false) {
    await page.getByRole('button', { name, exact: true }).click();
    await dialog().locator('textarea').fill(reason);
    if (confirm) await dialog().locator('.t-checkbox').click();
    await dialog().getByRole('button', { name: '保存', exact: true }).click();
    await dialog().waitFor({ state: 'hidden' });
  }
  await action('受理工单', '确认受理并开始排查');
  pass();
  phase = 'processing notes, waiting, resolution and explicit close';
  await action('新增处理记录', '已经联系客户核对现场情况');
  await action('等待客户', '等待客户反馈复测结果');
  await action('继续处理', '收到补充资料，继续核查');
  await action('登记解决', '确认修复并记录客户复测结果');
  await action('关闭工单', '核对完整处理记录并确认关闭', true);
  pass();
  phase = 'manual customer feedback, statistics, history and mobile layout';
  await page.getByRole('button', { name: '登记客户评价', exact: true }).click();
  await field('客户评价').fill('4');
  await field('反馈来源或凭证编号').fill('虚构客户邮件 TICKET-001');
  await dialog().locator('textarea').fill('人工录入的虚构客户反馈');
  await dialog().locator('.t-checkbox').click();
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  await page.getByText('人工登记的客户评价', { exact: true }).waitFor();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(250);
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'page overflow',
    );
    await page.screenshot({ path: join(output, `ticket-detail-${width}.png`), fullPage: true });
  }
  await page.goto('http://127.0.0.1:5185/service/tickets');
  await page.getByText('4.0', { exact: true }).waitFor();
  await page.screenshot({ path: join(output, 'ticket-workbench-390.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: join(output, 'ticket-workbench-1440.png'), fullPage: true });
  await page.goto(`http://127.0.0.1:5185/service/tickets?recordId=${ticket.id}`);
  await page.getByText('人工登记的客户评价', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  pass();
  phase =
    'customer success plan with manual health assessment and currency-separated expected totals';
  await page.goto('http://127.0.0.1:5185/customer-success');
  await page.getByRole('button', { name: '新建客户成功计划', exact: true }).click();
  await field('计划名称').fill('浏览器续约跟进计划');
  await field('客户').click();
  await page.locator('.t-select-option').filter({ hasText: customer.name }).click();
  await field('原合同').click();
  await page.locator('.t-select-option').filter({ hasText: contract.name }).click();
  await dialog().locator('textarea').fill('依据虚构客户访谈人工评估，需跟进续约范围');
  await field('目标日期').fill('2099-01-01');
  await field('目标日期').press('Enter');
  await field('计划金额').fill('0.10');
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  await page.getByText('人工健康评估：需关注', { exact: true }).waitFor();
  pass();
  phase = 'confirmed customer success task and opportunity creation with mobile details';
  for (const name of ['确认创建跟进任务', '确认创建续约商机']) {
    await page.getByRole('button', { name, exact: true }).click();
    await dialog().locator('textarea').fill('人工确认按计划安排真实业务跟进');
    await dialog().locator('.t-checkbox').click();
    await dialog().getByRole('button', { name: '保存', exact: true }).click();
    await dialog().waitFor({ state: 'hidden' });
  }
  await page.getByRole('button', { name: '关联商机', exact: true }).waitFor();
  await page.getByRole('button', { name: '跟进任务', exact: true }).waitFor();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(200);
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'success plan overflow',
    );
    await page.screenshot({ path: join(output, `customer-success-${width}.png`), fullPage: true });
  }
  assert.deepEqual(errors, []);
  pass();
  await writeFile(
    join(output, 'browser-results.json'),
    JSON.stringify(
      {
        passed,
        browserErrors: errors,
        database: 'doccrm_test',
        realBusinessHttp: true,
        modelCalls: 0,
        jitwordLiveTested: false,
      },
      null,
      2,
    ),
  );
} catch (error) {
  await page?.screenshot({ path: join(output, 'failure.png'), fullPage: true }).catch(() => {});
  await writeFile(
    join(output, 'browser-results.json'),
    JSON.stringify(
      { passed, failedPhase: phase, error: error instanceof Error ? error.message : String(error) },
      null,
      2,
    ),
  );
  console.error('FAIL ' + phase + ': ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await vite?.close();
  if (child.connected) child.send('shutdown');
  await new Promise((resolveExit) => {
    const timeout = setTimeout(() => {
      child.kill();
      resolveExit();
    }, 10000);
    child.once('exit', () => {
      clearTimeout(timeout);
      resolveExit();
    });
    if (child.exitCode !== null) {
      clearTimeout(timeout);
      resolveExit();
    }
  });
}
