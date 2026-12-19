import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const requireApi = createRequire(join(repo, 'apps/api/package.json'));
const playwrightImported = await import(
  pathToFileURL(
    createRequire(import.meta.url).resolve(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright'),
  ).href
);
const { chromium } = playwrightImported.default || playwrightImported;
const output = process.env.DOCCRM_BROWSER_OUTPUT || join(repo, 'test-results/jitword-live');
await mkdir(output, { recursive: true });
const passes = [];
let browser;
let phase = 'start isolated API';
let fixture;
const child = spawn(
  process.execPath,
  [requireApi.resolve('ts-node/dist/bin.js'), '--files', 'test/jitword-live-harness.ts'],
  {
    cwd: join(repo, 'apps/api'),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: { ...process.env, DOCCRM_JITWORD_LIVE: 'true' },
  },
);
const pending = new Map();
const messages = new Map();
child.on('message', (message) => {
  messages.set(message.type, message);
  pending.get(message.type)?.(message);
});
let diagnostic = '';
child.stderr.on('data', (data) => {
  diagnostic += data.toString();
});
child.stdout.on('data', (data) => {
  diagnostic += data.toString();
  for (const line of data.toString().split(/\r?\n/))
    if (line.startsWith('VENDOR_STATUS ')) console.log(line);
});
function waitMessage(type, timeout = 90000) {
  if (messages.has(type)) return Promise.resolve(messages.get(type));
  return new Promise((resolveReady, reject) => {
    const timer = setTimeout(() => reject(Error('Harness timeout: ' + type)), timeout);
    pending.set(type, (message) => {
      clearTimeout(timer);
      resolveReady(message);
    });
    child.once('exit', () => {
      clearTimeout(timer);
      reject(Error('Harness exited before ' + type + ': ' + diagnostic.slice(-1200)));
    });
  });
}
const pass = (name) => {
  passes.push(name);
  console.log('PASS ' + name);
};
const texts = [
  'DocCRM 客户需求调研说明',
  '客户名称：杭州云杉智造科技有限公司',
  '客户简称：云杉智造',
  '行业：智能制造',
  '客户需求：',
  '1. 统一管理销售线索。',
  '2. 建立客户档案。',
  '3. 建立联系人管理机制。',
  '4. 管理销售商机。',
  '5. 管理合同。',
  '6. 管理客户跟进记录。',
];
const bytes = await readFile(join(repo, 'apps/api/test/fixtures/jitword-sample.docx'));
async function waitEditor(page, index = 0) {
  await page.waitForFunction((index) => window.__editors?.length > index, index, {
    timeout: 60000,
  });
  await page.evaluate(async (index) => {
    await window.__editors[index].ready();
  }, index);
}
async function content(page, expected = '') {
  for (let attempt = 0; attempt < 45; attempt++) {
    try {
      const text = await page.evaluate(async () =>
        JSON.stringify(await window.__editors.at(-1).getContent({ formats: ['json', 'text'] })),
      );
      if (typeof text === 'string' && text.includes(expected)) return text;
    } catch {
      /* The handshake can finish before document content is loaded. */
    }
    await page.waitForTimeout(1000);
  }
  throw Error('Native persisted content did not become readable');
}
async function closeEditor(page) {
  await page.locator('.jitword-dialog .t-dialog__close').click();
  await page.waitForTimeout(1000);
}
async function selectAttachment(page, name) {
  const select = page.locator('.online-collaboration .t-select');
  await select.waitFor({ state: 'visible' });
  await select.click();
  // Wait for the real upload/list refresh. Escape also closes the business drawer,
  // so it cannot be used to poll a selector whose new attachment is still loading.
  const option = page.locator('.t-select-option:visible').filter({ hasText: name }).first();
  await option.waitFor({ state: 'visible', timeout: 45000 });
  await option.click();
}

async function openAttachment(page, name) {
  if (name) await selectAttachment(page, name);
  await page.getByRole('button', { name: '协同编辑', exact: true }).click();
}
async function uploadAttachment(page, name, buffer = bytes) {
  await page.getByRole('button', { name: '上传文档', exact: true }).click();
  await page.locator('.t-dialog:visible .t-input input').first().fill(name);
  await page
    .locator('input[type=file]')
    .setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
  await page.getByRole('button', { name: '上传并解析', exact: true }).click();
  await selectAttachment(page, name);
  // Wait for the real indexing worker; there is no fake online document data.
  await page.waitForTimeout(3500);
  await openAttachment(page);
}
async function waitImported(page) {
  // The iframe is hidden until completeImport has verified the persisted source.
  // Waiting for an absent loading element can pass before the dialog even mounts.
  await page.locator('.jitword-editor__host iframe').waitFor({ state: 'visible', timeout: 120000 });
  await page.locator('.jitword-editor__toolbar').getByText('可编辑', { exact: true }).waitFor();
  await page.waitForFunction(
    () => !document.querySelector('.jitword-editor__host.is-initializing'),
  );
  assert.equal(
    await page
      .locator('.jitword-dialog')
      .getByText(/初始化.*失败|权限已变化/)
      .count(),
    0,
  );
}

try {
  fixture = await waitMessage('ready');
  browser = await chromium.launch({
    channel: process.env.DOCCRM_BROWSER_CHANNEL || 'msedge',
    headless: true,
  });
  const pages = [];
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1080 } });
    await context.route('http://127.0.0.1:5173/api/**', async (route) => {
      const url = new URL(route.request().url());
      const response = await route.fetch({
        url: 'http://127.0.0.1:' + fixture.port + url.pathname + url.search,
      });
      await route.fulfill({ response });
    });
    await context.addInitScript(() => {
      window.__editors = [];
      let sdk;
      Object.defineProperty(window, 'JitWord', {
        configurable: true,
        get: () => sdk,
        set: (value) => {
          const original = value.createEditor;
          value.createEditor = function (config) {
            const instance = original.call(this, config);
            window.__editors.push(instance);
            return instance;
          };
          sdk = value;
        },
      });
    });
    const page = await context.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error')
        console.log('BROWSER ' + i + ' ' + message.text().slice(0, 500));
    });
    page.setDefaultTimeout(25000);
    page.on('response', async (response) => {
      if (response.url().includes('/source/') && response.url().endsWith('/complete')) {
        const payload = await response.json().catch(() => ({}));
        console.log('IMPORT COMPLETION ' + response.status() + ' ' + payload.message);
      }
    });
    pages.push(page);
    phase = 'login isolated user ' + i;
    await page.goto('http://127.0.0.1:5173/login');
    await page.locator('input').first().fill(fixture.emails[i]);
    await page.locator('input[type=password]').fill(fixture.password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.waitForURL((url) => !url.pathname.includes('/login'));
    await page.goto('http://127.0.0.1:5173/crm/customers?recordId=' + fixture.customerId);
    await page.locator('.online-collaboration').waitFor();
  }
  const [a, b, c] = pages;
  phase = 'upload DOCX through unified workspace and import with real JitWord SDK';
  await uploadAttachment(a, '客户需求调研说明.docx');
  await waitEditor(a);
  await waitImported(a);
  assert((await content(a, texts[1])).includes(texts[1]));
  pass('real DOCX upload → import → server export verification → READY / EDIT');
  const docId = await a.evaluate(() => window.__editors.at(-1).config.docId);
  const attachmentDocumentIds = { '客户需求调研说明.docx': docId };
  const remotePermission = await a.evaluate(() => window.__editors.at(-1).getPermission());
  await writeFile(join(output, 'permission-shape.json'), JSON.stringify(remotePermission, null, 2));
  await a
    .frameLocator('.jitword-editor__host iframe')
    .locator('[contenteditable=true]')
    .first()
    .waitFor({ state: 'visible' });
  await a.screenshot({ path: join(output, 'editor.png') });
  phase = 'open viewer and second editor on the same document';
  for (const page of [b, c]) {
    await page.reload();
  }
  await openAttachment(b);
  await openAttachment(c);
  await Promise.all([waitEditor(b), waitEditor(c)]);
  assert.equal(await b.evaluate(() => window.__editors.at(-1).config.docId), docId);
  assert.equal(await c.evaluate(() => window.__editors.at(-1).config.docId), docId);
  const bPermission = JSON.stringify(
    await b.evaluate(() => window.__editors.at(-1).getPermission()),
  );
  const cPermission = JSON.stringify(
    await c.evaluate(() => window.__editors.at(-1).getPermission()),
  );
  console.log(
    'Native permission shapes: ' + JSON.stringify({ viewer: bPermission, editor: cPermission }),
  );
  pass('same stable documentId for uploader, native viewer and second editor');
  phase = 'real collaboration and save';
  const mark = '协同验证 ' + Date.now();
  const surface = a
    .frameLocator('.jitword-editor__host iframe')
    .locator('[contenteditable=true]')
    .first();
  await surface.click();
  await surface.press('Control+End');
  await surface.press('Enter');
  await surface.pressSequentially(mark);
  await a.evaluate(async () => {
    await window.__editors.at(-1).save();
  });
  await c.waitForFunction(
    async (text) =>
      JSON.stringify(
        await window.__editors.at(-1).getContent({ formats: ['json', 'text'] }),
      ).includes(text),
    mark,
    { timeout: 45000 },
  );
  await b.waitForFunction(
    async (text) =>
      JSON.stringify(
        await window.__editors.at(-1).getContent({ formats: ['json', 'text'] }),
      ).includes(text),
    mark,
    { timeout: 45000 },
  );
  pass('A edit/save propagates to C and B through real vendor collaboration');
  let denied = false;
  try {
    await b.evaluate(async () =>
      window.__editors.at(-1).insertContent({ text: '只读不应允许写入' }),
    );
  } catch {
    denied = true;
  }
  assert(denied);
  assert.equal(
    await b.frameLocator('.jitword-editor__host iframe').locator('[contenteditable=true]').count(),
    0,
  );
  pass('native viewer rejects document mutation');
  phase = 'close, reopen and browser refresh preserve saved content';
  await closeEditor(a);
  await openAttachment(a);
  await waitEditor(a, 1);
  assert((await content(a, mark)).includes(mark));
  await a.reload();
  await openAttachment(a);
  await waitEditor(a);
  assert.equal(await a.evaluate(() => window.__editors.at(-1).config.docId), docId);
  assert((await content(a, mark)).includes(mark));
  pass('reopen + refresh retain documentId and saved edits');
  await closeEditor(a);
  phase = 'upload three independent attachments';
  const legacyBytes = await readFile(join(repo, 'apps/api/test/fixtures/sample.doc'));
  for (const [name, buffer] of [
    ['供应商信息登记表.doc', legacyBytes],
    ['合作协议.docx', bytes],
  ]) {
    const count = await a.evaluate(() => window.__editors.length);
    await uploadAttachment(a, name, buffer);
    await waitEditor(a, count);
    await waitImported(a);
    assert((await content(a)).length > 50);
    const attachmentDocId = await a.evaluate(() => window.__editors.at(-1).config.docId);
    assert(!Object.values(attachmentDocumentIds).includes(attachmentDocId));
    attachmentDocumentIds[name] = attachmentDocId;
    await closeEditor(a);
  }
  await a.screenshot({ path: join(output, 'attachment-selector.png') });
  await selectAttachment(a, '供应商信息登记表.doc');
  await openAttachment(a);
  await waitEditor(a, 3);
  const secondId = await a.evaluate(() => window.__editors.at(-1).config.docId);
  assert.notEqual(secondId, docId);
  await closeEditor(a);
  await selectAttachment(a, '客户需求调研说明.docx');
  await openAttachment(a);
  await waitEditor(a, 4);
  assert.equal(await a.evaluate(() => window.__editors.at(-1).config.docId), docId);
  assert((await content(a, mark)).includes(mark));
  await closeEditor(a);
  pass(
    'selector lists three attachments including real binary DOC; switching preserves distinct stable documentIds',
  );
  phase = 'terminal opportunity changes native document to readonly';
  await a.goto('http://127.0.0.1:5173/crm/opportunities?recordId=' + fixture.opportunityId);
  await uploadAttachment(a, '终态验证.docx');
  await waitEditor(a);
  await waitImported(a);
  const terminalDocId = await a.evaluate(() => window.__editors.at(-1).config.docId);
  await closeEditor(a);
  child.send('terminal');
  await waitMessage('terminal');
  await a.waitForTimeout(2000);
  await a.reload();
  await openAttachment(a);
  await waitEditor(a);
  assert.equal(await a.evaluate(() => window.__editors.at(-1).config.docId), terminalDocId);
  denied = false;
  try {
    await a.evaluate(async () =>
      window.__editors.at(-1).insertContent({ text: '终态不应允许写入' }),
    );
  } catch {
    denied = true;
  }
  assert(denied);
  pass('terminal opportunity reopens the same native document as readonly');
  await closeEditor(a);
  await a.goto('http://127.0.0.1:5173/crm/customers?recordId=' + fixture.customerId);
  phase = 'simulate vendor API outage without a local preview fallback';
  child.send('unavailable');
  await waitMessage('unavailable');
  await openAttachment(a, '客户需求调研说明.docx');
  await a
    .locator('.jitword-dialog')
    .getByText('在线文档服务暂时不可用，请稍后重试。', { exact: true })
    .waitFor({ timeout: 45000 });
  assert.equal(await a.locator('.local-docx-preview').count(), 0);
  pass('vendor outage displays its actionable error without docx-preview');
  await closeEditor(a);
  child.send('available');
  await waitMessage('available');
  phase = 'CRM revoke and reopen as native viewer';
  child.send('revoke');
  await waitMessage('revoked');
  await a.waitForTimeout(2000);
  await a.reload();
  await openAttachment(a, '客户需求调研说明.docx');
  await waitEditor(a);
  denied = false;
  try {
    await a.evaluate(async () =>
      window.__editors.at(-1).insertContent({ text: '撤权不应允许写入' }),
    );
  } catch {
    denied = true;
  }
  assert(denied);
  assert((await content(a, mark)).includes(mark));
  await a
    .frameLocator('.jitword-editor__host iframe')
    .locator('body')
    .filter({ hasText: mark })
    .waitFor();
  pass('revoked uploader reopens with fresh native READ permission and renders the saved document');
  await a.screenshot({ path: join(output, 'viewer.png') });
  await writeFile(
    join(output, 'result.json'),
    JSON.stringify(
      {
        realVendorAcceptance: true,
        passes,
        docId,
        attachmentDocumentIds,
        checkedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error('FAIL ' + phase + ': ' + error.message);
  const pages = browser?.contexts().flatMap((context) => context.pages()) || [];
  for (let i = 0; i < pages.length; i++) {
    await pages[i].screenshot({ path: join(output, 'failure-' + i + '.png') }).catch(() => {});
    await writeFile(
      join(output, 'failure-' + i + '.txt'),
      await pages[i]
        .locator('body')
        .innerText()
        .catch(() => ''),
    ).catch(() => {});
  }
  await writeFile(
    join(output, 'result.json'),
    JSON.stringify({ realVendorAcceptance: false, phase, error: error.message, passes }, null, 2),
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (child.connected) child.send('shutdown');
  await new Promise((resolveDone) => {
    const timer = setTimeout(() => {
      child.kill();
      resolveDone();
    }, 10000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolveDone();
    });
  });
}
