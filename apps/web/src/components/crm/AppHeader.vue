<script setup lang="ts">
import { computed, ref } from 'vue';
import NotificationBell from './NotificationBell.vue';
import AppearanceSettingsDrawer from './AppearanceSettingsDrawer.vue';
import { MenuFoldIcon, MenuUnfoldIcon, ChevronDownIcon, SettingIcon } from 'tdesign-icons-vue-next';
const props = defineProps<{
  collapsed: boolean;
  pageTitle: string;
  displayName: string;
}>();
const emit = defineEmits<{ toggle: []; 'user-action': [value: unknown] }>();
const appearanceVisible = ref(false);
const userInitial = computed(
  () =>
    props.displayName
      .replace(/^\[[^\]]*\]\s*/, '')
      .slice(0, 1)
      .toUpperCase() || 'D',
);
const userOptions = [{ content: '退出登录', value: 'logout' }];
</script>
<template>
  <t-header class="app-header">
    <div class="app-header__left">
      <t-button
        variant="text"
        shape="square"
        :aria-expanded="!collapsed"
        aria-controls="doccrm-primary-navigation"
        :aria-label="collapsed ? '展开导航' : '收起导航'"
        @click="emit('toggle')"
      >
        <MenuUnfoldIcon v-if="collapsed" />
        <MenuFoldIcon v-else />
      </t-button>
      <span class="app-header__title">{{ pageTitle }}</span>
    </div>

    <div class="app-header__right">
      <t-button
        variant="text"
        shape="square"
        aria-label="外观设置"
        title="外观设置"
        @click="appearanceVisible = true"
      >
        <SettingIcon />
      </t-button>
      <NotificationBell />
      <t-dropdown :options="userOptions" trigger="click" @click="emit('user-action', $event)">
        <t-button variant="text" class="app-user" aria-label="账号操作">
          <span class="app-user__content">
            <span class="app-user__identity">
              <t-avatar size="small" class="app-user__avatar">{{ userInitial }}</t-avatar>
              <span class="app-user__name">{{ displayName || '未登录' }}</span>
            </span>
            <ChevronDownIcon class="app-user__icon" />
          </span>
        </t-button>
      </t-dropdown>
    </div>
    <AppearanceSettingsDrawer v-model:visible="appearanceVisible" />
  </t-header>
</template>
