/** Browser component smoke with explicit offline fixtures. This is NOT the
 * real vendor acceptance flow. No application database, .env or credentials. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(join(repo, 'apps/web/package.json'));
const viteModule = await import(pathToFileURL(req.resolve('vite')).href);
const { createServer } = viteModule.default || viteModule;
const vue = (await import(pathToFileURL(req.resolve('@vitejs/plugin-vue')).href)).default;
const output = process.env.DOCCRM_BROWSER_OUTPUT || join(repo, 'test-results/snapshots-offline');
const temp = await mkdtemp(join(tmpdir(), 'doccrm-browser-offline-'));
const binding = 'b6d1df0d-7f73-414f-8889-56fa1ced3000';
const base = '/api/v1/documents/bindings/' + binding + '/snapshots';
const row = (id, version) => ({
  id,
  version,
  current: version === 2,
  sha256: 'a'.repeat(64),
  byteSize: 1234,
  createdByName: '离线测试用户',
  createdAt: '2026-11-17T00:00:00Z',
  source: 'SERVER_EXPORT_VERIFIED',
});
const items = [row('v1', 1), row('v2', 2)];
let current = 2,
  denied = false;
const comments = [];
const passed = [];
const json = (res, data, status = 200) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(
    JSON.stringify(
      status === 200 ? { code: 0, data } : { code: 40300, message: '当前账号无权查看正文' },
    ),
  );
};
let browser, server, socket;
try {
  await mkdir(output, { recursive: true });
  await writeFile(
    join(temp, 'index.html'),
    '<meta charset="utf-8"><style>body{margin:24px;font-family:Arial,Microsoft YaHei,sans-serif;color:var(--td-text-color-primary)}</style><div id="app"></div><script type="module" src="/main.js"></script>',
  );
  await writeFile(
    join(temp, 'main.js'),
    `import {createApp,h} from 'vue';import TDesign from 'tdesign-vue-next';import '/@fs/${req.resolve('tdesign-vue-next/dist/tdesign.css').replaceAll('\\', '/')}';import Panel from '/@fs/${repo.replaceAll('\\', '/')}/apps/web/src/components/crm/DocumentSnapshotsPanel.vue';const app=createApp({render:()=>h(Panel,{bindingId:'${binding}',canManage:true})});app.use(TDesign);app.mount('#app');`,
  );
  server = await createServer({
    configFile: false,
    root: temp,
    envDir: false,
    cacheDir: join(temp, 'cache'),
    plugins: [
      vue(),
      {
        name: 'explicit-offline-fixtures',
        configureServer(vite) {
          vite.middlewares.use(async (request, res, next) => {
            if (!request.url?.startsWith(base)) return next();
            if (denied) return json(res, {}, 403);
            const suffix = request.url.slice(base.length).split('?')[0];
            if (suffix === '')
              return json(res, {
                items: items.map((r) => ({ ...r, current: r.version === current })),
                currentVersion: current,
              });
            if (suffix === '/diff')
              return json(res, {
                changes: [
                  { type: 'remove', text: '第一版正文' },
                  { type: 'add', text: '第二版正文' },
                ],
              });
            if (suffix.endsWith('/restore')) {
              current++;
              items.push(row('v' + current, current));
              return json(res, { message: 'CRM 历史快照已恢复' });
            }
            if (suffix === '/comments' && request.method === 'POST') {
              let data = '';
              for await (const chunk of request) data += chunk;
              const c = {
                ...JSON.parse(data),
                id: 'comment-' + comments.length,
                createdByName: '离线批注作者',
                createdAt: '2026-11-17T00:00:00Z',
              };
              comments.push(c);
              return json(res, c);
            }
            if (suffix.endsWith('/comments')) return json(res, { items: comments });
            const r = items.find((x) => suffix === '/' + x.id);
            if (r) return json(res, { ...r, text: r.version === 1 ? '第一版正文' : '第二版正文' });
            return json(res, {}, 404);
          });
        },
      },
    ],
    resolve: {
      alias: [
        { find: '@', replacement: join(repo, 'apps/web/src') },
        { find: '@doccrm/shared', replacement: join(repo, 'packages/shared/src/index.ts') },
        { find: /^vue$/, replacement: req.resolve('vue/dist/vue.esm-bundler.js') },
        { find: /^tdesign-vue-next$/, replacement: req.resolve('tdesign-vue-next') },
      ],
    },
    server: {
      host: '127.0.0.1',
      port: 0,
      watch: { ignored: ['**/profile/**', '**/cache/**'] },
      fs: { allow: [temp, repo] },
    },
  });
  await server.listen();
  const url = 'http://127.0.0.1:' + server.httpServer.address().port;
  const exe =
    process.env.DOCCRM_BROWSER_EXECUTABLE ||
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  if (!existsSync(exe)) throw Error('Browser executable missing');
  browser = spawn(
    exe,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--remote-debugging-port=0',
      '--user-data-dir=' + join(temp, 'profile'),
      'about:blank',
    ],
    { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
  );
  const endpoint = await new Promise((done, reject) => {
    let text = '';
    const timeout = setTimeout(() => reject(Error('Browser startup timeout')), 20000);
    browser.stderr.on('data', (b) => {
      text += b;
      const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(text);
      if (m) {
        clearTimeout(timeout);
        done(m[1]);
      }
    });
    browser.once('error', reject);
  });
  const port = new URL(endpoint).port;
  const target = await (
    await fetch('http://127.0.0.1:' + port + '/json/new?' + encodeURIComponent(url), {
      method: 'PUT',
    })
  ).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, reject) => {
    socket.onopen = done;
    socket.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  socket.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.reject(Error(m.error.message));
      else p.resolve(m.result);
    }
  };
  const command = (method, params = {}) =>
    new Promise((resolveCommand, reject) => {
      const n = ++id;
      pending.set(n, { resolve: resolveCommand, reject });
      socket.send(JSON.stringify({ id: n, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await command('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expression) => {
    const end = Date.now() + 45000;
    while (Date.now() < end) {
      if (await evaluate(expression)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error('Browser assertion timeout: ' + expression);
  };
  const click = (label) =>
    evaluate(
      `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(label)})?.click()`,
    );
  await command('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await command('Runtime.enable');
  await command('Page.enable');
  await waitFor("document.querySelectorAll('.snapshot-version').length===2");
  passed.push('真实 Vue 组件显示离线版本列表');
  await evaluate("document.querySelector('.snapshot-version').click()");
  await waitFor("document.querySelector('.snapshot-body')?.textContent==='第一版正文'");
  passed.push('历史版本详情和作者');
  await evaluate(
    "const select=document.querySelector('select');select.value='v2';select.dispatchEvent(new Event('change',{bubbles:true}));",
  );
  await click('比较正文');
  await waitFor("document.querySelector('.snapshot-diff')?.textContent.includes('第二版正文')");
  passed.push('版本正文差异');
  await evaluate('window.confirm=()=>true');
  await click('恢复 CRM 快照');
  await waitFor("document.querySelectorAll('.snapshot-version').length===3");
  assert.equal(current, 3);
  passed.push('恢复创建新 CRM 版本');
  await evaluate(
    "const el=document.querySelector('.snapshot-body');const r=document.createRange();r.selectNodeContents(el);const s=window.getSelection();s.removeAllRanges();s.addRange(r);el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));",
  );
  await evaluate(
    "const field=document.querySelector('textarea');field.value='浏览器离线批注';field.dispatchEvent(new Event('input',{bubbles:true}));",
  );
  await click('保存批注');
  await waitFor("document.body.textContent.includes('浏览器离线批注')");
  passed.push('选中版本原文并保存业务批注');
  await click('定位版本原文');
  await waitFor("!!document.querySelector('mark')");
  passed.push('原文定位高亮');
  const screenshot = await command('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  await writeFile(join(output, 'snapshots-offline.png'), Buffer.from(screenshot.data, 'base64'));
  denied = true;
  await click('刷新历史');
  await waitFor(
    "document.body.textContent.includes('正文历史暂不可用') && document.querySelectorAll('.snapshot-version').length===0",
  );
  passed.push('撤权失败提示与清空旧版本');
  await writeFile(
    join(output, 'result.json'),
    JSON.stringify(
      { mode: 'OFFLINE_COMPONENT_BROWSER', passed, realVendorAcceptance: false },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: passed.length, realVendorAcceptance: false, output }));
} finally {
  socket?.close();
  if (browser) {
    browser.kill();
    await new Promise((r) => setTimeout(r, 1000));
  }
  await server?.close();
  if (temp.startsWith(join(tmpdir(), 'doccrm-browser-offline-')))
    await rm(temp, { recursive: true, force: true }).catch(() => undefined);
}
