import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const resolveModule = createRequire(import.meta.url).resolve;
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(scriptDir, '..');

function resolvePlaywright() {
  if (process.env.PLAYWRIGHT_MODULE_PATH) {
    return resolveModule(process.env.PLAYWRIGHT_MODULE_PATH);
  }
  try {
    return resolveModule('playwright');
  } catch {
    const npxRoot = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
    if (fs.existsSync(npxRoot)) {
      for (const entry of fs.readdirSync(npxRoot)) {
        const candidate = path.join(npxRoot, entry, 'node_modules', 'playwright');
        if (fs.existsSync(path.join(candidate, 'package.json'))) {
          return resolveModule(candidate);
        }
      }
    }
    throw new Error(
      'Playwright is not installed. Set PLAYWRIGHT_MODULE_PATH to an existing playwright module.',
    );
  }
}

const importedBrowser = await import(pathToFileURL(resolvePlaywright()).href);
const { chromium } = importedBrowser.default || importedBrowser;
const dotenv = (
  await import(
    pathToFileURL(resolveModule('dotenv', { paths: [path.join(repo, 'apps/api')] })).href
  )
).default;
const env = dotenv.parse(fs.readFileSync(path.join(repo, '.env')));
const output =
  process.env.DOCCRM_BROWSER_OUTPUT || path.join(repo, 'docs/testing/browser-artifacts/navigation');
fs.mkdirSync(output, { recursive: true });
const base = 'http://127.0.0.1:5173';
const apiBase = 'http://127.0.0.1:3000/api/v1';
const passed = [];

const pass = (name) => {
  passed.push(name);
  console.log('PASS ' + name);
};

// Original menu permission rules. The regrouping must not change the visible set for a role.
const OLD_ITEMS = [
  ['/documents', '文档资料库', 'crm:customer:read'],
  ['/crm/customers', '客户管理', 'crm:customer:read'],
  ['/crm/contacts', '联系人', 'crm:contact:read'],
  ['/crm/leads', '线索管理', 'crm:lead:read'],
  ['/crm/opportunities', '商机管理', 'crm:opportunity:read'],
  ['/crm/activities', '跟进记录', 'crm:activity:read'],
  ['/crm/tasks', '任务管理', 'crm:task:read'],
  ['/finance/quotes', '报价管理', 'crm:quote:read'],
  ['/finance/contracts', '合同管理', 'crm:contract:read'],
  ['/finance/payments', '回款管理', 'crm:payment:read'],
  ['/business-overview', '统一经营看板', 'bi:overview:read'],
  ['/customer-success', '客户成功与续约', 'ops:success:read'],
  ['/service/tickets', '服务工单', 'ops:ticket:read'],
  ['/delivery', '交付项目', 'ops:delivery:read'],
  ['/crm/lifecycle', '公海与去重', ['crm:customer:pool:read', 'crm:lead:pool:read']],
  ['/intelligence', '业务智能', 'ai:workspace:use'],
  ['/graph', '业务关系图谱', 'graph:read'],
  ['/ai', 'AI 工作台', 'ai:workspace:use'],
  ['/approvals/inbox', '我的待审批', 'approval:inbox:read'],
  ['/approvals/initiated', '我发起的', 'approval:initiated:read'],
  ['/approvals/processed', '我已处理的', 'approval:processed:read'],
  ['/admin/graph', '图谱同步', 'graph:manage'],
  ['/admin/ai-providers', '模型服务商', 'ai:provider:read'],
  ['/approvals/templates', '审批模板', 'approval:template:read'],
  ['/admin/users', '用户管理', 'system:user:read'],
  ['/admin/departments', '团队管理', 'system:department:read'],
  ['/admin/roles', '角色管理', 'system:role:read'],
  ['/admin/audit-logs', '操作审计', 'system:audit:read'],
].map(([pathValue, label, permission]) => ({ path: pathValue, label, permission }));

const NEW_GROUPS = [
  {
    label: '客户经营',
    items: [
      ['线索管理', '/crm/leads', 'crm:lead:read'],
      ['公海与去重', '/crm/lifecycle', ['crm:customer:pool:read', 'crm:lead:pool:read']],
      ['客户管理', '/crm/customers', 'crm:customer:read'],
      ['联系人', '/crm/contacts', 'crm:contact:read'],
      ['跟进记录', '/crm/activities', 'crm:activity:read'],
      ['商机管理', '/crm/opportunities', 'crm:opportunity:read'],
      ['任务管理', '/crm/tasks', 'crm:task:read'],
    ],
  },
  {
    label: '合同与回款',
    items: [
      ['报价管理', '/finance/quotes', 'crm:quote:read'],
      ['合同管理', '/finance/contracts', 'crm:contract:read'],
      ['我的待审批', '/approvals/inbox', 'approval:inbox:read'],
      ['我发起的', '/approvals/initiated', 'approval:initiated:read'],
      ['我已处理的', '/approvals/processed', 'approval:processed:read'],
      ['回款管理', '/finance/payments', 'crm:payment:read'],
    ],
  },
  {
    label: '文档与智能',
    items: [
      ['文档资料库', '/documents', 'crm:customer:read'],
      ['AI 工作台', '/ai', 'ai:workspace:use'],
      ['业务智能', '/intelligence', 'ai:workspace:use'],
      ['业务关系图谱', '/graph', 'graph:read'],
    ],
  },
  {
    label: '经营分析',
    items: [['统一经营看板', '/business-overview', 'bi:overview:read']],
  },
  {
    label: '客户运营',
    items: [
      ['客户成功与续约', '/customer-success', 'ops:success:read'],
      ['服务工单', '/service/tickets', 'ops:ticket:read'],
      ['交付项目', '/delivery', 'ops:delivery:read'],
    ],
  },
  {
    label: '系统管理',
    items: [
      ['团队管理', '/admin/departments', 'system:department:read'],
      ['用户管理', '/admin/users', 'system:user:read'],
      ['角色管理', '/admin/roles', 'system:role:read'],
      ['审批模板', '/approvals/templates', 'approval:template:read'],
      ['模型服务商', '/admin/ai-providers', 'ai:provider:read'],
      ['图谱同步', '/admin/graph', 'graph:manage'],
      ['操作审计', '/admin/audit-logs', 'system:audit:read'],
    ],
  },
].map((group) => ({
  label: group.label,
  items: group.items.map(([label, pathValue, permission]) => ({
    label,
    path: pathValue,
    permission,
  })),
}));

function hasAccess(item, permissions, isAdmin) {
  if (isAdmin) return true;
  if (Array.isArray(item.permission)) {
    return item.permission.some((code) => permissions.has(code));
  }
  return item.permission ? permissions.has(item.permission) : true;
}

function expectedMenu(profile) {
  const permissions = new Set(profile.permissions ?? []);
  const isAdmin = (profile.roles ?? []).some((role) => role.code === 'SYS_ADMIN');
  const groups = NEW_GROUPS.map((group) => ({
    label: group.label,
    items: group.items.filter((item) => hasAccess(item, permissions, isAdmin)),
  })).filter((group) => group.items.length > 0);
  const oldItems = OLD_ITEMS.filter((item) => hasAccess(item, permissions, isAdmin));
  return { groups, oldItems, isAdmin };
}

async function fetchProfile(email) {
  const login = await fetch(apiBase + '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: env.SEED_ADMIN_PASSWORD }),
  });
  const body = await login.json();
  assert.equal(body.code, 0, 'API login failed for ' + email + ': ' + body.message);
  const me = await fetch(apiBase + '/auth/me', {
    headers: { authorization: 'Bearer ' + body.data.accessToken },
  });
  const profile = await me.json();
  assert.equal(profile.code, 0, 'Profile request failed for ' + email);
  return profile.data;
}

async function login(page, email) {
  await page.goto(base + '/login', { waitUntil: 'networkidle' });
  await page.getByPlaceholder('请输入邮箱', { exact: true }).fill(email);
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(env.SEED_ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL('**/workspace', { timeout: 30000 });
  await page.locator('.app-sider').waitFor();
  await page.locator('#doccrm-primary-navigation').waitFor();
}

async function logout(page) {
  await page.locator('.app-user').click();
  await page.getByText('退出登录', { exact: true }).click();
  await page
    .locator('.t-dialog:visible')
    .getByRole('button', { name: '确认退出', exact: true })
    .click();
  await page.waitForURL('**/login', { timeout: 30000 });
}

async function readMenu(page, scope = '.app-sider') {
  return page.evaluate((scopeSelector) => {
    const root = document.querySelector(scopeSelector);
    const itemData = (element) => ({
      label: element.textContent.trim(),
      path: element.getAttribute('data-navigation-item') || '',
    });
    const top = [...root.querySelectorAll('.t-menu__item')]
      .filter((element) => !element.closest('.t-menu-group'))
      .map(itemData);
    const groups = [...root.querySelectorAll('.t-menu-group')].map((group) => ({
      label: group.querySelector('.t-menu-group__title')?.textContent.trim() ?? '',
      items: [...group.querySelectorAll('.t-menu__item')].map(itemData),
    }));
    return { top, groups };
  }, scope);
}

async function assertMenu(page, profile, roleName, scope = '.app-sider') {
  const expected = expectedMenu(profile);
  const actual = await readMenu(page, scope);

  assert.deepEqual(
    actual.top.map((item) => item.path),
    ['/workspace'],
    roleName + ' workspace top',
  );
  assert.equal(actual.top[0].label, '工作台', roleName + ' workspace label');
  assert.deepEqual(
    actual.groups.map((group) => group.label),
    expected.groups.map((group) => group.label),
    roleName + ' group order',
  );
  for (let index = 0; index < expected.groups.length; index += 1) {
    assert.deepEqual(
      actual.groups[index].items,
      expected.groups[index].items.map(({ label, path: pathValue }) => ({
        label,
        path: pathValue,
      })),
      roleName + ' item order in ' + expected.groups[index].label,
    );
  }

  const actualPaths = actual.groups.flatMap((group) => group.items.map((item) => item.path));
  const expectedPaths = expected.groups.flatMap((group) => group.items.map((item) => item.path));
  assert.deepEqual(actualPaths, expectedPaths, roleName + ' flattened order');
  assert.equal(new Set(actualPaths).size, actualPaths.length, roleName + ' no duplicate items');
  assert.deepEqual(
    actualPaths.slice().sort(),
    expected.oldItems.map((item) => item.path).sort(),
    roleName + ' visible menu set matches pre-change permission result',
  );

  if (!expected.isAdmin) {
    assert(
      !actual.groups.some((group) => group.label === '系统管理'),
      roleName + ' no system group',
    );
    assert(
      !actualPaths.some((pathValue) => pathValue.startsWith('/admin')),
      roleName + ' no admin items',
    );
    assert(
      !actualPaths.includes('/approvals/templates'),
      roleName + ' no approval template management item',
    );
  }

  pass(roleName + ' menu structure and visibility');
  return { actual, expected };
}

async function expectActivePath(page, pathValue) {
  await page
    .locator('.app-sider .t-menu__item[data-navigation-item="' + pathValue + '"].t-is-active')
    .waitFor({ state: 'visible', timeout: 30000 });
}

async function clickEveryItem(page, menu) {
  const paths = menu.groups.flatMap((group) => group.items.map((item) => item.path));
  for (const pathValue of paths) {
    const item = page.locator('.app-sider .t-menu__item[data-navigation-item="' + pathValue + '"]');
    await item.scrollIntoViewIfNeeded();
    await item.click();
    await page.waitForURL((url) => new URL(url).pathname === pathValue, { timeout: 30000 });
    await expectActivePath(page, pathValue);
    const title = await page.locator('.app-header__title').textContent();
    assert(title && title.trim().length > 0, 'page title after clicking ' + pathValue);
  }
  pass('every menu item navigates and highlights');
}

async function assertIndependentScroll(page) {
  await page.goto(base + '/workspace', { waitUntil: 'networkidle' });
  await page.locator('.app-sider').waitFor();
  const before = await page.evaluate(() => {
    const menu = document.querySelector('.app-menu .t-menu');
    const content = document.querySelector('.app-content');
    return {
      menuScrollTop: menu.scrollTop,
      menuScrollHeight: menu.scrollHeight,
      menuClientHeight: menu.clientHeight,
      menuScrollWidth: menu.scrollWidth,
      menuClientWidth: menu.clientWidth,
      windowScrollY: window.scrollY,
      contentScrollTop: content.scrollTop,
      documentWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });
  assert(before.menuScrollHeight > before.menuClientHeight, 'sidebar menu should scroll');
  assert(
    before.menuScrollWidth <= before.menuClientWidth + 1,
    'sidebar must not scroll horizontally',
  );
  assert(before.documentWidth <= before.innerWidth + 1, 'page must not overflow horizontally');

  await page.evaluate(() => {
    const menu = document.querySelector('.app-menu .t-menu');
    menu.scrollTop = 0;
  });
  await page.waitForTimeout(80);
  const after = await page.evaluate(() => {
    const menu = document.querySelector('.app-menu .t-menu');
    const content = document.querySelector('.app-content');
    menu.scrollTop = menu.scrollHeight;
    return {
      menuScrollTop: menu.scrollTop,
      windowScrollY: window.scrollY,
      contentScrollTop: content.scrollTop,
    };
  });
  await page.waitForTimeout(120);
  const settled = await page.evaluate(() => ({
    menuScrollTop: document.querySelector('.app-menu .t-menu').scrollTop,
    windowScrollY: window.scrollY,
    contentScrollTop: document.querySelector('.app-content').scrollTop,
  }));
  assert(settled.menuScrollTop > 0, 'sidebar menu scrolls internally');
  assert.equal(settled.windowScrollY, after.windowScrollY, 'window must not scroll with menu');
  assert.equal(
    settled.contentScrollTop,
    after.contentScrollTop,
    'content must not scroll with menu',
  );

  const lastItem = page.locator(
    '.app-sider .t-menu__item[data-navigation-item="/admin/audit-logs"]',
  );
  await lastItem.scrollIntoViewIfNeeded();
  const menuBox = await page.locator('.app-menu .t-menu').boundingBox();
  const itemBox = await lastItem.boundingBox();
  assert(menuBox && itemBox, 'last item and menu must have boxes');
  assert(itemBox.y >= menuBox.y - 1, 'last item starts inside menu viewport');
  assert(
    itemBox.y + itemBox.height <= menuBox.y + menuBox.height + 1,
    'last item is fully visible inside menu viewport',
  );
  await page.screenshot({ path: path.join(output, 'admin-sidebar-scrolled-bottom.png') });
  pass('sidebar scrolls independently and last item is fully visible');
}

async function assertCollapse(page) {
  await page.goto(base + '/workspace', { waitUntil: 'networkidle' });
  await page.locator('.app-sider').waitFor();
  const initialWidth = await page
    .locator('.app-sider')
    .evaluate((element) => element.getBoundingClientRect().width);
  assert(initialWidth > 200, 'expanded sidebar keeps original width');
  await page.locator('button[aria-label="收起导航"]').click();
  await page.waitForTimeout(350);
  const collapsedWidth = await page
    .locator('.app-sider')
    .evaluate((element) => element.getBoundingClientRect().width);
  assert.equal(Math.round(collapsedWidth), 64, 'collapsed sidebar keeps original width');
  const collapsedItems = await page.locator('.app-sider .t-menu__item').count();
  assert.equal(collapsedItems, 29, 'collapsed mode keeps every menu item');
  await page.screenshot({ path: path.join(output, 'admin-sidebar-collapsed.png') });
  await page.locator('button[aria-label="展开导航"]').click();
  await page.waitForTimeout(350);
  const expandedWidth = await page
    .locator('.app-sider')
    .evaluate((element) => element.getBoundingClientRect().width);
  assert.equal(Math.round(expandedWidth), 232, 'expanded sidebar restores original width');
  assert.equal(
    await page.locator('.app-sider .t-menu-group').count(),
    6,
    'groups return when expanded',
  );
  pass('sidebar collapse and expand');
}

async function assertRefreshAndDirectUrl(page) {
  await page.goto(base + '/crm/leads', { waitUntil: 'networkidle' });
  assert.equal(new URL(page.url()).pathname, '/crm/leads');
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.app-sider').waitFor();
  await expectActivePath(page, '/crm/leads');
  await page.goto(base + '/finance/contracts', { waitUntil: 'networkidle' });
  await page.locator('.app-sider').waitFor();
  await expectActivePath(page, '/finance/contracts');
  pass('refresh and direct URL keep active menu');
}

async function assertMobile(page, profile) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '/workspace', { waitUntil: 'networkidle' });
  await page.locator('.app-header').waitFor();
  await page.locator('button[aria-label="展开导航"]').click();
  const drawer = page.locator('.app-mobile-nav');
  await drawer.waitFor({ state: 'visible' });
  await page.waitForFunction(() => {
    const wrapper = document.querySelector('.app-mobile-nav .t-drawer__content-wrapper');
    if (!wrapper) return false;
    const style = getComputedStyle(wrapper);
    return style.visibility === 'visible' && wrapper.getBoundingClientRect().x >= -1;
  });
  const drawerWidth = await page
    .locator('.app-mobile-nav .t-drawer__content-wrapper')
    .evaluate((element) => element.getBoundingClientRect().width);
  assert(drawerWidth >= 279 && drawerWidth <= 281, 'mobile drawer keeps its original width');
  const expected = expectedMenu(profile);
  const actual = await readMenu(page, '.app-mobile-nav .app-sider');
  assert.deepEqual(
    actual.groups.map((group) => group.label),
    expected.groups.map((group) => group.label),
    'mobile group order',
  );
  assert.deepEqual(
    actual.top.map((item) => item.path),
    ['/workspace'],
    'mobile workspace top',
  );
  await page.screenshot({ path: path.join(output, 'mobile-navigation-drawer.png') });
  await page.locator('.app-mobile-nav [data-navigation-item="/crm/leads"]').click();
  await page.waitForURL('**/crm/leads', { timeout: 30000 });
  await page.locator('.app-header button[aria-label="展开导航"]').waitFor();
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('.app-mobile-nav')).pointerEvents === 'none',
  );
  pass('mobile navigation uses the same menu data');
  await page.setViewportSize({ width: 1440, height: 1000 });
}

async function assertDeniedRoute(page) {
  await page.goto(base + '/admin/users', { waitUntil: 'networkidle' });
  assert.equal(new URL(page.url()).pathname, '/workspace', 'sales cannot open admin URL');
  pass('unauthorized direct URL is still protected');
}

(async () => {
  let browser;
  let page;
  try {
    browser = await chromium.launch({
      channel: process.env.DOCCRM_BROWSER_CHANNEL || 'msedge',
      headless: true,
    });
    page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
      timezoneId: 'Asia/Shanghai',
    });
    page.setDefaultTimeout(30000);

    const adminProfile = await fetchProfile(env.SEED_ADMIN_EMAIL);
    const salesProfile = await fetchProfile('sales.demo@doccrm.local');

    await login(page, env.SEED_ADMIN_EMAIL);
    const adminMenu = await assertMenu(page, adminProfile, 'admin');
    await page.screenshot({ path: path.join(output, 'admin-navigation.png') });
    await clickEveryItem(page, adminMenu.actual);
    await assertRefreshAndDirectUrl(page);
    await assertIndependentScroll(page);
    await assertCollapse(page);
    await assertMobile(page, adminProfile);
    await logout(page);

    await login(page, 'sales.demo@doccrm.local');
    const salesMenu = await assertMenu(page, salesProfile, 'sales');
    await page.screenshot({ path: path.join(output, 'sales-navigation.png') });
    await assertDeniedRoute(page);

    fs.writeFileSync(
      path.join(output, 'navigation-summary.json'),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          passed,
          admin: {
            groups: adminMenu.actual.groups,
            top: adminMenu.actual.top,
          },
          sales: {
            groups: salesMenu.actual.groups,
            top: salesMenu.actual.top,
          },
        },
        null,
        2,
      ),
    );

    await browser.close();
    browser = undefined;
    console.log('BROWSER NAVIGATION ACCEPTANCE PASSED (' + passed.length + ' checks)');
  } catch (error) {
    if (page) {
      await page
        .screenshot({ path: path.join(output, 'failure.png'), fullPage: true })
        .catch(() => undefined);
    }
    console.error('BROWSER NAVIGATION ACCEPTANCE FAILED');
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser?.close();
  }
})();
