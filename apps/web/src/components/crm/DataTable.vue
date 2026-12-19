<script setup lang="ts">
import EmptyState from './EmptyState.vue';
defineOptions({ inheritAttrs: false });
</script>
<template>
  <div class="crm-table-wrap">
    <t-table v-bind="$attrs" row-key="id" hover :size="'medium'"
      ><template
        v-for="name in Object.keys($slots).filter((key) => key !== 'empty')"
        #[name]="scope"
        ><slot :name="name" v-bind="scope || {}" /></template
      ><template #empty
        ><slot name="empty"
          ><EmptyState
            title="暂无记录"
            description="可调整筛选条件，或在获得相应权限后添加业务记录。" /></slot
      ></template>
    </t-table>
  </div>
</template>
