<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { formatCurrency } from '@/utils/money';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  RefreshIcon,
  AddIcon,
  ArrowRightIcon,
  UsergroupIcon,
  SearchIcon,
  ChartLineIcon,
  CheckCircleIcon,
} from 'tdesign-icons-vue-next';
import { CRM_LABELS, OPPORTUNITY_STAGES, type CrmDashboard } from '@doccrm/shared';
import { useAuthStore } from '@/stores/auth';
import { crmApi } from '@/services/crm';
import BusinessDashboardPanel from '@/components/crm/BusinessDashboardPanel.vue';
import WorkspaceAnalyticsPanel from '@/components/crm/WorkspaceAnalyticsPanel.vue';
import WorkspaceContextPanel from '@/components/crm/WorkspaceContextPanel.vue';
import StatCard from '@/components/crm/StatCard.vue';
import StatusTag from '@/components/crm/StatusTag.vue';
import ActivityFeed from '@/components/crm/ActivityFeed.vue';
import EmptyState from '@/components/crm/EmptyState.vue';
import ErrorState from '@/components/crm/ErrorState.vue';
const auth = useAuthStore(),
  router = useRouter(),
  data = ref<CrmDashboard | null>(null),
  busy = ref(false),
  error = ref(''),
  perspective = ref<'SELF' | 'TEAM' | 'ALL' | undefined>();
const isAdmin = computed(
  () =>
    auth.roles.some((role) => role.code === 'SYS_ADMIN') && auth.hasPermission('bi:overview:read'),
);
const canViewTeam = computed(() =>
  auth.dataScopes.some((s) => ['TEAM', 'DEPARTMENT', 'ALL'].includes(s.scopeType)),
);
const money = (v?: string) => formatCurrency(v, 'CNY');
const funnel = computed(() =>
  OPPORTUNITY_STAGES.filter((s) => !['LOST', 'WON'].includes(s)).map((stage) => ({
    ...(data.value?.funnel.find((s) => s.stage === stage) || { count: 0, amount: '0.00' }),
    stage,
  })),
);
const maxFunnel = computed(() => Math.max(1, ...funnel.value.map((s) => s.count)));
const has = (r: string) => !data.value?.unavailable.includes(r);
async function load() {
  busy.value = true;
  error.value = '';
  try {
    data.value = await crmApi.dashboard(perspective.value);
    perspective.value = data.value.perspective;
  } catch (e) {
    error.value = toUserMessage(e, '工作台暂时无法加载');
  } finally {
    busy.value = false;
  }
}
onMounted(load);
</script>
<template>
  <div
    class="doccrm-page crm-workspace"
    :class="{ 'crm-workspace--initial-loading': busy && !data }"
  >
    <section class="workspace-welcome">
      <div class="crm-eyebrow">经营工作台 <span class="crm-live-dot" /> 实时业务概览</div>
      <AppPageHeader
        :title="(auth.user?.displayName || '你好') + '，工作顺利'"
        :description="isAdmin ? '全公司经营数据 · 业务只读' : '客户、机会与行动，在这里连接。'"
      >
        <template #actions
          ><t-radio-group v-model="perspective" variant="default-filled" @change="load"
            ><t-radio-button v-if="isAdmin" value="ALL">全公司</t-radio-button
            ><t-radio-button value="SELF">个人</t-radio-button
            ><t-radio-button v-if="canViewTeam" value="TEAM">团队</t-radio-button></t-radio-group
          ><t-button variant="outline" :loading="busy" @click="load"
            ><template #icon><RefreshIcon /></template>刷新</t-button
          ></template
        >
      </AppPageHeader>
    </section>
    <ErrorState v-if="error" :message="error" @retry="load" />
    <t-loading class="workspace-loading" :loading="busy" show-overlay>
      <template v-if="data">
        <div v-if="!isAdmin && data.unavailable.length === 6" class="crm-panel crm-access-note">
          <h3>开始配置业务权限</h3>
          <p>当前账号尚未获得 CRM 业务数据授权。请联系管理员检查角色权限和数据范围。</p>
          <t-button
            v-if="auth.hasPermission('system:role:read')"
            variant="outline"
            @click="router.push('/admin/roles')"
            >前往角色管理 <ArrowRightIcon
          /></t-button>
        </div>
        <div class="crm-kpi-grid">
          <StatCard
            label="客户资产"
            :icon="UsergroupIcon"
            tone="blue"
            :value="has('customer') ? data.customerCount : '—'"
            :caption="
              has('customer') ? '本月新增 ' + data.newCustomerCount + ' 位客户' : '尚未授权'
            "
          />
          <StatCard
            label="待跟进线索"
            :icon="SearchIcon"
            tone="cyan"
            :value="has('lead') ? data.followingLeadCount : '—'"
            :caption="has('lead') ? '累计 ' + data.leadCount + ' 条线索' : '尚未授权'"
          />
          <StatCard
            label="进行中商机金额"
            :icon="ChartLineIcon"
            tone="orange"
            :value="has('opportunity') ? money(data.openAmount) : '—'"
            :caption="
              has('opportunity')
                ? '共 ' + data.opportunityCount + ' 个商机 · 仅统计人民币商机'
                : '尚未授权'
            "
            accent
          />
          <StatCard
            label="已成交金额"
            :icon="CheckCircleIcon"
            tone="green"
            :value="has('opportunity') ? money(data.wonAmount) : '—'"
            :caption="
              has('opportunity')
                ? '已成交 ' + data.wonCount + ' 个商机 · 仅统计人民币商机'
                : '尚未授权'
            "
          />
        </div>
        <WorkspaceAnalyticsPanel :dashboard="data" />
        <div class="crm-workspace-grid">
          <section class="crm-panel">
            <div class="crm-section-head">
              <div>
                <h2>销售漏斗</h2>
                <p>聚焦每个阶段的业务推进</p>
              </div>
              <t-link
                v-if="auth.hasPermission('crm:opportunity:read')"
                @click="router.push('/crm/opportunities')"
                >查看商机 <ArrowRightIcon
              /></t-link>
            </div>
            <div v-if="has('opportunity')" class="crm-funnel">
              <div
                v-for="(item, i) in funnel"
                :key="item.stage"
                class="crm-funnel-row"
                :role="auth.hasPermission('crm:opportunity:read') ? 'button' : undefined"
                :tabindex="auth.hasPermission('crm:opportunity:read') ? 0 : undefined"
                :aria-label="CRM_LABELS[item.stage] + '，' + item.count + ' 个商机'"
                @click="
                  auth.hasPermission('crm:opportunity:read') &&
                  router.push({ path: '/crm/opportunities', query: { stage: item.stage } })
                "
                @keydown.enter="
                  auth.hasPermission('crm:opportunity:read') &&
                  router.push({ path: '/crm/opportunities', query: { stage: item.stage } })
                "
              >
                <div>
                  <i>{{ String(i + 1).padStart(2, '0') }}</i><strong>{{
                    CRM_LABELS[item.stage]
                  }}</strong>
                </div>
                <div class="crm-funnel-track">
                  <span :style="{ width: (item.count / maxFunnel) * 100 + '%' }" />
                </div>
                <b>{{ item.count }}</b><small>{{ money(item.amount) }}</small>
              </div>
            </div>
            <EmptyState v-else title="尚未获得商机数据授权" />
            <div class="crm-funnel-footer">
              <span>数据遵循当前账号授权范围</span
              ><strong>{{ has('opportunity') ? data.wonCount : 0 }} 个已成交</strong>
            </div>
          </section>
          <section class="crm-panel">
            <div class="crm-section-head">
              <div>
                <h2>
                  行动清单
                  <t-tag size="small" variant="light">{{ has('task') ? data.taskCount : 0 }}</t-tag>
                </h2>
                <p>
                  {{
                    has('task')
                      ? data.overdueTaskCount + ' 项任务已逾期，及时安排下一步'
                      : '尚未获得任务数据授权'
                  }}
                </p>
              </div>
              <t-button
                v-if="auth.hasPermission('crm:task:create')"
                shape="square"
                variant="outline"
                aria-label="管理任务"
                @click="router.push('/crm/tasks')"
                ><AddIcon
              /></t-button>
            </div>
            <div v-if="data.tasks.length" class="crm-task-list">
              <article v-for="task in data.tasks.slice(0, 4)" :key="task.id">
                <span class="crm-task-check" />
                <div>
                  <t-link @click="router.push('/crm/tasks')">{{ task.name }}</t-link><small>{{
                    task.dueAt ? new Date(task.dueAt).toLocaleString('zh-CN') : '未设置截止时间'
                  }}</small>
                </div>
                <StatusTag :status="task.priority" />
              </article>
            </div>
            <EmptyState
              v-else
              title="当前没有待办任务"
              description="保持清晰的行动节奏，让每个机会稳步向前。"
            />
          </section>
          <section class="crm-panel crm-activity-panel">
            <div class="crm-section-head">
              <div>
                <h2>近期业务跟进</h2>
                <p>让每一次沟通沉淀为团队资产</p>
              </div>
              <t-link
                v-if="auth.hasPermission('crm:activity:read')"
                @click="router.push('/crm/activities')"
                >全部跟进 <ArrowRightIcon
              /></t-link>
            </div>
            <ActivityFeed
              v-if="data.activities.length"
              :items="data.activities.slice(0, 4)"
            /><EmptyState
              v-else
              title="暂无跟进动态"
              description="记录电话、拜访和会议，持续完善客户上下文。"
            />
          </section>
          <WorkspaceContextPanel />
        </div>
        <details v-if="data.business" class="crm-business-overview" :open="isAdmin">
          <summary>完整经营分析 · 趋势、财务与部门业绩</summary>
          <BusinessDashboardPanel :dashboard="data" />
        </details>
        <p class="crm-data-time">
          数据更新时间 {{ new Date(data.generatedAt).toLocaleString('zh-CN') }} · 本月统计按
          Asia/Shanghai 月初计算
        </p>
      </template>
    </t-loading>
  </div>
</template>

<style scoped>
/*
 * 首次加载时，数据插槽为空，TDesign Loading 包裹层原本没有内容高度，
 * 导致遮罩只按很小的区域定位。让加载容器占满欢迎横幅下方的可用视口空间，
 * 遮罩即可在主内容区内真正垂直居中。
 */
.crm-workspace--initial-loading {
  display: flex;
  flex-direction: column;
  min-height: calc(100dvh - var(--doccrm-header-height) - 48px);
}
.crm-workspace--initial-loading :deep(.workspace-loading) {
  display: block;
  flex: 1 1 auto;
  min-height: 320px;
}
@media (max-width: 900px) {
  .crm-workspace--initial-loading {
    min-height: calc(100dvh - var(--doccrm-header-height) - 32px);
  }
}
.workspace-welcome {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  padding: 26px 28px;
  margin-bottom: var(--crm-section-gap);
  border: 1px solid #dce9fc;
  border-radius: var(--crm-radius);
  background: linear-gradient(112deg, #eaf3ff, #f5faff 68%, #e7f3ff);
  box-shadow: var(--crm-shadow);
}
.workspace-welcome::after {
  content: '';
  position: absolute;
  z-index: -1;
  pointer-events: none;
  width: 260px;
  height: 260px;
  right: 11%;
  top: -145px;
  border: 1px solid rgb(23 105 224 / 9%);
  border-radius: 50%;
  box-shadow:
    0 0 0 30px rgb(23 105 224 / 2.5%),
    0 0 0 60px rgb(23 105 224 / 2%);
}
.workspace-welcome :deep(.page-header) {
  margin-bottom: 0;
}
.workspace-welcome :deep(.page-header__breadcrumb) {
  display: none;
}
.workspace-welcome :deep(.page-header__title) {
  font-size: clamp(22px, 2vw, 28px);
}
.workspace-welcome .crm-eyebrow {
  color: var(--td-brand-color);
}
.workspace-welcome :deep(.page-header__actions) {
  flex-shrink: 1;
}
@media (max-width: 1100px) {
  .workspace-welcome :deep(.page-header) {
    flex-wrap: wrap;
  }
}
@media (max-width: 600px) {
  .workspace-welcome {
    padding: 22px 18px;
  }
  .workspace-welcome :deep(.page-header__actions) {
    gap: 12px;
  }
}
</style>
