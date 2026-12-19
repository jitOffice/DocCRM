import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  req = createRequire(join(repo, 'apps/api/package.json'));
const webReq = createRequire(join(repo, 'apps/web/package.json'));
const viteModule = await import(pathToFileURL(webReq.resolve('vite')).href);
const { createServer } = viteModule.default || viteModule;
const { chromium } = await import(
  pathToFileURL(
    createRequire(import.meta.url).resolve(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright'),
  ).href
);
const output = process.env.DOCCRM_BROWSER_OUTPUT || join(repo, 'test-results/m6-roles');
await mkdir(output, { recursive: true });
const child = spawn(
  process.execPath,
  [req.resolve('ts-node/dist/bin.js'), '--files', 'test/m6-roles-browser.ts'],
  {
    cwd: join(repo, 'apps/api'),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DB_DATABASE: 'doccrm_test',
      REDIS_DB: '1',
      JITWORD_ENABLED: 'false',
      CORS_ORIGINS: 'http://127.0.0.1:5186,http://127.0.0.1:5173,http://localhost:5173',
    },
  },
);
const ready = new Promise((ok, fail) => {
  let log = '';
  const timer = setTimeout(() => fail(Error('API startup timeout')), 90000);
  child.stdout.on('data', (v) => {
    log += v;
    const match = /M6_ROLES_READY=(\d+)/.exec(log);
    if (match) {
      clearTimeout(timer);
      ok(Number(match[1]));
    }
  });
  child.stderr.on('data', (v) => process.stderr.write(v));
  child.on('exit', (code) => {
    clearTimeout(timer);
    fail(Error('Isolated API exited ' + code));
  });
});
let browser, vite;
const passed = [],
  errors = [];
try {
  const port = await ready;
  vite = await createServer({
    root: join(repo, 'apps/web'),
    configFile: join(repo, 'apps/web/vite.config.ts'),
    server: {
      host: '127.0.0.1',
      port: 5186,
      strictPort: true,
      proxy: { '/api': { target: 'http://127.0.0.1:' + port, changeOrigin: true } },
    },
  });
  await vite.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const [role, path, title] of [
    ['SYS_ADMIN', '/workspace', '工作台'],
    ['SALES', '/service/tickets', '服务工单'],
    ['SALES_MANAGER', '/business-overview', '经营'],
    ['FINANCE', '/finance/payments', '应收'],
    ['DELIVERY', '/delivery', '交付'],
    ['CUSTOMER_SUCCESS', '/customer-success', '客户成功'],
    ['M6_TEST_SERVICE', '/service/tickets', '服务工单'],
  ]) {
    const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        timezoneId: 'Asia/Shanghai',
      }),
      page = await context.newPage();
    page.on('pageerror', (e) => errors.push(role + ':' + e.message));
    await page.goto('http://127.0.0.1:5186/login');
    await page
      .getByPlaceholder('请输入邮箱', { exact: true })
      .fill(role.toLowerCase() + '@m6-browser.test');
    await page.getByPlaceholder('请输入密码', { exact: true }).fill('M6-Browser-Synthetic-2026!');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.waitForURL('**/workspace');
    await page.goto('http://127.0.0.1:5186' + path, { waitUntil: 'networkidle' });
    assert((await page.locator('body').innerText()).includes(title), role + ' authorized page');
    assert.equal(await page.locator('.t-alert--error').count(), 0, role + ' API errors');
    await page.screenshot({ path: join(output, role + '-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
      role + ' mobile horizontal overflow',
    );
    await page.screenshot({ path: join(output, role + '-mobile.png'), fullPage: true });
    passed.push(role);
    console.log('PASS ' + role);
    await context.close();
  }
  assert.equal(errors.length, 0, 'Uncaught browser exceptions');
  await writeFile(
    join(output, 'results.json'),
    JSON.stringify(
      {
        mode: 'ISOLATED_REAL_API_ROLE_SMOKE',
        database: 'doccrm_test',
        passed,
        errors,
        realJitword: false,
        realModelCalls: 0,
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.error(e);
  process.exitCode = 1;
  await writeFile(
    join(output, 'results.json'),
    JSON.stringify({ passed, errors, error: e.message }, null, 2),
  );
} finally {
  await browser?.close();
  await vite?.close();
  if (child.connected) child.send('shutdown');
  await new Promise((r) => {
    const t = setTimeout(() => {
      child.kill();
      r();
    }, 10000);
    child.once('exit', () => {
      clearTimeout(t);
      r();
    });
    if (child.exitCode !== null) {
      clearTimeout(t);
      r();
    }
  });
}
