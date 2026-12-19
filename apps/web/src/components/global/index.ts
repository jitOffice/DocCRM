import type { App } from 'vue';
import AppErrorBoundary from './AppErrorBoundary.vue';
import AppPageHeader from './AppPageHeader.vue';
import AppStatusTag from './AppStatusTag.vue';

export function registerGlobalComponents(app: App): void {
  app.component('AppErrorBoundary', AppErrorBoundary);
  app.component('AppPageHeader', AppPageHeader);
  app.component('AppStatusTag', AppStatusTag);
}
