<script setup lang="ts">
import { computed } from 'vue';
import type { NavigationGroup, NavigationItem } from '@/config/navigation';
import { WORKSPACE_ITEM } from '@/config/navigation';

const props = defineProps<{
  collapsed: boolean;
  activeMenu: string;
  groups: NavigationGroup[];
  workspaceItem?: NavigationItem;
}>();

const home = computed(() => props.workspaceItem ?? WORKSPACE_ITEM);
const emit = defineEmits<{ navigate: [value: unknown] }>();
</script>
<template>
  <t-aside
    class="app-sider"
    :width="collapsed ? '64px' : '232px'"
    :class="{ 'app-sider--collapsed': collapsed }"
  >
    <div class="app-brand">
      <img class="app-brand__mark" src="/doccrm-logo.png" alt="DocCRM 标志" />
      <div v-if="!collapsed" class="app-brand__text">
        <strong>DocCRM</strong><span>智联客户平台</span>
      </div>
    </div>
    <t-menu
      :value="activeMenu"
      id="doccrm-primary-navigation"
      class="app-menu"
      :collapsed="collapsed"
      theme="light"
      aria-label="主导航"
      @change="emit('navigate', $event)"
    >
      <t-menu-item :value="home.path" data-navigation-item="/workspace"
        ><template #icon><component :is="home.icon" /></template>{{ home.label }}</t-menu-item
      >
      <template v-for="group in groups" :key="group.id">
        <t-menu-group v-if="!collapsed" :title="group.label" :data-navigation-group="group.id">
          <t-menu-item
            v-for="item in group.items"
            :key="item.path"
            :value="item.path"
            :data-navigation-item="item.path"
            ><template #icon><component :is="item.icon" /></template>{{ item.label }}</t-menu-item
          >
        </t-menu-group>
        <template v-else>
          <t-menu-item
            v-for="item in group.items"
            :key="item.path"
            :value="item.path"
            :data-navigation-item="item.path"
            ><template #icon><component :is="item.icon" /></template>{{ item.label }}</t-menu-item
          >
        </template>
      </template>
    </t-menu>
    <div class="app-sider__footer">
      <span v-if="!collapsed">DocCRM · 客户经营空间</span><span v-else>D</span>
    </div>
  </t-aside>
</template>
