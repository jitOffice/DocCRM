<script setup lang="ts">
import { computed } from 'vue';
import { BrightnessIcon, CheckIcon, MoonIcon, PaletteIcon } from 'tdesign-icons-vue-next';
import { useAppearance } from '@/composables/useAppearance';

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{ 'update:visible': [value: boolean] }>();

const visibleModel = computed({
  get: () => props.visible,
  set: (value: boolean) => emit('update:visible', value),
});

const { mode, paletteId, palettes, setMode, setPalette } = useAppearance();
</script>

<template>
  <t-drawer
    attach="body"
    v-model:visible="visibleModel"
    class="appearance-settings-drawer"
    placement="right"
    size="360px"
    header="外观设置"
    :footer="false"
    :close-btn="true"
  >
    <div class="appearance-settings">
      <section class="appearance-settings__section">
        <div class="appearance-settings__heading">
          <div>
            <strong>整体风格设置</strong>
            <p>选择适合当前工作环境的显示模式</p>
          </div>
          <BrightnessIcon class="appearance-settings__heading-icon" />
        </div>

        <div class="appearance-settings__modes">
          <button
            type="button"
            class="appearance-mode"
            :class="{ 'is-selected': mode === 'light' }"
            :aria-pressed="mode === 'light'"
            @click="setMode('light')"
          >
            <span class="appearance-mode__preview appearance-mode__preview--light">
              <span class="appearance-mode__sidebar"></span>
              <span class="appearance-mode__content"><i></i><i></i><i></i></span>
              <CheckIcon v-if="mode === 'light'" class="appearance-mode__check" />
            </span>
            <span class="appearance-mode__label"><BrightnessIcon />亮色模式</span>
          </button>

          <button
            type="button"
            class="appearance-mode"
            :class="{ 'is-selected': mode === 'dark' }"
            :aria-pressed="mode === 'dark'"
            @click="setMode('dark')"
          >
            <span class="appearance-mode__preview appearance-mode__preview--dark">
              <span class="appearance-mode__sidebar"></span>
              <span class="appearance-mode__content"><i></i><i></i><i></i></span>
              <CheckIcon v-if="mode === 'dark'" class="appearance-mode__check" />
            </span>
            <span class="appearance-mode__label"><MoonIcon />暗色模式</span>
          </button>
        </div>
      </section>

      <section class="appearance-settings__section appearance-settings__section--colors">
        <div class="appearance-settings__heading">
          <div>
            <strong>主题色</strong>
            <p>选择后立即应用到导航、按钮和重点操作</p>
          </div>
          <PaletteIcon class="appearance-settings__heading-icon" />
        </div>

        <div class="appearance-palette" role="group" aria-label="主题颜色">
          <button
            v-for="palette in palettes"
            :key="palette.id"
            type="button"
            class="appearance-palette__color"
            :class="{ 'is-selected': paletteId === palette.id }"
            :style="{ '--appearance-swatch': palette.color }"
            :aria-label="`选择${palette.name}主题色`"
            :aria-pressed="paletteId === palette.id"
            @click="setPalette(palette.id)"
          >
            <CheckIcon v-if="paletteId === palette.id" />
          </button>
        </div>
        <div class="appearance-palette__current">
          <span
            class="appearance-palette__current-dot"
            :style="{ background: palettes.find((item) => item.id === paletteId)?.color }"
          ></span>
          当前主题：{{ palettes.find((item) => item.id === paletteId)?.name || '品牌蓝' }}
        </div>
      </section>

      <p class="appearance-settings__note">外观设置会自动保存在当前浏览器，刷新页面后仍然生效。</p>
    </div>
  </t-drawer>
</template>
