<script setup lang="ts">
import { computed } from 'vue';
import { CRM_LABELS, type CrmDashboard } from '@doccrm/shared';
import { displayEnum, displayLeadSource } from '@/utils/display';

const props = defineProps<{ dashboard: CrmDashboard }>();
const unavailable = computed(() => new Set(props.dashboard.unavailable ?? []));
const monthlyRows = computed(() => props.dashboard.monthlyTrends ?? []);

type TrendKey = 'customerCount' | 'leadCount' | 'opportunityCount';
const seriesDefinitions: Array<{
  key: TrendKey;
  label: string;
  color: string;
  permission: string;
}> = [
  { key: 'customerCount', label: '新增客户', color: '#1769E0', permission: 'customer' },
  { key: 'leadCount', label: '新增线索', color: '#21A3C7', permission: 'lead' },
  { key: 'opportunityCount', label: '新增商机', color: '#16A36A', permission: 'opportunity' },
];
const trendSeries = computed(() =>
  seriesDefinitions.filter(
    (series) =>
      !unavailable.value.has(series.permission) &&
      monthlyRows.value.some((row) => row[series.key] !== null && row[series.key] !== undefined),
  ),
);
const maxTrendValue = computed(() =>
  Math.max(
    1,
    ...trendSeries.value.flatMap((series) =>
      monthlyRows.value.map((row) => Number(row[series.key] ?? 0)),
    ),
  ),
);
const plot = { left: 48, right: 690, top: 18, bottom: 190 };
const yTicks = computed(() =>
  Array.from({ length: 5 }, (_, index) => {
    const value = Math.round((maxTrendValue.value * (4 - index)) / 4);
    return {
      value,
      y: plot.top + ((plot.bottom - plot.top) * index) / 4,
    };
  }),
);
const trendPoints = (key: TrendKey) =>
  monthlyRows.value.map((row, index) => {
    const value = Number(row[key] ?? 0);
    const x =
      plot.left +
      (monthlyRows.value.length <= 1
        ? 0
        : ((plot.right - plot.left) * index) / (monthlyRows.value.length - 1));
    const y = plot.bottom - (value / maxTrendValue.value) * (plot.bottom - plot.top);
    return { x, y, value, month: row.month };
  });
const trendPolyline = (key: TrendKey) =>
  trendPoints(key)
    .map((point) => `${point.x},${point.y}`)
    .join(' ');

const taskRows = computed(() => props.dashboard.taskStatusDistribution);
const taskTotal = computed(() => (taskRows.value ?? []).reduce((sum, row) => sum + row.count, 0));
const completedTaskCount = computed(
  () => taskRows.value?.find((row) => row.status === 'COMPLETED')?.count ?? 0,
);
const pendingTaskCount = computed(() =>
  (taskRows.value ?? [])
    .filter((row) => row.status !== 'COMPLETED' && row.status !== 'CANCELLED')
    .reduce((sum, row) => sum + row.count, 0),
);
const executionTaskTotal = computed(() => completedTaskCount.value + pendingTaskCount.value);
const taskCompletionRate = computed(() =>
  executionTaskTotal.value
    ? Math.round((completedTaskCount.value / executionTaskTotal.value) * 100)
    : 0,
);
const circumference = 2 * Math.PI * 48;
const taskColors: Record<string, string> = {
  TODO: '#1769E0',
  IN_PROGRESS: '#20A1D5',
  COMPLETED: '#18A66A',
  CANCELLED: '#A5B2C4',
};
const taskSegments = computed(() => {
  let offset = 0;
  return (taskRows.value ?? []).map((row) => {
    const length = taskTotal.value ? (row.count / taskTotal.value) * circumference : 0;
    const segment = {
      ...row,
      label: CRM_LABELS[row.status] ?? displayEnum(row.status, '其他状态'),
      color: taskColors[row.status] ?? '#7D8DA5',
      dasharray: `${length} ${circumference - length}`,
      dashoffset: -offset,
    };
    offset += length;
    return segment;
  });
});

const leadRows = computed(() => props.dashboard.leadSourceDistribution);
const sourceRows = computed(() => {
  const rows = [...(leadRows.value ?? [])].sort((a, b) => b.count - a.count);
  const top = rows.slice(0, 5);
  const shown = top.reduce((sum, row) => sum + row.count, 0);
  const other = Math.max(0, props.dashboard.leadCount - shown);
  if (other > 0) top.push({ source: '其他来源', count: other });
  return top;
});
const maxSourceCount = computed(() => Math.max(1, ...sourceRows.value.map((row) => row.count)));
</script>

<template>
  <section class="workspace-analytics" aria-label="经营数据可视化">
    <section class="workspace-chart-card workspace-chart-card--trend">
      <header class="workspace-chart-head">
        <div>
          <span class="workspace-chart-eyebrow">BUSINESS TRENDS</span>
          <h2>业务增长趋势</h2>
          <p>最近六个月新增客户、线索与商机 · 当前账号授权范围</p>
        </div>
        <span class="workspace-chart-period">近 6 个月</span>
      </header>

      <div v-if="trendSeries.length && monthlyRows.length" class="workspace-trend">
        <div class="workspace-chart-legend">
          <span v-for="series in trendSeries" :key="series.key">
            <i :style="{ background: series.color }" />
            {{ series.label }}
          </span>
        </div>
        <svg
          class="workspace-trend-svg"
          viewBox="0 0 720 236"
          role="img"
          aria-label="最近六个月新增客户、线索和商机趋势折线图"
        >
          <g v-for="tick in yTicks" :key="tick.y">
            <line
              :x1="plot.left"
              :x2="plot.right"
              :y1="tick.y"
              :y2="tick.y"
              stroke="#E9EFF8"
              stroke-dasharray="4 5"
            />
            <text :x="plot.left - 12" :y="tick.y + 4" text-anchor="end">{{ tick.value }}</text>
          </g>
          <g v-for="(row, index) in monthlyRows" :key="row.month">
            <text
              :x="
                plot.left +
                (monthlyRows.length <= 1
                  ? 0
                  : ((plot.right - plot.left) * index) / (monthlyRows.length - 1))
              "
              y="222"
              text-anchor="middle"
            >
              {{ row.month.slice(5) }}月
            </text>
          </g>
          <g v-for="series in trendSeries" :key="series.key">
            <polyline
              :points="trendPolyline(series.key)"
              fill="none"
              :stroke="series.color"
              stroke-width="3"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <circle
              v-for="point in trendPoints(series.key)"
              :key="point.month"
              :cx="point.x"
              :cy="point.y"
              r="4.5"
              fill="#fff"
              :stroke="series.color"
              stroke-width="2.5"
            >
              <title>{{ point.month }} · {{ series.label }}：{{ point.value }}</title>
            </circle>
          </g>
        </svg>
      </div>
      <div v-else class="workspace-chart-empty">
        <strong>暂时无法展示增长趋势</strong>
        <span>当前账号尚未获得客户、线索或商机读取权限，或统计数据暂不可用。</span>
      </div>
    </section>

    <div class="workspace-chart-side">
      <section class="workspace-chart-card workspace-chart-card--tasks">
        <header class="workspace-chart-head workspace-chart-head--compact">
          <div>
            <span class="workspace-chart-eyebrow">TASK OVERVIEW</span>
            <h2>任务状态分布</h2>
          </div>
          <span v-if="taskRows" class="workspace-chart-total">{{ taskTotal }} 项</span>
        </header>
        <div v-if="taskRows && taskTotal" class="workspace-donut-layout">
          <svg
            class="workspace-donut"
            viewBox="0 0 120 120"
            role="img"
            :aria-label="'任务状态分布，共 ' + taskTotal + ' 项'"
          >
            <circle cx="60" cy="60" r="48" fill="none" stroke="#EDF2F9" stroke-width="13" />
            <circle
              v-for="segment in taskSegments"
              :key="segment.status"
              cx="60"
              cy="60"
              r="48"
              fill="none"
              :stroke="segment.color"
              stroke-width="13"
              stroke-linecap="butt"
              :stroke-dasharray="segment.dasharray"
              :stroke-dashoffset="segment.dashoffset"
              transform="rotate(-90 60 60)"
            >
              <title>{{ segment.label }}：{{ segment.count }}</title>
            </circle>
            <text x="60" y="56" text-anchor="middle" class="workspace-donut-number">
              {{ taskTotal }}
            </text>
            <text x="60" y="72" text-anchor="middle" class="workspace-donut-caption">任务总数</text>
          </svg>
          <ul class="workspace-chart-legend-list">
            <li v-for="segment in taskSegments" :key="segment.status">
              <i :style="{ background: segment.color }" />
              <span>{{ segment.label }}</span>
              <b>{{ segment.count }}</b>
            </li>
          </ul>
        </div>
        <div v-else class="workspace-chart-empty workspace-chart-empty--compact">
          <strong>{{ taskRows ? '暂无任务记录' : '尚未获得任务数据权限' }}</strong>
          <span>{{
            taskRows
              ? '创建任务后，这里会展示任务状态分布。'
              : '请联系管理员检查当前账号的数据授权。'
          }}</span>
        </div>

        <section
          v-if="taskRows && taskTotal"
          class="workspace-task-execution"
          aria-label="任务执行概览"
        >
          <h3>任务执行概览</h3>
          <div class="workspace-task-progress-meta">
            <span>任务完成率</span>
            <strong>{{ taskCompletionRate }}%</strong>
          </div>
          <div
            class="workspace-task-progress-track"
            role="progressbar"
            aria-label="任务完成率"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="taskCompletionRate"
          >
            <i :style="{ width: `${taskCompletionRate}%` }" />
          </div>
          <div class="workspace-task-metrics">
            <div class="workspace-task-metric workspace-task-metric--completed">
              <span>已完成任务</span>
              <strong>{{ completedTaskCount }}</strong>
            </div>
            <div class="workspace-task-metric">
              <span>待处理任务</span>
              <strong>{{ pendingTaskCount }}</strong>
            </div>
          </div>
        </section>
      </section>

      <section class="workspace-chart-card">
        <header class="workspace-chart-head workspace-chart-head--compact">
          <div>
            <span class="workspace-chart-eyebrow">LEAD SOURCES</span>
            <h2>线索来源分布</h2>
          </div>
          <span v-if="leadRows" class="workspace-chart-total"
            >{{ props.dashboard.leadCount }} 条</span
          >
        </header>
        <div v-if="leadRows && sourceRows.length" class="workspace-source-list">
          <div v-for="row in sourceRows" :key="row.source" class="workspace-source-row">
            <div class="workspace-source-meta">
              <span :title="displayLeadSource(row.source)">{{ displayLeadSource(row.source) }}</span>
              <b>{{ row.count }}</b>
            </div>
            <div class="workspace-source-track">
              <i :style="{ width: (row.count / maxSourceCount) * 100 + '%' }" />
            </div>
          </div>
          <p class="workspace-source-foot">按当前授权范围内的线索来源统计</p>
        </div>
        <div v-else class="workspace-chart-empty workspace-chart-empty--compact">
          <strong>{{ leadRows ? '暂无线索来源数据' : '尚未获得线索数据权限' }}</strong>
          <span>{{
            leadRows ? '新增线索后，这里会展示来源分布。' : '请联系管理员检查当前账号的数据授权。'
          }}</span>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.workspace-analytics {
  display: grid;
  grid-template-columns:
    minmax(0, 1.55fr)
    minmax(250px, 0.95fr)
    minmax(250px, 0.95fr);
  align-items: stretch;
  gap: var(--crm-section-gap);
  margin: 0 0 var(--crm-section-gap);
}
.workspace-chart-side {
  display: contents;
}
.workspace-chart-card {
  min-width: 0;
  padding: 22px 24px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--crm-radius);
  background: var(--td-bg-color-container);
  box-shadow: var(--crm-shadow);
}
.workspace-chart-card--trend {
  min-height: 0;
}
.workspace-chart-card--tasks {
  display: flex;
  flex-direction: column;
}
.workspace-chart-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.workspace-chart-head h2 {
  margin: 5px 0 0;
  color: var(--td-text-color-primary);
  font-size: 17px;
  font-weight: 600;
}
.workspace-chart-head p {
  margin: 7px 0 0;
  color: var(--td-text-color-placeholder);
  font-size: 12px;
  line-height: 1.6;
}
.workspace-chart-eyebrow {
  color: var(--td-text-color-placeholder);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.11em;
}
.workspace-chart-period,
.workspace-chart-total {
  flex: 0 0 auto;
  padding: 6px 10px;
  border: 1px solid #e6eefb;
  border-radius: 8px;
  background: #f6f9ff;
  color: #55708f;
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.workspace-trend {
  margin-top: 20px;
}
.workspace-chart-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  margin: 0 0 8px 48px;
}
.workspace-chart-legend span {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.workspace-chart-legend i,
.workspace-chart-legend-list i {
  width: 8px;
  height: 8px;
  flex: 0 0 8px;
  border-radius: 50%;
}
.workspace-trend-svg {
  display: block;
  width: 100%;
  height: 260px;
  overflow: visible;
}
.workspace-trend-svg text {
  fill: var(--td-text-color-placeholder);
  font-size: 11px;
}
.workspace-chart-side {
  display: contents;
}
.workspace-chart-head--compact {
  align-items: center;
}
.workspace-donut-layout {
  display: flex;
  align-items: center;
  gap: 18px;
  min-height: 145px;
  padding-top: 12px;
}
.workspace-chart-card--tasks .workspace-donut-layout {
  display: grid;
  grid-template-columns: 116px minmax(0, 1fr);
  align-items: center;
  gap: 16px;
  flex: 0 0 auto;
  min-height: 132px;
  padding: 12px 0 14px;
}
.workspace-donut {
  width: 116px;
  height: 116px;
  flex: 0 0 116px;
  overflow: visible;
}
.workspace-chart-card--tasks .workspace-chart-legend-list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  justify-content: stretch;
  gap: 10px;
  width: 100%;
  flex: 0 0 auto;
}
.workspace-task-execution {
  margin-top: auto;
  padding-top: 14px;
  border-top: 1px solid var(--td-border-level-1-color);
}
.workspace-task-execution h3 {
  margin: 0 0 12px;
  color: var(--td-text-color-primary);
  font-size: 13px;
  font-weight: 600;
}
.workspace-task-progress-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.workspace-task-progress-meta strong {
  color: var(--td-text-color-primary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.workspace-task-progress-track {
  height: 7px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--td-border-level-1-color);
}
.workspace-task-progress-track i {
  display: block;
  height: 100%;
  min-width: 0;
  border-radius: inherit;
  background: linear-gradient(90deg, #1769e0, #168ce6);
  transition: width 180ms ease;
}
.workspace-task-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 10px;
}
.workspace-task-metric {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
  padding: 9px 11px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 9px;
  background: var(--td-bg-color-page);
}
.workspace-task-metric span {
  color: var(--td-text-color-secondary);
  font-size: 11px;
}
.workspace-task-metric strong {
  color: var(--td-text-color-primary);
  font-size: 22px;
  font-weight: 650;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}
.workspace-task-metric--completed strong {
  color: #16834a;
}
.workspace-donut-number {
  fill: var(--td-text-color-primary);
  font-size: 19px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.workspace-donut-caption {
  fill: var(--td-text-color-placeholder);
  font-size: 8px;
}
.workspace-chart-legend-list {
  display: grid;
  gap: 10px;
  min-width: 0;
  flex: 1;
  margin: 0;
  padding: 0;
  list-style: none;
}
.workspace-chart-legend-list li {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.workspace-chart-legend-list b {
  color: var(--td-text-color-primary);
  font-variant-numeric: tabular-nums;
}
.workspace-source-list {
  display: grid;
  gap: 12px;
  padding-top: 14px;
}
.workspace-source-row {
  min-width: 0;
}
.workspace-source-meta {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 6px;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.workspace-source-meta span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.workspace-source-meta b {
  flex: 0 0 auto;
  color: var(--td-text-color-primary);
  font-variant-numeric: tabular-nums;
}
.workspace-source-track {
  height: 7px;
  overflow: hidden;
  border-radius: 999px;
  background: #edf3fc;
}
.workspace-source-track i {
  display: block;
  height: 100%;
  min-width: 2px;
  border-radius: inherit;
  background: linear-gradient(90deg, #1769e0, #168ce6);
}
.workspace-source-foot {
  margin: 0;
  color: var(--td-text-color-placeholder);
  font-size: 11px;
}
.workspace-chart-empty {
  display: flex;
  min-height: 250px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--td-text-color-secondary);
  text-align: center;
}
.workspace-chart-empty strong {
  color: var(--td-text-color-primary);
  font-size: 13px;
}
.workspace-chart-empty span {
  max-width: 300px;
  color: var(--td-text-color-placeholder);
  font-size: 12px;
  line-height: 1.6;
}
.workspace-chart-empty--compact {
  min-height: 112px;
  padding: 8px 0;
}
@media (max-width: 1200px) {
  .workspace-analytics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .workspace-chart-card--trend {
    grid-column: 1 / -1;
  }
}
@media (max-width: 900px) {
  .workspace-analytics {
    grid-template-columns: minmax(0, 1fr);
  }
  .workspace-chart-card--trend {
    grid-column: auto;
  }
}
@media (max-width: 680px) {
  .workspace-chart-card {
    padding: 18px 16px;
  }
  .workspace-trend-svg {
    height: 210px;
  }
  .workspace-chart-legend {
    margin-left: 0;
    gap: 12px;
  }
  .workspace-donut-layout {
    justify-content: center;
    gap: 14px;
  }
  .workspace-chart-card--tasks .workspace-donut-layout {
    grid-template-columns: 104px minmax(0, 1fr);
    gap: 12px;
  }
  .workspace-chart-card--tasks .workspace-donut {
    width: 104px;
    height: 104px;
    flex-basis: 104px;
  }
  .workspace-task-metric {
    padding: 8px 9px;
  }
}
</style>
