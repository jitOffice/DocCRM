import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const repo = process.cwd();
const apiRequire = createRequire(join(repo, 'apps/api/package.json'));
const env = apiRequire('dotenv').parse(await readFile(join(repo, '.env')));
const playwrightPath = process.env.PLAYWRIGHT_MODULE_PATH;
if (!playwrightPath) throw Error('Set PLAYWRIGHT_MODULE_PATH to an existing Playwright package');
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const base = process.env.DOCCRM_PREVIEW_BASE || 'http://127.0.0.1:5173';
const output = join(repo, 'work/attachment-preview/browser');
await mkdir(output, { recursive: true });
const checks = [];
const ids = [];
let customerId;
let browser;
let page;
let token;
const pass = (name) => {
  checks.push(name);
  console.log('PASS ' + name);
};
async function api(path, options = {}) {
  const res = await fetch(base + '/api/v1' + path, {
    ...options,
    signal: AbortSignal.timeout(30000),
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...options.headers },
  });
  if (!res.ok)
    throw Error('API ' + path + ' HTTP ' + res.status + ' ' + (await res.text()).slice(0, 250));
  return (await res.json()).data;
}
async function upload(name, bytes, previous) {
  const form = new FormData();
  form.set('businessType', 'customer');
  form.set('businessId', customerId);
  form.set('name', name);
  form.set('category', 'OTHER');
  if (previous) form.set('previousVersionId', previous);
  form.set('file', new Blob([bytes]), name);
  const result = await api('/documents/local', { method: 'POST', body: form });
  ids.push(result.id);
  return result;
}
try {
  token = (
    await api('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sales.demo@doccrm.local', password: env.SEED_ADMIN_PASSWORD }),
    })
  ).accessToken;
  customerId = (
    await api('/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: '附件预览验收 ' + new Date().toISOString(),
        customerType: 'ENTERPRISE',
        status: 'PROSPECT',
      }),
    })
  ).id;
  const original = await readFile(join(repo, 'apps/api/test/fixtures/jitword-sample.docx'));
  const a = await upload('在线预览第一版.docx', original);
  const { zipSync, unzipSync, strToU8 } = apiRequire('fflate');
  const parts = unzipSync(original);
  parts['word/document.xml'] = strToU8(
    new TextDecoder()
      .decode(parts['word/document.xml'])
      .replace('DocCRM', 'PREVIEW VERSION TWO DocCRM'),
  );
  const revised = Buffer.from(zipSync(parts));
  const b = await upload('在线预览第二版.docx', revised, a.id);
  await upload('独立附件.txt', Buffer.from('另一个附件的真实正文：在线预览验收。'));
  await upload('旧版格式.doc', await readFile(join(repo, 'apps/api/test/fixtures/sample.doc')));
  pass('real development login, customer and attachment uploads');
  const authorization = await api('/documents/local/' + a.id + '/preview-authorization', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ businessType: 'customer', businessId: customerId, version: 1 }),
  });
  assert.equal(authorization.document.id, a.id);
  pass('real development preview authorization');
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  page = await browser.newPage({
    viewport: { width: 1440, height: 1050 },
    timezoneId: 'Asia/Shanghai',
  });
  page.setDefaultTimeout(25000);
  const requests = [];
  const pageErrors = [];
  page.on('request', (r) => requests.push({ method: r.method(), url: r.url() }));
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('response', async (r) => {
    if (r.status() >= 400 && r.url().includes('/api/'))
      console.log('HTTP_FAILURE ' + r.status() + ' ' + new URL(r.url()).pathname);
  });
  page.on('requestfailed', (r) =>
    console.log('NETWORK_FAILURE ' + new URL(r.url()).pathname + ' ' + r.failure()?.errorText),
  );
  let loggedIn = false;
  for (let attempt = 0; attempt < 3 && !loggedIn; attempt++) {
    const initialRefresh = page.waitForResponse((r) =>
      new URL(r.url()).pathname.endsWith('/auth/refresh'),
    );
    await page.goto(base + '/login');
    await initialRefresh;
    if (new URL(page.url()).pathname !== '/login') {
      loggedIn = true;
      break;
    }
    await page.getByPlaceholder('请输入邮箱', { exact: true }).fill('sales.demo@doccrm.local');
    await page.getByPlaceholder('请输入密码', { exact: true }).fill(env.SEED_ADMIN_PASSWORD);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    try {
      await page.waitForURL((url) => url.pathname !== '/login', {
        waitUntil: 'domcontentloaded',
        timeout: 15000,
      });
      loggedIn = true;
    } catch {
      console.log('Retrying real UI login after development service reload');
    }
  }
  assert.ok(loggedIn, 'real UI login must succeed');
  await page.goto(base + '/crm/customers?recordId=' + customerId);
  await page.locator('.crm-detail-drawer:visible').waitFor();
  await page
    .locator('.crm-detail-drawer:visible .t-tabs__nav-item')
    .getByText('协同文档', { exact: true })
    .click();
  await page.locator('.crm-detail-drawer:visible .local-documents').waitFor();
  const panel = page.locator('.local-documents');
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await panel
        .getByText('在线预览第一版.docx', { exact: true })
        .filter({ visible: true })
        .waitFor({ timeout: 10000 });
      break;
    } catch (error) {
      if (attempt === 3) throw error;
      console.log('Retrying real attachment list after development service reload');
      await panel.getByRole('button', { name: '刷新', exact: true }).click();
    }
  }
  const row = (name) => panel.locator('tbody tr').filter({ hasText: name });
  const preview = () => page.locator('.attachment-preview:visible');
  const open = async (name) => {
    await row(name).getByRole('button', { name: '预览', exact: true }).click();
    await preview()
      .getByText('文档加载成功 · 只读预览', { exact: true })
      .waitFor({ timeout: 60000 });
  };
  const close = async () => {
    await page.locator('.t-dialog:visible .t-dialog__close').click();
    await preview().waitFor({ state: 'hidden' });
  };
  const beforePreview = requests.length;
  await open('在线预览第一版.docx');
  const layoutMetrics = await page.evaluate(() => {
    const selectors = {
      dialog: '.attachment-preview-dialog',
      dialogBody: '.attachment-preview-dialog .t-dialog__body--fullscreen--without-footer',
      previewSection: '.attachment-preview',
      success: '.attachment-preview__success',
      host: '.attachment-preview__host',
      sdkRoot: '.attachment-preview__host .jwfp-root.preview-app',
      toolbar: '.attachment-preview__host .jwfp-root .preview-toolbar',
      workspace: '.attachment-preview__host .jwfp-root .preview-workspace',
    };
    const metrics = Object.fromEntries(
      Object.entries(selectors).map(([name, selector]) => {
        const element = document.querySelector(selector);
        if (!element) return [name, null];
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return [name, {
          className: element.className,
          top: Math.round(rect.top),
          bottom: Math.round(rect.bottom),
          height: Math.round(rect.height),
          clientHeight: element.clientHeight,
          scrollHeight: element.scrollHeight,
          computedHeight: style.height,
          maxHeight: style.maxHeight,
          display: style.display,
          flex: style.flex,
          minHeight: style.minHeight,
          overflow: style.overflow,
        }];
      }),
    );
    const dialog = document.querySelector('.attachment-preview-dialog');
    const dialogStyle = dialog ? getComputedStyle(dialog) : null;
    const children = dialog
      ? [...dialog.children].map((element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return {
            tag: element.tagName,
            className: element.className,
            top: Math.round(rect.top),
            bottom: Math.round(rect.bottom),
            height: Math.round(rect.height),
            marginTop: style.marginTop,
            marginBottom: style.marginBottom,
            paddingTop: style.paddingTop,
            paddingBottom: style.paddingBottom,
            maxHeight: style.maxHeight,
            flex: style.flex,
            display: style.display,
          };
        })
      : [];
    return {
      viewport: { width: innerWidth, height: innerHeight },
      dialogComputed: dialogStyle && {
        paddingTop: dialogStyle.paddingTop,
        paddingBottom: dialogStyle.paddingBottom,
        marginTop: dialogStyle.marginTop,
        marginBottom: dialogStyle.marginBottom,
        alignItems: dialogStyle.alignItems,
        justifyContent: dialogStyle.justifyContent,
        flexDirection: dialogStyle.flexDirection,
        gap: dialogStyle.gap,
      },
      children,
      metrics,
    };
  });
  console.log('PREVIEW_LAYOUT ' + JSON.stringify(layoutMetrics));
  assert.ok(
    layoutMetrics.metrics.dialogBody.bottom >= layoutMetrics.viewport.height - 8,
    'fullscreen dialog body must reach the bottom of the viewport',
  );
  assert.equal(
    layoutMetrics.metrics.dialogBody.maxHeight,
    'none',
    'fullscreen dialog body must not inherit the global modal max-height',
  );
  assert.ok(
    layoutMetrics.metrics.host.bottom >= layoutMetrics.viewport.height - 24,
    'Preview SDK host must fill the remaining viewport height',
  );
  const sdkVersion = await page.evaluate(() => window.JitWordFilePreview?.version);
  assert.ok(sdkVersion);
  console.log('SDK_VERSION ' + sdkVersion);
  await preview().getByText('DocCRM 客户需求调研说明', { exact: false }).first().waitFor();
  assert.equal(await preview().locator('[contenteditable=true]').count(), 0);
  assert.equal(
    await preview()
      .getByRole('link', { name: /Word 在线编辑/ })
      .count(),
    0,
  );
  assert.equal(await preview().getByRole('button', { name: '上传文件', exact: true }).count(), 0);
  await page.screenshot({ path: join(output, 'docx-preview.png'), fullPage: true });
  pass('actual vendor Preview SDK renders DOCX in read-only mode');
  const previewRequests = requests.slice(beforePreview);
  assert.ok(previewRequests.some((r) => r.url.endsWith('/preview')));
  assert.equal(
    previewRequests.filter((r) =>
      ['ticket', '/snapshots', '/from-local', '/save'].some((part) => r.url.includes(part)),
    ).length,
    0,
  );
  pass('preview never invokes editing, saving or version creation APIs');
  await page.keyboard.press('Escape');
  await preview().waitFor({ state: 'hidden' });
  assert.ok(await panel.isVisible());
  pass('closing preview returns to the original attachment list');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    row('在线预览第一版.docx').getByRole('button', { name: '下载原始附件', exact: true }).click(),
  ]);
  assert.equal(download.suggestedFilename(), '在线预览第一版.docx');
  const downloadedPath = await download.path();
  assert.deepEqual(await readFile(downloadedPath), original);
  pass('unchanged download button downloads exact original bytes');
  await open('在线预览第二版.docx');
  await preview().getByText('PREVIEW VERSION TWO DocCRM', { exact: false }).first().waitFor();
  await close();
  await open('在线预览第一版.docx');
  assert.equal(
    await preview().getByText('PREVIEW VERSION TWO DocCRM', { exact: false }).count(),
    0,
  );
  await close();
  pass('version 1 and version 2 render their own files');
  await open('独立附件.txt');
  await preview().getByText('另一个附件的真实正文', { exact: false }).first().waitFor();
  await close();
  pass('multiple attachments render independently');
  await row('旧版格式.doc').getByRole('button', { name: '预览', exact: true }).click();
  await preview()
    .getByRole('alert')
    .getByText(/不支持在线预览/)
    .waitFor();
  assert.equal(await preview().getByText('文档加载成功 · 只读预览').count(), 0);
  await close();
  pass('unsupported legacy DOC shows a truthful Chinese error');
  await page.reload();
  await page
    .locator('.crm-detail-drawer:visible .t-tabs__nav-item')
    .getByText('协同文档', { exact: true })
    .click();
  await row('在线预览第一版.docx').waitFor();
  pass('attachment list survives a real page refresh');
  for (const width of [1920, 1280, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    const actions =
      width <= 680
        ? panel
            .locator('.local-documents__cards article')
            .filter({ hasText: '在线预览第一版.docx' })
        : row('在线预览第一版.docx');
    const p = actions.getByRole('button', { name: '预览', exact: true }),
      d = actions.getByRole('button', { name: '下载原始附件', exact: true });
    await p.scrollIntoViewIfNeeded();
    assert.ok(await p.isVisible());
    assert.ok(await d.isVisible());
    const pb = await p.boundingBox(),
      db = await d.boundingBox();
    assert.ok(pb.x + pb.width <= db.x || pb.y + pb.height <= db.y, 'buttons must not overlap');
    if (width === 390) {
      await p.click();
      await preview()
        .getByText('文档加载成功 · 只读预览', { exact: true })
        .waitFor({ timeout: 60000 });
      const bounds = await page.locator('.t-dialog:visible').boundingBox();
      assert.ok(bounds.width <= width);
      await page.screenshot({ path: join(output, 'mobile-preview.png'), fullPage: true });
      await close();
    }
  }
  pass('1920/1280/768/390px button layout and mobile preview');
  for (const [row, expected] of [
    [a, original],
    [b, revised],
  ]) {
    const auth = await api('/documents/local/' + row.id + '/preview-authorization', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        businessType: 'customer',
        businessId: customerId,
        version: row.version,
      }),
    });
    const result = await fetch(base + '/api/v1/documents/local/' + row.id + '/preview', {
      headers: { Authorization: 'Bearer ' + token, 'X-Document-Preview-Token': auth.token },
    });
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), expected);
  }
  pass('real development files remain unchanged after browser previews');
  await writeFile(
    join(output, 'acceptance.json'),
    JSON.stringify(
      {
        base,
        customerId,
        passed: checks.length,
        checks,
        sdkVersion,
        pageErrors,
        at: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.error(e.stack);
  if (page) {
    console.error('Browser URL: ' + page.url());
    await page.screenshot({ path: join(output, 'failure.png'), fullPage: true }).catch(() => {});
    console.error((await page.locator('body').innerText()).slice(-1000));
  }
  await writeFile(
    join(output, 'failure.json'),
    JSON.stringify({ passed: checks.length, checks, error: e.message }, null, 2),
  );
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  // Remove only the fixtures created by this run, through real business APIs.
  for (const id of ids.reverse())
    try {
      await api('/documents/local/' + id, { method: 'DELETE' });
    } catch (e) {
      console.error('Fixture cleanup ' + id + ': ' + e.message);
    }
  if (customerId)
    try {
      await api('/customers/' + customerId, { method: 'DELETE' });
    } catch (e) {
      console.error('Customer cleanup: ' + e.message);
    }
}
