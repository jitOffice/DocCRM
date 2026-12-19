# ADR-0007：TDesign Vue Next 前端基线

- 状态：Accepted
- 日期：2026-11-13

## 背景

基线要求全站统一 TDesign Vue Next，禁止混用 Ant Design、Element Plus 等组件库；PC 优先，1440px 设计基准，兼容 1280px，并为移动端预留布局。

## 决策

- Vue 3.5.45 + TypeScript + Vite 5.4.21。
- 全量引入 `tdesign-vue-next` 与图标包，统一注册；不引入第二套 UI 库。
- 设计令牌覆盖 TDesign CSS 变量（品牌蓝 `#0052CC`、AI 橙 `#FF9500`、语义色、字体、间距）。
- 基础布局使用 `t-layout`/`t-layout-sider`/`t-layout-header`/`t-layout-content`，窄屏折叠侧边栏。
- 登录页、工作台、404 页面均使用 TDesign 组件；登录页调用真实后端。
- 不使用浏览器原生控件替代已有 TDesign 组件。
- 全局注册 `AppPageHeader`、`AppStatusTag`、`AppErrorBoundary`。

## 后果

- UI 一致性高，后续业务页面直接复用组件与令牌。
- 全量引入使首包较大（Vite 构建出现 >500 kB 警告）；后续可在不改变 UI 库的前提下引入按需加载优化。
- 移动端适配只预留布局，不在 M0 实现。

## 备选方案

- Element Plus/Ant Design：明确禁止。
- 自研组件库：不符合基线。
