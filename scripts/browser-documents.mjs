import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Isolated MySQL doccrm_test and Redis DB 1; run serially with other integration tests.
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiRequire = createRequire(join(repo, 'apps/api/package.json'));
const webRequire = createRequire(join(repo, 'apps/web/package.json'));
const viteModule = await import(pathToFileURL(webRequire.resolve('vite')).href);
const { createServer } = viteModule.default || viteModule;
const playwrightModule = process.env.PLAYWRIGHT_MODULE_PATH || 'playwright';
const playwrightImported = await import(
  pathToFileURL(createRequire(import.meta.url).resolve(playwrightModule)).href
);
const { chromium } = playwrightImported.default || playwrightImported;
const output = process.env.DOCCRM_BROWSER_OUTPUT || join(repo, 'test-results/documents');
await mkdir(output, { recursive: true });
const passed = [];
let browser;
let vite;
let phase = 'isolated startup';
const child = spawn(
  process.execPath,
  [apiRequire.resolve('ts-node/dist/bin.js'), '--files', 'test/local-documents-browser.ts'],
  {
    cwd: join(repo, 'apps/api'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DB_DATABASE: 'doccrm_test',
      REDIS_DB: '1',
      CORS_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173,http://127.0.0.1:5183',
      JITWORD_ENABLED: 'false',
    },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  },
);
async function ready() {
  return new Promise((resolveReady, reject) => {
    let text = '';
    const timeout = setTimeout(() => reject(new Error('Isolated API startup timed out')), 60000);
    child.stdout.on('data', (data) => {
      text += data.toString();
      const match = /DOCUMENT_BROWSER_API_READY=(\d+)/.exec(text);
      if (match) {
        clearTimeout(timeout);
        resolveReady(Number(match[1]));
      }
    });
    child.once('exit', () => {
      clearTimeout(timeout);
      reject(new Error('Isolated API exited during startup'));
    });
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}
const pass = (name) => {
  passed.push(name);
  console.log('PASS ' + name);
};
try {
  const port = await ready();
  vite = await createServer({
    root: join(repo, 'apps/web'),
    configFile: join(repo, 'apps/web/vite.config.ts'),
    server: {
      port: 5183,
      host: '127.0.0.1',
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
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1050 },
    timezoneId: 'Asia/Shanghai',
  });
  page.setDefaultTimeout(20000);
  const browserErrors = [];
  page.on('pageerror', (error) => browserErrors.push(error.message));
  async function login(email) {
    await page.goto('http://127.0.0.1:5183/login');
    await page.getByPlaceholder('请输入邮箱', { exact: true }).fill(email);
    await page
      .getByPlaceholder('请输入密码', { exact: true })
      .fill('Document-Browser-Synthetic-123!');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.waitForURL('**/workspace');
  }
  phase = 'login and real customer fixture';
  await login('document-owner@doccrm.test');
  await page.goto('http://127.0.0.1:5183/crm/customers');
  await page.getByRole('button', { name: '新建客户', exact: true }).click();
  const dialog = () => page.locator('.t-dialog:visible');
  await dialog().locator('.t-form-item__name input').fill('文档浏览器验收客户');
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  await page.getByText('文档浏览器验收客户', { exact: true }).click();
  await page.locator('.t-tabs__nav-item').getByText('协同文档', { exact: true }).click();
  await page.getByRole('heading', { name: '本地文档资料' }).waitFor();
  pass(phase);

  phase = 'upload and real queue processing';
  await page.getByRole('button', { name: '上传文档', exact: true }).click();
  await dialog().locator('input').first().fill('浏览器付款条款');
  await dialog()
    .locator('input[type=file]')
    .setInputFiles({
      name: 'payment.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('付款周期为三十天。验收后付款，逾期应通知负责人。'),
    });
  await dialog().getByRole('button', { name: '上传并解析' }).click();
  await dialog().waitFor({ state: 'hidden' });
  await page.getByText('可检索', { exact: true }).filter({ visible: true }).waitFor();
  pass(phase);

  phase = 'search and source navigation';
  await page.getByPlaceholder('输入正文关键词，例如：付款周期').fill('付款周期');
  await page.getByRole('button', { name: '检索正文' }).click();
  await page.getByText('检索到 1 条证据', { exact: false }).waitFor();
  await page.getByRole('button', { name: '定位原文' }).click();
  const drawer = page.locator('.t-drawer:visible').last();
  await drawer
    .getByText('付款周期为三十天。验收后付款，逾期应通知负责人。', { exact: true })
    .waitFor();
  await page.screenshot({ path: join(output, 'source-location.png'), fullPage: true });
  await drawer.locator('.t-drawer__close-btn').click();
  pass(phase);

  phase = 'persistent library and responsive layout';
  await page.goto('http://127.0.0.1:5183/documents');
  await page.getByText('浏览器付款条款', { exact: true }).filter({ visible: true }).waitFor();
  await page.reload();
  await page.getByText('浏览器付款条款', { exact: true }).filter({ visible: true }).waitFor();
  for (const width of [1440, 1280, 390]) {
    await page.setViewportSize({ width, height: 950 });
    await page.waitForTimeout(350);
    if (width === 390) {
      await page
        .locator('.local-documents__cards')
        .getByRole('button', { name: '原文', exact: true })
        .click();
      const mobileDrawer = page.locator('.t-drawer:visible').last();
      await mobileDrawer
        .getByText('付款周期为三十天。验收后付款，逾期应通知负责人。', { exact: true })
        .waitFor();
      await page.screenshot({ path: join(output, 'source-location-mobile.png'), fullPage: true });
      await mobileDrawer.locator('.t-drawer__close-btn').click();
      await page.waitForFunction(() => !document.querySelector('.t-drawer--open'));
      await page.waitForTimeout(350);
    }
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `Page overflow at ${width}`,
    );
    await page.screenshot({ path: join(output, `document-library-${width}.png`), fullPage: true });
  }
  assert.deepEqual(browserErrors, []);
  pass(phase);

  phase = 'second account cannot search private documents';
  await page.context().clearCookies();
  await page.goto('http://127.0.0.1:5183/login');
  await login('document-outsider@doccrm.test');
  await page.goto('http://127.0.0.1:5183/documents');
  await page.getByText('暂无本地文档', { exact: true }).filter({ visible: true }).waitFor();
  await page.getByPlaceholder('输入正文关键词，例如：付款周期').fill('付款周期');
  await page.getByRole('button', { name: '检索正文' }).click();
  await page.getByText('检索到 0 条证据', { exact: false }).waitFor();
  pass(phase);
  await writeFile(
    join(output, 'browser-results.json'),
    JSON.stringify(
      { passed, browserErrors, database: 'doccrm_test', jitwordLiveTested: false },
      null,
      2,
    ),
  );
} catch (error) {
  await writeFile(
    join(output, 'browser-results.json'),
    JSON.stringify(
      {
        passed,
        failedPhase: phase,
        error: error instanceof Error ? error.message : 'Unknown failure',
      },
      null,
      2,
    ),
  );
  console.error(
    'FAIL ' + phase + ': ' + (error instanceof Error ? error.message : 'Unknown failure'),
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
}
