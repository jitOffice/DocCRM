import { beforeEach, describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import AppearanceSettingsDrawer from '@/components/crm/AppearanceSettingsDrawer.vue';
import {
  APPEARANCE_STORAGE_KEY,
  appearancePalettes,
  initializeAppearance,
  setAppearanceMode,
  setAppearancePalette,
} from '@/composables/useAppearance';

const DrawerStub = {
  props: ['visible', 'header'],
  emits: ['update:visible'],
  template:
    '<section v-if="visible" class="drawer-stub"><header>{{ header }}</header><slot /></section>',
};

function mountSettings() {
  return mount(AppearanceSettingsDrawer, {
    props: { visible: true },
    global: { stubs: { 't-drawer': DrawerStub } },
  });
}

function luminance(hex: string): number {
  const channels = [0, 2, 4].map(
    (offset) => Number.parseInt(hex.slice(offset + 1, offset + 3), 16) / 255,
  );
  const linear = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrastRatio(first: string, second: string): number {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

beforeEach(() => {
  window.localStorage.clear();
  setAppearanceMode('light');
  setAppearancePalette('doccrm-blue');
  window.localStorage.removeItem(APPEARANCE_STORAGE_KEY);
});

describe('appearance settings', () => {
  it('switches the whole application to dark mode and persists the choice', async () => {
    const wrapper = mountSettings();

    await wrapper.find('button[aria-pressed="false"]').trigger('click');

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(wrapper.findAll('.appearance-mode')[1].attributes('aria-pressed')).toBe('true');
    expect(JSON.parse(window.localStorage.getItem(APPEARANCE_STORAGE_KEY) || '{}')).toMatchObject({
      mode: 'dark',
      paletteId: 'doccrm-blue',
    });

    wrapper.unmount();
  });

  it('applies a selected brand palette to TDesign and CRM theme tokens', async () => {
    const wrapper = mountSettings();

    await wrapper.find('[aria-label="选择优雅紫主题色"]').trigger('click');

    expect(document.documentElement.style.getPropertyValue('--td-brand-color')).toBe('#722ED1');
    expect(document.documentElement.style.getPropertyValue('--crm-brand-soft')).toBe('#f4eefb');
    expect(document.documentElement.style.getPropertyValue('--crm-brand-strong')).toBe('#5b25a7');
    expect(document.documentElement.style.getPropertyValue('--crm-brand-action')).toBe('#722ed1');
    expect(document.documentElement.style.getPropertyValue('--crm-brand-gradient')).toContain(
      '#722ED1',
    );
    expect(JSON.parse(window.localStorage.getItem(APPEARANCE_STORAGE_KEY) || '{}').paletteId).toBe(
      'purple',
    );

    wrapper.unmount();
  });

  it('keeps white text readable on primary buttons for every palette', () => {
    for (const palette of appearancePalettes) {
      setAppearancePalette(palette.id);
      const action = document.documentElement.style.getPropertyValue('--crm-brand-action');
      expect(contrastRatio(action, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('restores the saved appearance before the application is rendered', async () => {
    window.localStorage.setItem(
      APPEARANCE_STORAGE_KEY,
      JSON.stringify({ mode: 'dark', paletteId: 'green' }),
    );

    initializeAppearance();
    await flushPromises();

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.getPropertyValue('--td-brand-color')).toBe('#16A34A');
  });

  it('keeps the default DocCRM blue palette and brand gradient when an unknown palette is requested', () => {
    setAppearancePalette('not-a-real-palette');

    expect(document.documentElement.style.getPropertyValue('--td-brand-color')).toBe('#1769E0');
    expect(document.documentElement.style.getPropertyValue('--crm-brand-gradient')).toBe(
      'linear-gradient(90deg, #1769E0, #168CE6)',
    );
  });
});
