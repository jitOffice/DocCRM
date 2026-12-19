# DocCRM 本轮新增与修改清单

日期：2026-11-15。main，HEAD d9edf9ff833bf733adb9a41530c5c7bfa353cdd5。工作区未暂存，未 commit/push。

修改文件：
18
；新增文件：
21
。

## 修改文件

- .env.example
- .gitignore
- apps/api/package.json
- apps/api/src/database/data-source.ts
- apps/api/src/database/verify-migrations.ts
- apps/api/src/documents/documents.module.ts
- apps/api/test/setup-env.ts
- apps/api/test/test-app.ts
- apps/web/src/**tests**/documents.spec.ts
- apps/web/src/components/crm/DocumentBindingsPanel.vue
- apps/web/src/layouts/AppLayout.vue
- apps/web/src/router/routes.ts
- docs/api/api-contract.md
- docs/api/openapi.json
- docs/architecture/system-architecture.md
- docs/database/database-and-migrations.md
- package.json
- pnpm-lock.yaml

## 新增文件

- apps/api/src/database/migrations/1794563000000-M3LocalDocuments.ts
- apps/api/src/documents/document-parser.spec.ts
- apps/api/src/documents/document-parser.ts
- apps/api/src/documents/local-document.dto.ts
- apps/api/src/documents/local-document.entity.ts
- apps/api/src/documents/local-documents.controller.ts
- apps/api/src/documents/local-documents.processor.ts
- apps/api/src/documents/local-documents.service.ts
- apps/api/test/local-documents-browser.ts
- apps/api/test/local-documents.e2e-spec.ts
- apps/web/src/**tests**/local-documents.spec.ts
- apps/web/src/components/crm/LocalDocumentsPanel.vue
- apps/web/src/services/local-documents.ts
- apps/web/src/views/documents/DocumentLibraryView.vue
- docs/decisions/ADR-0014-local-document-index.md
- docs/roadmap/development-progress.md
- docs/roadmap/m3-document-index-delivery-report.md
- docs/roadmap/m3-file-manifest.md
- docs/roadmap/remaining-development-plan.md
- docs/testing/m3-local-documents-manual-check.md
- scripts/browser-documents.mjs
