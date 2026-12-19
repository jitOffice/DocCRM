import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import AiPersonalSettingsDrawer from '@/components/ai/AiPersonalSettingsDrawer.vue';

const mocks = vi.hoisted(() => ({
  personalSettings: vi.fn(),
  testPersonalProvider: vi.fn(),
  savePersonalProvider: vi.fn(),
  activatePersonalProvider: vi.fn(),
  disablePersonalProviders: vi.fn(),
  removePersonalProvider: vi.fn(),
  success: vi.fn(),
}));

vi.mock('@/services/ai', () => ({
  aiApi: {
    personalSettings: mocks.personalSettings,
    testPersonalProvider: mocks.testPersonalProvider,
    savePersonalProvider: mocks.savePersonalProvider,
    activatePersonalProvider: mocks.activatePersonalProvider,
    disablePersonalProviders: mocks.disablePersonalProviders,
    removePersonalProvider: mocks.removePersonalProvider,
  },
}));

vi.mock('@/utils/user-message', () => ({
  toUserMessage: (_cause: unknown, fallback: string) => fallback,
}));

vi.mock('tdesign-vue-next', () => ({
  MessagePlugin: { success: mocks.success },
}));

const settings = () => ({
  enabled: true,
  activeProvider: 'deepseek' as const,
  activeProviderLabel: 'DeepSeek',
  providers: [
    {
      provider: 'deepseek' as const,
      label: 'DeepSeek',
      description: 'DeepSeek 云端模型服务',
      apiBase: 'https://api.deepseek.com/v1',
      models: ['deepseek-chat', 'deepseek-reasoner'],
      configured: true,
      enabled: true,
      consentConfirmed: true,
      model: 'deepseek-chat',
      temperature: 0.7,
      updatedAt: null,
    },
    {
      provider: 'kimi' as const,
      label: 'Kimi',
      description: 'Kimi 云端模型服务',
      apiBase: 'https://api.moonshot.cn/v1',
      models: ['kimi-k2.5'],
      configured: false,
      enabled: false,
      consentConfirmed: false,
      model: 'kimi-k2.5',
      temperature: 0.7,
      updatedAt: null,
    },
    {
      provider: 'qwen' as const,
      label: '通义千问',
      description: '通义千问云端模型服务',
      apiBase: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      models: ['qwen-plus'],
      configured: false,
      enabled: false,
      consentConfirmed: false,
      model: 'qwen-plus',
      temperature: 0.7,
      updatedAt: null,
    },
  ],
});

const ButtonStub = {
  props: ['disabled', 'loading', 'variant'],
  template: '<button :disabled="disabled || loading"><slot /></button>',
};
const InputStub = {
  inheritAttrs: false,
  props: ['modelValue', 'value', 'type', 'disabled', 'placeholder', 'readonly'],
  emits: ['update:modelValue'],
  template:
    '<input :type="type || \'text\'" :value="modelValue ?? value ?? \'\'" :disabled="disabled" :placeholder="placeholder" :readonly="readonly" @input="$emit(\'update:modelValue\', $event.target.value)" />',
};
const InputNumberStub = {
  props: ['modelValue', 'disabled'],
  emits: ['update:modelValue'],
  template:
    '<input type="number" :value="modelValue" :disabled="disabled" @input="$emit(\'update:modelValue\', Number($event.target.value))" />',
};
const SelectStub = {
  props: ['value', 'options', 'disabled'],
  emits: ['change'],
  template:
    '<select :value="value" :disabled="disabled" @change="$emit(\'change\', $event.target.value)"><option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option></select>',
};
const CheckboxStub = {
  props: ['modelValue', 'disabled'],
  emits: ['update:modelValue'],
  template:
    '<input type="checkbox" :checked="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.checked)" />',
};
const LoadingStub = { template: '<div class="loading-stub"><slot /></div>' };

async function mountDrawer() {
  mocks.personalSettings.mockResolvedValue(settings());
  const wrapper = mount(AiPersonalSettingsDrawer, {
    attachTo: document.body,
    props: { open: true },
    global: {
      stubs: {
        't-button': ButtonStub,
        't-input': InputStub,
        't-input-number': InputNumberStub,
        't-select': SelectStub,
        't-checkbox': CheckboxStub,
        't-loading': LoadingStub,
      },
    },
  });
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('AI personal settings drawer', () => {
  it('opens as a right-side drawer and loads the current account provider settings', async () => {
    const wrapper = await mountDrawer();

    expect(document.body.querySelector('.ai-settings-drawer__backdrop')).not.toBeNull();
    expect(document.body.querySelector('.ai-settings-drawer')?.getAttribute('aria-modal')).toBe(
      'true',
    );
    expect(document.body.querySelector('.ai-settings-drawer__header')?.textContent).toContain(
      'AI 设置',
    );
    expect(document.body.querySelector('.ai-settings-drawer__body')?.textContent).toContain(
      'DeepSeek',
    );
    expect(document.body.querySelector('.ai-settings-drawer__body')?.textContent).toContain(
      'API Key',
    );
    expect(mocks.personalSettings).toHaveBeenCalledTimes(1);

    wrapper.unmount();
  });

  it('saves through the existing personal AI API and emits a refresh event', async () => {
    mocks.savePersonalProvider.mockResolvedValue(settings());
    const wrapper = await mountDrawer();
    const keyInput = document.body.querySelector(
      '.ai-settings-drawer__key input',
    ) as HTMLInputElement;

    keyInput.value = 'test-api-key';
    keyInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushPromises();

    const saveButton = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>('.ai-settings-drawer__footer button'),
    ).find((button) => button.textContent?.trim() === '保存');
    expect(saveButton).toBeDefined();
    saveButton?.click();
    await flushPromises();

    expect(mocks.savePersonalProvider).toHaveBeenCalledWith('deepseek', {
      model: 'deepseek-chat',
      apiKey: 'test-api-key',
      temperature: 0.7,
      consentAccepted: true,
    });
    expect(wrapper.emitted('saved')).toHaveLength(1);
    expect(keyInput.value).toBe('');

    wrapper.unmount();
  });

  it('closes on Escape without navigating away from the AI workspace', async () => {
    const wrapper = await mountDrawer();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(wrapper.emitted('close')).toHaveLength(1);

    wrapper.unmount();
  });
});
