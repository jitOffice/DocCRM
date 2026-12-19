<script setup lang="ts">
import BusinessOverviewMasonry from '@/components/crm/BusinessOverviewMasonry.vue';
import { toUserMessage } from '@/utils/user-message';
import { onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  closeoutApi,
  businessLabels,
  businessLink,
  type Overview,
  type BusinessRow,
} from '@/services/closeout';
import { SUCCESS_LABELS } from '@/services/customer-success';
import { DELIVERY_LABELS } from '@/services/delivery';
import { CRM_LABELS } from '@doccrm/shared';
import { displayEnum } from '@/utils/display';
import { formatCurrency } from '@/utils/money';
const healthLabels: Record<string, string> = {
  HEALTHY: '健康',
  ATTENTION: '需关注',
  AT_RISK: '有风险',
  UNKNOWN: '待评估',
};
const router = useRouter(),
  data = ref<Overview | null>(null),
  busy = ref(false),
  error = ref('');
const filters = reactive({
  start: '',
  end: '',
  departmentId: '',
  ownerId: '',
  businessType: '',
});
const choices = ref<{
  owners: Array<{ label: string; value: string }>;
  departments: Array<{ label: string; value: string }>;
}>({ owners: [], departments: [] });
const params = () => Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
async function load() {
  busy.value = true;
  error.value = '';
  try {
    data.value = await closeoutApi.overview(params());
  } catch (e) {
    error.value = toUserMessage(e, '加载失败');
  } finally {
    busy.value = false;
  }
}
const detailKind = ref(''),
  records = ref<BusinessRow[]>([]),
  total = ref(0),
  page = ref(1),
  drawer = ref(false);
async function drill(kind = detailKind.value) {
  if (kind !== detailKind.value) page.value = 1;
  detailKind.value = kind;
  try {
    const result = await closeoutApi.records(kind, {
      ...params(),
      page: page.value,
      pageSize: 20,
    });
    records.value = result.items;
    total.value = result.total;
    drawer.value = true;
  } catch (e) {
    error.value = toUserMessage(e, '下钻失败');
  }
}
onMounted(async () => {
  await load();
  try {
    choices.value = await closeoutApi.choices();
  } catch {
    /* HTTP feedback */
  }
});
</script>
<template>
  <div class="doccrm-page">
    <AppPageHeader
      title="统一经营看板"
      description="当前授权范围的真实业务统计；周期按北京时间，金额按币种独立汇总。"
    /><t-alert v-if="error" theme="error" :message="error" /><t-card :bordered="false"
      ><div class="filters">
        <t-date-picker v-model="filters.start" placeholder="开始日期" /><t-date-picker
          v-model="filters.end"
          placeholder="结束日期"
        /><t-select
          v-model="filters.departmentId"
          :options="choices.departments"
          clearable
          placeholder="授权部门"
        /><t-select
          v-model="filters.ownerId"
          :options="choices.owners"
          clearable
          placeholder="授权负责人"
        /><t-select
          v-model="filters.businessType"
          :options="
            Object.entries(businessLabels)
              .filter(([k]) => !['contact', 'activity'].includes(k))
              .map(([value, label]) => ({ value, label }))
          "
          clearable
          placeholder="业务类型"
        /><t-button :loading="busy" @click="load">查询</t-button>
      </div>
      <p>
        默认本月至今；上一周期为等长的前一时段。合同按签署日、回款按实际到账时间、其他业务按创建日。状态、应收余额及
        SLA
        为查询时事实；同期对比属于两批记录的当前结果，不还原历史快照。客户健康为人工评估记录数，续约金额为计划值。
      </p></t-card
    >
    <t-loading :loading="busy" show-overlay style="width: 100%"
      ><BusinessOverviewMasonry v-if="data" :sections="data.sections">
        <template #default="{ kind, section }">
          <t-card :title="businessLabels[kind]" class="overview-card" :data-business-kind="kind"
            ><template #actions v-if="section.authorized">
              <t-button
                theme="primary"
                variant="base"
                size="small"
                class="overview-card__action"
                @click="drill(String(kind))"
              >
                查看业务明细
              </t-button>
            </template>
            <template v-if="section.authorized"
              ><div class="kpi">{{ section.current.count }}</div>
              <p>
                上一周期 {{ section.previous.count }} · 差额
                {{ section.current.count - section.previous.count }} · 当前可见总量
                {{ section.totalVisible }}
              </p>
              <p v-for="a in section.current.amounts" :key="a.currency">
                {{ formatCurrency(a.amount, a.currency) }}
                <span v-if="kind === 'success'">（预计）</span>
              </p>
              <div v-for="s in section.current.states" :key="s.state" class="bar">
                <span
                  >{{ CRM_LABELS[s.state] || displayEnum(s.state, '其他状态') }} {{ s.count }}</span
                ><t-progress
                  :percentage="
                    section.current.count
                      ? Math.round((Number(s.count) * 100) / section.current.count)
                      : 0
                  "
                />
              </div>
              <p v-for="f in section.current.funnel" :key="f.stage + f.currency">
                {{ CRM_LABELS[f.stage] || displayEnum(f.stage, '其他阶段') }} ·
                {{ formatCurrency(f.amount, f.currency) }} · {{ f.count }} 笔
              </p>
              <template v-if="section.current.completionRate !== undefined"
                ><p>
                  项目完成率
                  {{
                    section.current.completionRate === null
                      ? '暂无有效项目'
                      : section.current.completionRate + '%'
                  }}
                </p>
                <p v-for="m in section.current.milestones" :key="m.status">
                  里程碑
                  {{ DELIVERY_LABELS[m.status] || CRM_LABELS[m.status] || '未分类' }}
                  {{ m.count }} 项 · 平均进度 {{ m.progress }}%
                </p></template
              >
              <p v-for="b in section.current.balances" :key="b.currency">
                未收 {{ formatCurrency(b.outstanding, b.currency) }} · 逾期
                {{ formatCurrency(b.overdue, b.currency) }}
              </p>
              <p v-if="section.current.sla">
                响应超时 {{ section.current.sla.responseBreaches || 0 }} · 处理超时
                {{ section.current.sla.resolutionBreaches || 0 }}
              </p>
              <p v-if="section.current.conversionRate !== undefined">
                线索转化 {{ section.current.converted }} 条 · 转化率
                {{
                  section.current.conversionRate === null
                    ? '暂无数据'
                    : section.current.conversionRate + '%'
                }}
              </p>
              <p v-for="h in section.current.health" :key="h.health">
                {{ SUCCESS_LABELS[h.health] || healthLabels[h.health] || '待评估' }}
                {{ h.count }} 位客户（周期内最新人工评估）
              </p>
              <p v-for="o in section.current.outcomes" :key="o.kind + o.status">
                {{ SUCCESS_LABELS[o.kind] || businessLabels[o.kind] || '业务结果' }}
                ·
                {{
                  SUCCESS_LABELS[o.status] ||
                  CRM_LABELS[o.status] ||
                  displayEnum(o.status, '其他状态')
                }}
                {{ o.count }} 条
              </p>
            </template>
            <t-alert v-else theme="info" message="未授权，无法查看此业务指标"
          /></t-card>
        </template>
      </BusinessOverviewMasonry> </t-loading
    ><t-drawer
      v-model:visible="drawer"
      :header="businessLabels[detailKind] + '明细'"
      size="min(850px,100vw)"
      :footer="false"
      ><article v-for="row in records" :key="row.id">
        <t-link @click="router.push(businessLink(detailKind, row))">{{ row.name }}</t-link>
        <p>
          {{ displayEnum(row.status || row.stage, '状态待确认') }} ·
          {{ formatCurrency(row.amount, row.currency) }}
        </p>
      </article>
      <t-pagination
        v-model="page"
        :total="total"
        :page-size="20"
        :show-page-size="false"
        @current-change="drill()"
    /></t-drawer>
  </div>
</template>
<style scoped>
.filters {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.filters > * {
  max-width: 210px;
}
.overview-card {
  height: auto;
  min-height: 0;
  overflow-wrap: anywhere;
}
.overview-card :deep(.t-card__header) {
  flex-wrap: wrap;
  gap: 8px;
}
.overview-card :deep(.t-card__header-wrapper) {
  min-width: 0;
}
.overview-card :deep(.t-card__actions) {
  flex-shrink: 0;
  margin-left: auto;
}
.overview-card :deep(.t-card__body) > :first-child {
  margin-top: 0;
}
.overview-card :deep(.t-card__body) > :last-child {
  margin-bottom: 0;
}
.overview-card p {
  margin: 8px 0;
}
.kpi {
  font-size: var(--crm-font-number);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
p {
  line-height: 1.8;
  color: var(--td-text-color-secondary);
}
.bar {
  margin: 12px 0;
}
.overview-card__action.t-button--theme-primary.t-button--variant-base {
  min-width: 104px;
  height: 32px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 8px;
  color: #fff;
  background: linear-gradient(135deg, #1769e0 0%, #168ce6 100%);
  box-shadow: 0 4px 12px rgb(23 105 224 / 20%);
  font-size: 12px;
  font-weight: 600;
  transition:
    box-shadow 0.18s ease,
    transform 0.18s ease,
    background 0.18s ease;
}
.overview-card__action.t-button--theme-primary.t-button--variant-base:hover {
  color: #fff;
  border-color: transparent;
  background: linear-gradient(135deg, #155fd0 0%, #147fd6 100%);
  box-shadow: 0 6px 16px rgb(23 105 224 / 26%);
  transform: translateY(-1px);
}
.overview-card__action.t-button--theme-primary.t-button--variant-base:focus-visible {
  outline: 2px solid rgb(23 105 224 / 35%);
  outline-offset: 3px;
}
article {
  padding: 16px 0;
}
</style>
