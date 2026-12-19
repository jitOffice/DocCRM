<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { FileWordIcon, RobotIcon } from 'tdesign-icons-vue-next';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { documentBindingsApi, type JitwordStatus } from '@/services/documents';
import { localDocumentsApi, type LocalDocument } from '@/services/local-documents';
import EmptyState from './EmptyState.vue';
const auth = useAuthStore(),
  router = useRouter();
const documents = ref<LocalDocument[]>([]),
  status = ref<JitwordStatus | null>(null),
  busy = ref(false),
  error = ref('');
async function load() {
  busy.value = true;
  error.value = '';
  const results = await Promise.allSettled([
    localDocumentsApi.list({ page: 1, pageSize: 4 }),
    documentBindingsApi.status(),
  ]);
  if (results[0].status === 'fulfilled') documents.value = results[0].value.items;
  else error.value = '近期文档暂时无法读取，请稍后重试。';
  status.value = results[1].status === 'fulfilled' ? results[1].value : null;
  busy.value = false;
}
onMounted(load);
</script>
<template>
  <section class="crm-panel workspace-context">
    <div class="crm-section-head">
      <div>
        <h2>文档与 AI 洞察</h2>
        <p>从业务资料出发，核对证据与下一步行动</p>
      </div>
      <t-link @click="router.push('/documents')">文档资料库</t-link>
    </div>
    <t-loading :loading="busy" show-overlay>
      <div class="workspace-context__body">
        <t-alert v-if="error" theme="warning" :message="error"
          ><template #operation><t-link @click="load">重试</t-link></template></t-alert
        >
        <template v-else
          ><article v-for="doc in documents" :key="doc.id">
            <FileWordIcon class="workspace-context__file" aria-hidden="true" />
            <t-link @click="router.push({ path: '/documents', query: { recordId: doc.id } })">{{
              doc.name
            }}</t-link><small
              >版本 {{ doc.version }} ·
              {{
                doc.status === 'READY' ? '可查阅' : doc.status === 'FAILED' ? '处理失败' : '处理中'
              }}
              · {{ new Date(doc.createdAt).toLocaleDateString('zh-CN') }}</small
            >
          </article>
          <EmptyState
            v-if="!busy && !documents.length"
            title="暂无近期文档"
            description="在业务详情中关联协同文档或上传资料。"
        /></template>
        <div class="workspace-context__insight">
          <div class="workspace-context__ai-heading">
            <RobotIcon aria-hidden="true" /><strong>AI 证据分析</strong>
          </div>
          <p class="workspace-context__note">
            {{
              status
                ? status.ticketIssuanceEnabled
                  ? '协同编辑已配置，实际连接和保存状态请在编辑器中查看。'
                  : '协同编辑暂不可用，请联系管理员完成文档服务配置。'
                : '暂未取得协同文档服务状态。'
            }}
          </p>
          <t-space break-line
            ><t-button
              v-if="auth.hasPermission('ai:workspace:use')"
              variant="outline"
              class="doccrm-ai-color"
              @click="router.push('/ai')"
              >AI 证据分析</t-button
            ><t-button
              v-if="auth.hasPermission('ai:workspace:use')"
              variant="text"
              @click="router.push('/intelligence')"
              >业务智能</t-button
            ><t-button
              v-if="auth.hasPermission('graph:read')"
              variant="text"
              @click="router.push('/graph')"
              >查看关系图谱</t-button
            ></t-space
          >
        </div>
      </div>
    </t-loading>
  </section>
</template>
<style scoped>
.workspace-context__body {
  padding: 4px var(--crm-card-padding) var(--crm-card-padding);
}
.workspace-context article {
  display: grid;
  gap: 6px;
  padding: 12px 0;
  border-bottom: 1px solid var(--td-border-level-1-color);
  overflow-wrap: anywhere;
}
.workspace-context small,
.workspace-context__note {
  color: var(--td-text-color-secondary);
  font-size: var(--crm-font-caption);
  line-height: 1.8;
}

.workspace-context article {
  position: relative;
  padding-left: 46px;
  min-height: 68px;
}
.workspace-context__file {
  position: absolute;
  top: 15px;
  left: 0;
  width: 34px;
  height: 38px;
  padding: 7px;
  background: var(--crm-brand-soft);
  color: var(--td-brand-color);
  border-radius: 8px;
}
.workspace-context__insight {
  background: var(--crm-ai-soft);
  border: 1px solid #ffe8c9;
  border-radius: 12px;
  padding: 16px;
  margin-top: 16px;
}
.workspace-context__ai-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.workspace-context__ai-heading .t-icon {
  color: #cf7900;
  font-size: 20px;
}
.workspace-context__note {
  margin: 8px 0 12px;
}
</style>
