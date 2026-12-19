import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiRequire = createRequire(join(repo, 'apps/api/package.json'));
const webRequire = createRequire(join(repo, 'apps/web/package.json'));
const viteImport = await import(pathToFileURL(webRequire.resolve('vite')).href);
const viteApi = viteImport.default || viteImport;
const browserImport = await import(
  pathToFileURL(
    createRequire(import.meta.url).resolve(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright'),
  ).href
);
const { chromium } = browserImport.default || browserImport;
const output = process.env.DOCCRM_BROWSER_OUTPUT || join(repo, 'test-results/ai-graph');
await mkdir(output, { recursive: true });
// Protocol fixture only. All CRM/document/queue/graph paths below use real isolated infrastructure.
let mode = 'normal';
let modelCalls = 0;
const model = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  modelCalls++;
  if (!body.stream) {
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        choices: [{ message: { content: '连接成功' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 5, completion_tokens: 2 },
      }),
    );
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const text =
    '### 事实\n- 付款周期为三十天。[E1]\n### 推断\n- 回款进度可能受验收影响。[E1]\n### 建议\n- 核对验收和付款节点。[E1]';
  const send = (value) =>
    res.write(
      'data: ' +
        JSON.stringify({ choices: [{ delta: { content: value }, finish_reason: null }] }) +
        '\n\n',
    );
  if (mode === 'slow') {
    const first = setTimeout(() => send('### 事实\n- 付款周期为三十天。[E1]\n'), 400);
    const last = setTimeout(() => {
      send('### 推断\n- 待核对验收。[E1]\n### 建议\n- 跟进付款。[E1]');
      res.end('data: [DONE]\n\n');
    }, 10000);
    res.on('close', () => {
      clearTimeout(first);
      clearTimeout(last);
    });
    return;
  }
  send(text);
  res.write(
    'data: ' +
      JSON.stringify({
        choices: [{ delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 80, completion_tokens: 30 },
      }) +
      '\n\n',
  );
  res.end('data: [DONE]\n\n');
});
await new Promise((resolveReady) => model.listen(0, '127.0.0.1', resolveReady));
const modelOrigin = 'http://127.0.0.1:' + model.address().port;
const child = spawn(
  process.execPath,
  [apiRequire.resolve('ts-node/dist/bin.js'), '--files', 'test/ai-graph-browser.ts'],
  {
    cwd: join(repo, 'apps/api'),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DB_DATABASE: 'doccrm_test',
      REDIS_DB: '1',
      CORS_ORIGINS: 'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5184',
      DOCCRM_AI_TEST_ORIGINS: modelOrigin,
      JITWORD_ENABLED: 'false',
    },
  },
);
const ready = new Promise((resolveReady, reject) => {
  let text = '';
  const timeout = setTimeout(() => reject(new Error('API startup timeout')), 60000);
  child.stdout.on('data', (data) => {
    text += data.toString();
    const match = /AI_GRAPH_BROWSER_READY=(\d+)/.exec(text);
    if (match) {
      clearTimeout(timeout);
      resolveReady(Number(match[1]));
    }
  });
  child.once('exit', () => {
    clearTimeout(timeout);
    reject(new Error('Isolated API exited'));
  });
  child.once('error', (error) => {
    clearTimeout(timeout);
    reject(error);
  });
});
const passed = [];
let browser;
let vite;
let page;
let phase = 'startup';
const pass = (name) => {
  passed.push(name);
  console.log('PASS ' + name);
};
try {
  const port = await ready;
  vite = await viteApi.createServer({
    root: join(repo, 'apps/web'),
    configFile: join(repo, 'apps/web/vite.config.ts'),
    server: {
      host: '127.0.0.1',
      port: 5184,
      strictPort: true,
      proxy: {
        '/api': { target: `http://127.0.0.1:${port}`, changeOrigin: true },
        '/health': { target: `http://127.0.0.1:${port}`, changeOrigin: true },
      },
    },
  });
  await vite.listen();
  browser = await chromium.launch({
    channel: process.env.DOCCRM_BROWSER_CHANNEL || 'msedge',
    headless: true,
  });
  page = await browser.newPage({
    viewport: { width: 1440, height: 1050 },
    timezoneId: 'Asia/Shanghai',
  });
  page.setDefaultTimeout(25000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const dialog = () => page.locator('.t-dialog:visible');
  async function login(email) {
    await page.goto('http://127.0.0.1:5184/login');
    await page.getByPlaceholder('请输入邮箱', { exact: true }).fill(email);
    await page.getByPlaceholder('请输入密码', { exact: true }).fill('Ai-Browser-Synthetic-123!');
    const response = page.waitForResponse(
      (value) => new URL(value.url()).pathname === '/api/v1/auth/login',
    );
    await page.getByRole('button', { name: '登录', exact: true }).click();
    const token = (await (await response).json()).data.accessToken;
    await page.waitForURL('**/workspace');
    return token;
  }
  async function field(label, value) {
    await dialog()
      .locator('.t-form__item')
      .filter({ has: page.locator('.t-form__label').filter({ hasText: label }) })
      .locator('input')
      .first()
      .fill(value);
  }
  phase = 'provider management and connection protocol test';
  await login('ai-browser-admin@doccrm.test');
  await page.goto('http://127.0.0.1:5184/admin/ai-providers');
  await page.getByRole('button', { name: '新增服务商', exact: true }).click();
  await field('服务商名称', '浏览器测试模型');
  await field('模型名称', 'protocol-fixture');
  await field('API 基础地址', modelOrigin + '/v1');
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '设为默认', exact: true }).click();
  await page.getByRole('button', { name: '测试连接', exact: true }).click();
  await page.getByText('连接测试成功', { exact: true }).waitFor();
  pass(phase);
  await page.context().clearCookies();
  const ownerToken = await login('ai-browser-owner@doccrm.test');
  phase = 'real document upload and parsing';
  await page.goto('http://127.0.0.1:5184/crm/customers');
  await page.getByRole('button', { name: '新建客户', exact: true }).click();
  await dialog().locator('.t-form-item__name input').fill('AI 图谱浏览器验收客户');
  const customerResponse = page.waitForResponse(
    (value) =>
      value.request().method() === 'POST' && new URL(value.url()).pathname === '/api/v1/customers',
  );
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  const customerId = (await (await customerResponse).json()).data.id;
  await dialog().waitFor({ state: 'hidden' });
  await page.getByText('AI 图谱浏览器验收客户', { exact: true }).click();
  await page.locator('.t-tabs__nav-item').getByText('协同文档', { exact: true }).click();
  await page.getByRole('button', { name: '上传文档', exact: true }).click();
  await dialog().locator('input').first().fill('客户付款材料');
  await dialog()
    .locator('input[type=file]')
    .setInputFiles({
      name: 'evidence.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('付款周期为三十天，客户验收后付款。'),
    });
  await dialog().getByRole('button', { name: '上传并解析', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  await page.getByText('可检索', { exact: true }).filter({ visible: true }).waitFor();
  pass(phase);
  phase = 'evidence-grounded workspace and source navigation';
  await page.goto('http://127.0.0.1:5184/ai');
  await page
    .getByPlaceholder('例如：这个项目的付款周期是什么？有哪些回款风险和跟进建议？')
    .fill('付款周期是什么？');
  await page.getByPlaceholder('检索关键词（可选，例如付款周期）').fill('付款周期');
  await page.getByRole('button', { name: '检索并分析', exact: true }).click();
  await page.getByRole('heading', { name: '事实', exact: true }).waitFor();
  await page.getByRole('button', { name: '查看原文位置', exact: true }).click();
  await page
    .locator('.t-drawer--open')
    .getByText('付款周期为三十天，客户验收后付款。', { exact: true })
    .waitFor();
  await page.locator('.t-drawer--open .t-drawer__close-btn').click();
  await page.screenshot({ path: join(output, 'ai-workspace-1440.png'), fullPage: true });
  pass(phase);
  phase = 'human-confirmed draft creates one real CRM task';
  await page.getByRole('button', { name: '生成跟进任务草稿', exact: true }).click();
  await dialog().locator('input').first().fill('浏览器确认付款跟进');
  await dialog().getByRole('button', { name: '保存草稿', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  const before = await fetch(`http://127.0.0.1:${port}/api/v1/tasks`, {
    headers: { Authorization: 'Bearer ' + ownerToken },
  });
  assert.equal((await before.json()).data.total, 0);
  await page.getByRole('button', { name: '确认创建', exact: true }).click();
  await dialog().getByRole('button', { name: '确认创建', exact: true }).click();
  await page.getByText('已创建正式任务', { exact: false }).waitFor();
  const after = await fetch(`http://127.0.0.1:${port}/api/v1/tasks`, {
    headers: { Authorization: 'Bearer ' + ownerToken },
  });
  assert.equal((await after.json()).data.total, 1);
  pass(phase);
  phase = 'cancel preserves generated partial answer';
  mode = 'slow';
  await page
    .getByPlaceholder('例如：这个项目的付款周期是什么？有哪些回款风险和跟进建议？')
    .fill('请继续分析付款周期');
  await page.getByRole('button', { name: '检索并分析', exact: true }).click();
  await page
    .getByText('以下是生成中的或未通过引用校验的草稿，请核对证据。', { exact: true })
    .waitFor();
  await page.getByRole('button', { name: '终止生成', exact: true }).click();
  await page.getByText('已终止', { exact: true }).filter({ visible: true }).first().waitFor();
  assert((await page.locator('.ai-answer').allTextContents()).join('').includes('三十天'));
  mode = 'normal';
  pass(phase);
  phase = 'M5 authorized business snapshot and traceable analysis';
  await page.goto('http://127.0.0.1:5184/intelligence');
  await page.getByPlaceholder('选择已授权的业务记录').click();
  await page.locator('.t-select-option').filter({ hasText: 'AI 图谱浏览器验收客户' }).click();
  await page.getByText('数据读取时间', { exact: true }).waitFor();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(250);
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Intelligence horizontal overflow',
    );
    await page.screenshot({
      path: join(output, `business-intelligence-${width}.png`),
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByPlaceholder('补充文档关键词（可选）').fill('付款周期');
  await page.getByRole('button', { name: '结合文档生成分析', exact: true }).click();
  await page.getByText('结构化业务快照', { exact: false }).waitFor();
  await page.getByRole('button', { name: '查看原文位置', exact: true }).first().click();
  await page.getByText('数据读取时间', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  pass(phase);
  phase = 'real relationship graph and mobile views';
  for (let i = 0; i < 100; i++) {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/v1/graph/query?kind=customer&id=${customerId}&depth=1`,
      { headers: { Authorization: 'Bearer ' + ownerToken } },
    );
    if (response.ok && (await response.json()).data.nodes.length >= 3) break;
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  await page.goto(`http://127.0.0.1:5184/graph?kind=customer&recordId=${customerId}`);
  await page.getByRole('button', { name: '展开周边关系', exact: true }).waitFor();
  assert((await page.locator('.business-graph__canvas canvas').count()) > 0);
  assert((await page.locator('.business-graph .t-select').count()) > 0);
  assert(
    Number((await page.locator('.graph-footer').innerText()).match(/(\d+) 个节点/)?.[1]) >= 3,
    'At least three real projected nodes must be rendered',
  );
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(350);
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Horizontal overflow',
    );
    await page.screenshot({ path: join(output, `graph-${width}.png`), fullPage: true });
  }
  await page.goto('http://127.0.0.1:5184/ai');
  await page
    .getByPlaceholder('例如：这个项目的付款周期是什么？有哪些回款风险和跟进建议？')
    .waitFor();
  await page.screenshot({ path: join(output, 'ai-workspace-390.png'), fullPage: true });
  assert.deepEqual(errors, []);
  pass(phase);
  phase = 'M6 delivery project, milestone and acceptance UI';
  await page.setViewportSize({ width: 1440, height: 1000 });
  const prepare = async (path, body) => {
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/${path}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + ownerToken, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 201, 'Real business setup ' + path);
    return (await response.json()).data;
  };
  const contract = await prepare('contracts', {
    name: '浏览器交付合同',
    customerId,
    amount: '0.00',
    signDate: '2026-01-01',
    archiveReference: 'BROWSER-SYNTHETIC-ARCHIVE',
  });
  await prepare(`contracts/${contract.id}/status`, { status: 'SIGNED', signedConfirmed: true });
  await page.goto('http://127.0.0.1:5184/delivery');
  await page.getByRole('button', { name: '新建交付项目', exact: true }).click();
  await field('项目名称', '浏览器交付项目');
  await dialog().getByPlaceholder('搜索已授权的已签署合同').click();
  await page.locator('.t-select-option').filter({ hasText: '浏览器交付合同' }).click();
  await field('计划开始日', '2026-01-01');
  await dialog()
    .locator('.t-form__item')
    .filter({ hasText: '计划开始日' })
    .locator('input')
    .press('Enter');
  await field('计划截止日', '2026-12-31');
  await dialog()
    .locator('.t-form__item')
    .filter({ hasText: '计划截止日' })
    .locator('input')
    .press('Enter');
  await dialog().locator('input').first().focus();
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '新增交付任务', exact: true }).click();
  await field('任务名称', '浏览器部署验收');
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  async function applyState(button, reference) {
    await button.click();
    await dialog().locator('textarea').fill('浏览器验证的虚构业务结论');
    if (reference) await field('真实验收材料编号', reference);
    await dialog().getByRole('button', { name: '保存', exact: true }).click();
    await dialog().waitFor({ state: 'hidden' });
  }
  await applyState(
    page.locator('.delivery-actions').getByRole('button', { name: '开始交付', exact: true }),
  );
  await applyState(
    page.locator('.delivery-task').getByRole('button', { name: '开始处理', exact: true }),
  );
  await applyState(
    page.locator('.delivery-task').getByRole('button', { name: '提交验收', exact: true }),
  );
  await applyState(
    page.locator('.delivery-task').getByRole('button', { name: '确认验收', exact: true }),
    'BROWSER-TASK-ACCEPTED',
  );
  await applyState(
    page.locator('.delivery-actions').getByRole('button', { name: '确认验收', exact: true }),
    'BROWSER-PROJECT-ACCEPTED',
  );
  await page.getByText('验收材料：BROWSER-PROJECT-ACCEPTED', { exact: true }).waitFor();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(250);
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Delivery horizontal overflow',
    );
    await page.screenshot({ path: join(output, `delivery-${width}.png`), fullPage: true });
  }
  pass(phase);
  phase = 'M6 release and claim pool UI';
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:5184/crm/customers');
  await page.getByRole('button', { name: '新建客户', exact: true }).click();
  await dialog().locator('.t-form-item__name input').fill('公海浏览器验收客户');
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  await page.getByText('公海浏览器验收客户', { exact: true }).click();
  await page.getByRole('button', { name: '移入公海', exact: true }).click();
  await dialog().getByPlaceholder('填写回收原因').fill('浏览器验证公海回收');
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  await page.goto('http://127.0.0.1:5184/crm/lifecycle');
  await page.getByText('公海浏览器验收客户', { exact: true }).waitFor();
  await page.getByRole('button', { name: '领取', exact: true }).click();
  await dialog().getByPlaceholder('填写领取原因与后续跟进安排').fill('领取并安排新一轮跟进');
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  await page.getByText('领取成功，已按当前权限分配给你', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  pass(phase);
  await writeFile(
    join(output, 'browser-results.json'),
    JSON.stringify(
      {
        passed,
        browserErrors: errors,
        modelProtocolFixture: true,
        liveLlmVerified: false,
        jitwordLiveTested: false,
        database: 'doccrm_test',
        modelCalls,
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
      {
        passed,
        failedPhase: phase,
        error: error instanceof Error ? error.message : 'Unknown error',
        modelProtocolFixture: true,
        liveLlmVerified: false,
      },
      null,
      2,
    ),
  );
  console.error(
    'FAIL ' + phase + ': ' + (error instanceof Error ? error.message : 'Unknown error'),
  );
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
  await new Promise((resolveClose) => model.close(resolveClose));
}
