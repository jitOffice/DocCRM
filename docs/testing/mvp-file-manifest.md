# MVP 阶段文件清单

日期：2026-11-13。相对仓库根目录 D:\AICRM；基于当前 Git 工作区生成，未创建提交。真实 .env 与 pnpm-lock.yaml 未修改。

## 修改的已跟踪文件

- `.env.example`
- `README.md`
- `apps/api/src/app.module.ts`
- `apps/api/src/app.setup.ts`
- `apps/api/src/database/data-source.ts`
- `apps/api/src/database/database.module.ts`
- `apps/api/src/rbac/admin-users.service.ts`
- `apps/api/src/rbac/data-scope.service.ts`
- `apps/api/src/rbac/departments.service.ts`
- `apps/api/src/rbac/roles.service.ts`
- `apps/api/test/test-app.ts`
- `apps/web/src/assets/styles/global.css`
- `apps/web/src/assets/styles/tokens.css`
- `apps/web/src/layouts/AppLayout.vue`
- `apps/web/src/main.ts`
- `apps/web/src/router/routes.ts`
- `apps/web/src/views/LoginView.vue`
- `apps/web/src/views/WorkspaceView.vue`
- `apps/web/vite.config.ts`
- `docs/api/api-contract.md`
- `docs/api/openapi.json`
- `docs/decisions/README.md`
- `package.json`
- `packages/shared/src/index.ts`
- `scripts/infra-up.ps1`
- `scripts/verify-migrations.ps1`

## 新增文件

- `apps/api/src/config/jitword.config.ts`
- `apps/api/src/crm/crm.controller.ts`
- `apps/api/src/crm/crm.dto.ts`
- `apps/api/src/crm/crm.module.ts`
- `apps/api/src/crm/crm.service.ts`
- `apps/api/src/crm/entities/activity.entity.ts`
- `apps/api/src/crm/entities/contact.entity.ts`
- `apps/api/src/crm/entities/customer.entity.ts`
- `apps/api/src/crm/entities/index.ts`
- `apps/api/src/crm/entities/lead.entity.ts`
- `apps/api/src/crm/entities/opportunity.entity.ts`
- `apps/api/src/crm/entities/owned.entity.ts`
- `apps/api/src/crm/entities/task.entity.ts`
- `apps/api/src/database/migrations/1794550000000-M1CrmCore.ts`
- `apps/api/src/database/migrations/1794556000000-M1FinanceCore.ts`
- `apps/api/src/database/migrations/1794558000000-M1Notifications.ts`
- `apps/api/src/database/seeds/seed-crm.ts`
- `apps/api/src/database/seeds/seed-demo.ts`
- `apps/api/src/database/seeds/seed-finance.ts`
- `apps/api/src/database/utc-timestamps.subscriber.ts`
- `apps/api/src/database/verify-migrations.ts`
- `apps/api/src/finance/decimal.spec.ts`
- `apps/api/src/finance/decimal.ts`
- `apps/api/src/finance/entities/contract.entity.ts`
- `apps/api/src/finance/entities/contract_revision.entity.ts`
- `apps/api/src/finance/entities/index.ts`
- `apps/api/src/finance/entities/payment_plan.entity.ts`
- `apps/api/src/finance/entities/payment_receipt.entity.ts`
- `apps/api/src/finance/entities/quote.entity.ts`
- `apps/api/src/finance/entities/quote_revision.entity.ts`
- `apps/api/src/finance/finance.controller.ts`
- `apps/api/src/finance/finance.dto.ts`
- `apps/api/src/finance/finance.module.ts`
- `apps/api/src/finance/finance.service.ts`
- `apps/api/src/jitword/jitword.client.spec.ts`
- `apps/api/src/jitword/jitword.client.ts`
- `apps/api/src/jitword/jitword.module.ts`
- `apps/api/src/notifications/notification.entity.ts`
- `apps/api/src/notifications/notifications.controller.ts`
- `apps/api/src/notifications/notifications.module.ts`
- `apps/api/src/notifications/notifications.service.ts`
- `apps/api/src/notifications/writer.ts`
- `apps/api/test/crm.e2e-spec.ts`
- `apps/api/test/finance.e2e-spec.ts`
- `apps/api/test/notifications.e2e-spec.ts`
- `apps/web/src/__tests__/money.spec.ts`
- `apps/web/src/assets/styles/crm.css`
- `apps/web/src/components/crm/ActivityFeed.vue`
- `apps/web/src/components/crm/AppHeader.vue`
- `apps/web/src/components/crm/AppSidebar.vue`
- `apps/web/src/components/crm/BusinessShareDialog.vue`
- `apps/web/src/components/crm/ConfirmDialog.vue`
- `apps/web/src/components/crm/DataTable.vue`
- `apps/web/src/components/crm/DetailDrawer.vue`
- `apps/web/src/components/crm/EmptyState.vue`
- `apps/web/src/components/crm/ErrorState.vue`
- `apps/web/src/components/crm/FilterBar.vue`
- `apps/web/src/components/crm/FormDialog.vue`
- `apps/web/src/components/crm/LeadSourceSummary.vue`
- `apps/web/src/components/crm/LoadingState.vue`
- `apps/web/src/components/crm/NotificationBell.vue`
- `apps/web/src/components/crm/OpportunityBoard.vue`
- `apps/web/src/components/crm/PageToolbar.vue`
- `apps/web/src/components/crm/PermissionButton.vue`
- `apps/web/src/components/crm/SearchInput.vue`
- `apps/web/src/components/crm/StatCard.vue`
- `apps/web/src/components/crm/StatusTag.vue`
- `apps/web/src/components/crm/Timeline.vue`
- `apps/web/src/components/crm/UserAvatar.vue`
- `apps/web/src/services/crm.ts`
- `apps/web/src/services/finance.ts`
- `apps/web/src/utils/money.ts`
- `apps/web/src/views/crm/BusinessView.vue`
- `apps/web/src/views/crm/fields.ts`
- `apps/web/src/views/finance/FinanceView.vue`
- `docs/decisions/ADR-0011-crm-core.md`
- `docs/decisions/ADR-0012-financial-permissions-and-ledger.md`
- `docs/decisions/ADR-0013-private-notifications.md`
- `docs/jitword-integration-status.md`
- `docs/m1-b-crm-mvp.md`
- `docs/m1-c-finance.md`
- `docs/m1-d-notifications.md`
- `docs/m1-e-sales-views.md`
- `docs/testing/mvp-delivery-report.md`
- `docs/testing/mvp-file-manifest.md`
- `docs/testing/mvp-verification.json`
- `packages/shared/src/crm.ts`
- `packages/shared/src/finance.ts`
- `scripts/browser-finance.mjs`
- `scripts/browser-notifications.mjs`
- `scripts/browser-sales-views.mjs`
- `scripts/browser-smoke.mjs`
- `scripts/jitword-preflight.mjs`

## 新增 Migration

- 1794550000000-M1CrmCore.ts：核心六类 CRM 业务。
- 1794556000000-M1FinanceCore.ts：报价、合同、不可变内容版本、付款计划与回款。
- 1794558000000-M1Notifications.ts：本人站内通知与去重、已读、时间索引。

先前 M0/M1-A Migration 保留。开发库未回退，未清除业务数据或容器卷。代码未提交、推送或覆盖原始资料。
