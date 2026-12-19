import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const resolveModule = createRequire(import.meta.url).resolve;
const browserLib = await import(
  pathToFileURL(resolveModule(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright')).href
);
const { chromium } = browserLib.default || browserLib;
const dotenvLib = await import(
  pathToFileURL(resolveModule('dotenv', { paths: [path.join(repo, 'apps/api')] })).href
);
const dotenv = dotenvLib.default || dotenvLib;
const env = dotenv.parse(
  fs.readFileSync(process.env.DOCCRM_BROWSER_ENV_FILE || path.join(repo, '.env')),
);
const base = process.env.UI_BASE || 'http://127.0.0.1:5173';
const output = process.env.DOCCRM_BROWSER_OUTPUT || path.join(repo, 'test-results/ui');
fs.mkdirSync(output, { recursive: true });
const widths = [1920, 1440, 1366, 1280, 1024, 768, 390];
const routes = [
  '/workspace',
  '/documents',
  '/crm/customers',
  '/crm/contacts',
  '/crm/leads',
  '/crm/opportunities',
  '/crm/activities',
  '/crm/tasks',
  '/finance/quotes',
  '/finance/contracts',
  '/finance/payments',
  '/approvals/inbox',
  '/approvals/initiated',
  '/approvals/processed',
  '/approvals/templates',
  '/customer-success',
  '/service/tickets',
  '/delivery',
  '/crm/lifecycle',
  '/graph',
  '/ai',
  '/settings/ai',
  '/intelligence',
  '/business-overview',
  '/admin/users',
  '/admin/departments',
  '/admin/roles',
  '/admin/audit-logs',
  '/admin/graph',
  '/admin/ai-providers',
];
const results = [],
  errors = [];
let browser, page;
(async () => {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    timezoneId: 'Asia/Shanghai',
  });
  page.on('pageerror', (e) => errors.push({ route: page.url(), message: e.message }));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push({ route: page.url(), message: m.text().slice(0, 300) });
  });
  await page.goto(base + '/login');
  await page
    .getByPlaceholder('请输入邮箱', { exact: true })
    .fill(process.env.UI_EMAIL || env.SEED_ADMIN_EMAIL);
  await page
    .getByPlaceholder('请输入密码', { exact: true })
    .fill(process.env.UI_PASSWORD || env.SEED_ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL('**/workspace');
  errors.length = 0;
  for (const route of process.env.UI_BUSINESS
    ? [
        '/approvals/inbox',
        '/approvals/initiated',
        '/approvals/processed',
        '/customer-success',
        '/ai',
        '/settings/ai',
        '/intelligence',
        '/crm/lifecycle',
      ]
    : routes) {
    await page.goto(base + route, { waitUntil: 'networkidle' });
    if (new URL(page.url()).pathname !== route) {
      results.push({ route, status: 'REDIRECT', actual: new URL(page.url()).pathname });
      process.exitCode = 1;
      continue;
    }
    for (const width of widths) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForTimeout(120);
      const layout = await page.evaluate(() => {
        const content = document.querySelector('.app-content');
        const page = document.querySelector('.doccrm-page,.personal-ai-page');
        const overflow = [...document.querySelectorAll('.app-content *')]
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return (
              r.width > 0 &&
              r.right > innerWidth + 2 &&
              !e.closest(
                '.t-table__content,.crm-table-wrap,.table-scroll,.t-tabs__nav-scroll,.t-tabs__nav-container,.t-range-input__inner,.t-date-range-picker',
              )
            );
          })
          .slice(0, 6)
          .map((e) => ({
            tag: e.tagName,
            cls: e.className,
            right: Math.round(e.getBoundingClientRect().right),
          }));
        return {
          width: innerWidth,
          documentWidth: document.documentElement.scrollWidth,
          contentWidth: content?.clientWidth,
          scrollWidth: content?.scrollWidth,
          title: document.querySelector('h1')?.textContent?.trim(),
          overflow,
          brand: getComputedStyle(document.documentElement)
            .getPropertyValue('--td-brand-color')
            .trim(),
          pageWidth: page?.getBoundingClientRect().width,
        };
      });
      const status =
        layout.documentWidth <= width + 1 && layout.scrollWidth <= layout.contentWidth + 1
          ? 'PASS'
          : 'OVERFLOW';
      results.push({ route, width, status, ...layout });
      if (
        [1440, 390].includes(width) &&
        [
          '/workspace',
          '/documents',
          '/crm/customers',
          '/finance/contracts',
          '/approvals/inbox',
          '/ai',
          '/settings/ai',
          '/graph',
          '/admin/users',
        ].includes(route)
      )
        await page.screenshot({
          path: path.join(output, route.replaceAll('/', '_') + '-' + width + '.png'),
        });
    }
    console.log(
      'CHECK ' +
        route +
        ' ' +
        results
          .filter((r) => r.route === route && r.status !== 'PASS')
          .map((r) => r.width + ':' + r.status)
          .join(' '),
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '/workspace', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '展开导航', exact: true }).click();
  await page.locator('.app-mobile-nav .app-sider').waitFor({ state: 'visible' });
  await page.locator('.app-mobile-nav .t-menu__item').filter({ hasText: '文档资料库' }).click();
  await page.waitForURL('**/documents');
  await page.locator('.app-mobile-nav .app-sider').waitFor({ state: 'hidden' });
  results.push({ route: 'mobile-navigation', status: 'PASS' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(base + '/workspace', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '收起导航', exact: true }).click();
  assert(await page.locator('.app-sider--collapsed').count());
  results.push({ route: 'desktop-collapse', status: 'PASS' });
})()
  .catch((e) => {
    console.error(e.name + ': ' + e.message.slice(0, 350));
    results.push({ status: 'ERROR', error: e.message });
    process.exitCode = 1;
  })
  .finally(async () => {
    fs.writeFileSync(
      path.join(output, 'results.json'),
      JSON.stringify({ results, errors }, null, 2),
    );
    if (results.some((r) => r.status !== 'PASS') || errors.length) process.exitCode = 1;
    console.log(
      'Summary ' +
        JSON.stringify({
          checks: results.length,
          failed: results.filter((r) => r.status !== 'PASS').length,
          errors: errors.length,
        }),
    );
    await browser?.close();
  });
