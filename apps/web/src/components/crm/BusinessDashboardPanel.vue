<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { CRM_LABELS, type CrmDashboard } from '@doccrm/shared';
import { DELIVERY_LABELS } from '@/services/delivery';
import { TICKET_LABELS } from '@/services/tickets';
import { useRouter } from 'vue-router';
import { currencySymbol, formatCurrency } from '@/utils/money';
import { displayCurrency, displayEnum, formatDisplayDateTime } from '@/utils/display';
import StatCard from './StatCard.vue';
const props = defineProps<{ dashboard: CrmDashboard }>();
const router = useRouter();
const selectedCurrency = ref('CNY');
const business = computed(() => props.dashboard.business!);
watch(
  () => business.value.currencies,
  (rows) => {
    if (rows.length && !rows.some((row) => row.currency === selectedCurrency.value))
      selectedCurrency.value = rows[0].currency;
  },
  { immediate: true },
);
const cash = computed(
  () =>
    business.value.currencies.find((r) => r.currency === selectedCurrency.value) ??
    business.value.currencies[0],
);
const currencyCode = computed(() => cash.value?.currency ?? selectedCurrency.value);
const currencyLabel = computed(() => currencySymbol(currencyCode.value));
const visible = (kind: string) => !business.value.unavailable.includes(kind);
const amount = (v?: string) => formatCurrency(v, currencyCode.value);
const labels: Record<string, string> = {
  customer: '客户增长',
  opportunity: '商机金额',
  contract: '合同签约',
  receipt: '实际回款',
  activity: '销售活动',
  ticket: '服务工单',
  lead: '线索',
  contact: '联系人',
  quote: '报价',
  payment: '应收计划',
  delivery: '交付项目',
  success: '客户成功',
};
const orderedDepartments = computed(() =>
  [...business.value.departments].sort((a, b) => {
    const value = (d: typeof a) =>
      BigInt(
        (d.currencies.find((c) => c.currency === currencyCode.value)?.wonAmount ?? '0.00').replace(
          '.',
          '',
        ),
      );
    return value(b) > value(a) ? 1 : value(b) < value(a) ? -1 : a.name.localeCompare(b.name);
  }),
);
const departmentCurrency = (row: (typeof orderedDepartments.value)[number]) =>
  row.currencies.find((c) => c.currency === currencyCode.value);
const recentRoute = (kind: string, id: string) => {
  const routes: Record<string, string> = {
    customer: '/crm/customers',
    activity: '/crm/activities',
    contract: '/finance/contracts',
    receipt: '/finance/payments',
    ticket: '/service/tickets',
  };
  router.push({ path: routes[kind], query: kind === 'receipt' ? {} : { recordId: id } });
};
const trendRows = computed(() => {
  const months = Array.from({ length: 6 }, (_, i) => {
    const now = new Date(Date.now() + 8 * 3600000);
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + i, 1))
      .toISOString()
      .slice(0, 7);
  });
  return months.map((month) => ({
    month,
    items: ['customer', 'opportunity', 'contract', 'receipt'].map((kind) => {
      const rows = business.value.trends.filter(
        (r) =>
          r.month === month &&
          r.kind === kind &&
          (kind === 'customer' || r.currency === currencyCode.value),
      );
      return {
        kind,
        text: visible(kind)
          ? kind === 'customer'
            ? String(rows[0]?.count ?? 0)
            : amount(rows[0]?.amount ?? '0.00')
          : '—',
      };
    }),
  }));
});
</script>
<template>
  <div class="business-dashboard">
    <div class="crm-section-head">
      <h2>经营核心指标</h2>
      <div class="business-currency">
        <span>金额币种</span
        ><t-select
          v-model="selectedCurrency"
          aria-label="统计币种"
          :options="
            business.currencies.map((row) => ({ label: displayCurrency(row.currency), value: row.currency }))
          "
          :disabled="!business.currencies.length"
          style="width: 100px"
        /><span v-if="!business.currencies.length">暂无金额数据</span>
      </div>
    </div>
    <div class="crm-kpi-grid">
      <StatCard
        label="客户总数"
        :value="visible('customer') ? dashboard.customerCount : '—'"
        :caption="'本月新增 ' + dashboard.newCustomerCount"
      />
      <StatCard
        label="线索总数"
        :value="visible('lead') ? dashboard.leadCount : '—'"
        :caption="
          '转化率 ' +
          (business.leadConversionRate === null ? '—' : business.leadConversionRate + '%')
        "
      />
      <StatCard
        label="商机总金额"
        :value="visible('opportunity') ? amount(cash?.opportunityAmount) : '—'"
        caption="包含全部商机阶段，按币种统计"
      />
      <StatCard
        label="合同签约金额"
        :value="visible('contract') ? amount(cash?.contractAmount) : '—'"
        caption="已签署及已履行合同"
      />
      <StatCard
        label="实际回款金额"
        :value="visible('receipt') ? amount(cash?.receivedAmount) : '—'"
        caption="已排除冲销回款"
      />
      <StatCard
        label="逾期应收金额"
        :value="visible('payment') ? amount(cash?.overdueAmount) : '—'"
        caption="当前有效合同的逾期未收余额"
      />
    </div>
    <section class="crm-panel">
      <h2>经营趋势 · 最近六个月</h2>
      <div class="table-scroll">
        <t-table
          row-key="month"
          :data="trendRows"
          :columns="[
            { colKey: 'month', title: '月份', width: 110 },
            { colKey: 'customer', title: '新增客户', width: 110 },
            { colKey: 'opportunity', title: '商机金额', minWidth: 160 },
            { colKey: 'contract', title: '合同金额', minWidth: 160 },
            { colKey: 'receipt', title: '回款金额', minWidth: 160 },
          ]"
          ><template #customer="{ row }">{{ row.items[0].text }}</template
          ><template #opportunity="{ row }">{{ row.items[1].text }}</template
          ><template #contract="{ row }">{{ row.items[2].text }}</template
          ><template #receipt="{ row }">{{ row.items[3].text }}</template></t-table
        >
      </div>
    </section>
    <div class="business-dashboard-columns">
      <div class="business-dashboard-column">
        <section class="crm-panel">
          <h2>客户状态分布</h2>
          <div v-for="row in business.customerStatus" :key="row.label" class="distribution">
            <span>{{
              CRM_LABELS[row.label] ||
              DELIVERY_LABELS[row.label] ||
              TICKET_LABELS[row.label] ||
              displayEnum(row.label, '其他状态')
            }}</span><t-progress
              :percentage="Math.round((row.count * 100) / Math.max(1, dashboard.customerCount))"
              :label="false"
            /><b>{{ row.count }}</b>
          </div>
          <p v-if="!business.customerStatus.length">当前授权范围暂无客户数据</p>
        </section>
        <section class="crm-panel">
          <h2>财务分析 · {{ currencyLabel }}</h2>
          <dl>
            <dt>报价金额</dt>
            <dd>{{ visible('quote') ? amount(cash?.quoteAmount) : '—' }}</dd>
            <dt>应收金额</dt>
            <dd>{{ visible('payment') ? amount(cash?.receivableAmount) : '—' }}</dd>
            <dt>未回款金额</dt>
            <dd>{{ visible('payment') ? amount(cash?.outstandingAmount) : '—' }}</dd>
            <dt>回款完成率</dt>
            <dd>
              {{
                cash?.collectionRate === null || cash?.collectionRate === undefined
                  ? '—'
                  : cash.collectionRate + '%'
              }}
            </dd>
            <dt>成交金额</dt>
            <dd>{{ amount(cash?.wonAmount) }}</dd>
            <dt>丢单金额</dt>
            <dd>{{ amount(cash?.lostAmount) }}</dd>
          </dl>
          <h3>合同执行情况</h3>
          <p v-for="row in business.contractStatus" :key="row.label">
            {{
              CRM_LABELS[row.label] ||
              DELIVERY_LABELS[row.label] ||
              TICKET_LABELS[row.label] ||
              displayEnum(row.label, '其他状态')
            }}
            · {{ row.count }}
          </p>
        </section>
      </div>
      <div class="business-dashboard-column">
        <section class="crm-panel">
          <h2>客户行业分布</h2>
          <div v-for="row in business.customerIndustry" :key="row.label" class="distribution">
            <span>{{
              CRM_LABELS[row.label] ||
              DELIVERY_LABELS[row.label] ||
              TICKET_LABELS[row.label] ||
              displayEnum(row.label, '其他状态')
            }}</span><t-progress
              :percentage="Math.round((row.count * 100) / Math.max(1, dashboard.customerCount))"
              :label="false"
            /><b>{{ row.count }}</b>
          </div>
        </section>
        <section class="crm-panel">
          <h2>交付与服务</h2>
          <dl>
            <dt>交付项目</dt>
            <dd>{{ business.delivery.total ?? '—' }}</dd>
            <dt>交付中 / 已完成 / 逾期</dt>
            <dd>
              {{ business.delivery.active ?? '—' }} / {{ business.delivery.completed ?? '—' }} /
              {{ business.delivery.overdue ?? '—' }}
            </dd>
            <dt>服务工单</dt>
            <dd>{{ business.service.total ?? '—' }}</dd>
            <dt>待处理 / 处理中 / 已关闭 / 逾期</dt>
            <dd>
              {{ business.service.pending ?? '—' }} / {{ business.service.processing ?? '—' }} /
              {{ business.service.closed ?? '—' }} / {{ business.service.overdue ?? '—' }}
            </dd>
          </dl>
          <h3>项目进度 · 按截止日展示前六项</h3>
          <div v-for="project in business.projectProgress" :key="project.id" class="distribution">
            <t-link @click="router.push({ path: '/delivery', query: { recordId: project.id } })"
              >{{ project.name }} · {{ project.ownerName }}</t-link
            >
            <t-progress
              v-if="project.progress !== null"
              :percentage="project.progress"
              :label="false"
            />
            <span>{{ project.progress === null ? '尚未配置里程碑' : project.progress + '%' }}</span>
          </div>
          <p v-for="row in business.ticketStatus" :key="row.label">
            {{
              CRM_LABELS[row.label] ||
              DELIVERY_LABELS[row.label] ||
              TICKET_LABELS[row.label] ||
              displayEnum(row.label, '其他状态')
            }}
            · {{ row.count }}
          </p>
        </section>
      </div>
    </div>
    <section class="crm-panel">
      <h2>部门业绩排名 · {{ currencyLabel }}</h2>
      <p>按当前币种成交金额排序；部门客户分布及任务、交付完成情况</p>
      <div class="table-scroll">
        <t-table
          row-key="id"
          :data="orderedDepartments"
          :columns="[
            { colKey: 'name', title: '部门', minWidth: 180 },
            { colKey: 'customerCount', title: '客户', width: 80 },
            { colKey: 'leadCount', title: '线索', width: 80 },
            { colKey: 'opportunityAmount', title: '商机金额', minWidth: 160 },
            { colKey: 'wonAmount', title: '成交金额', minWidth: 160 },
            { colKey: 'receivedAmount', title: '实际回款', minWidth: 160 },
            { colKey: 'tasks', title: '任务完成/总数', width: 150 },
            { colKey: 'delivery', title: '交付完成/总数', width: 150 },
          ]"
          ><template #opportunityAmount="{ row }">{{
            amount(departmentCurrency(row)?.opportunityAmount ?? '0.00')
          }}</template
          ><template #wonAmount="{ row }">{{
            amount(departmentCurrency(row)?.wonAmount ?? '0.00')
          }}</template
          ><template #receivedAmount="{ row }">{{
            amount(departmentCurrency(row)?.receivedAmount ?? '0.00')
          }}</template
          ><template #tasks="{ row }">{{ row.completedTaskCount }} / {{ row.taskCount }}</template
          ><template #delivery="{ row }"
            >{{ row.completedDeliveryCount }} / {{ row.deliveryCount }}</template
          ></t-table
        >
      </div>
      <p v-if="!orderedDepartments.length">当前授权范围暂无部门经营数据</p>
    </section>
    <section class="crm-panel">
      <h2>经营动态</h2>
      <div v-for="event in business.recent" :key="event.kind + event.id" class="recent">
        <span>{{ labels[event.kind] ?? '其他业务动态' }}</span><t-link
          @click="recentRoute(event.kind, event.id)"
          >{{ event.name }}</t-link
        ><time>{{ formatDisplayDateTime(event.at) }}</time>
      </div>
      <p v-if="!business.recent.length">暂无经营动态</p>
    </section>
    <p class="scope-note">
      {{
        business.scopeNote
          .replaceAll('SIGNED', '已签署')
          .replaceAll('COMPLETED', '已履行')
          .replaceAll('Asia/Shanghai', '北京时间')
      }}
    </p>
    <p v-if="business.unavailable.length" class="scope-note">
      部分业务数据尚未授权：{{
        business.unavailable.map((kind) => labels[kind] || '业务资料').join('、')
      }}
    </p>
  </div>
</template>
<style scoped>
.business-dashboard {
  display: grid;
  gap: var(--crm-section-gap);
  margin-bottom: 24px;
}
.business-dashboard-columns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: var(--crm-section-gap);
}
.business-dashboard-column {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: var(--crm-section-gap);
}
.business-dashboard h2 {
  font-size: 18px;
  margin: 0 0 16px;
}
.business-dashboard h3 {
  font-size: 15px;
}
.table-scroll {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  white-space: nowrap;
  text-align: left;
  font-size: 13px;
}
td,
th {
  padding: 12px;
  border-bottom: 1px solid var(--td-component-border);
}
dl {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 12px;
}
dd {
  margin: 0;
}
.distribution {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 14px 0;
}
.distribution span {
  min-width: 90px;
}
.distribution :deep(.t-progress) {
  flex: 1;
  accent-color: var(--td-brand-color);
}
.recent {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 1px solid var(--td-component-border);
}
.recent time {
  margin-left: auto;
  font-size: 12px;
  color: var(--td-text-color-secondary);
}
.scope-note {
  font-size: 12px;
  line-height: 1.8;
  color: var(--td-text-color-secondary);
}
select {
  padding: 6px;
  border: 1px solid var(--td-component-border);
  border-radius: 6px;
  color: inherit;
  background: var(--td-bg-color-container);
}
.business-dashboard > .crm-panel,
.business-dashboard .business-dashboard-column > .crm-panel {
  padding: var(--crm-card-padding);
}
.business-dashboard h2 {
  font-size: var(--crm-font-section);
}
.business-currency {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
}
.distribution :deep(.t-progress) {
  min-width: 40px;
}
.table-scroll {
  min-width: 0;
  max-width: 100%;
}
@media (max-width: 900px) {
  .business-dashboard-columns {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 600px) {
  .business-dashboard dl {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }
  .business-dashboard dd {
    margin-bottom: 12px;
  }
  .distribution {
    flex-wrap: wrap;
  }
  .distribution .t-link {
    width: 100%;
    overflow-wrap: anywhere;
  }
}
</style>
