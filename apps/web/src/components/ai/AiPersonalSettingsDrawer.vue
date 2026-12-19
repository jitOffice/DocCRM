<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { MessagePlugin } from 'tdesign-vue-next';
import { toUserMessage } from '@/utils/user-message';
import {
  aiApi,
  type PersonalAiProviderCode,
  type PersonalAiSettings,
} from '@/services/ai';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: []; saved: [] }>();

const settings = ref<PersonalAiSettings | null>(null);
const selectedProvider = ref<PersonalAiProviderCode>('deepseek');
const model = ref('deepseek-chat');
const apiKey = ref('');
const temperature = ref(0.7);
const consentAccepted = ref(false);
const revealKey = ref(false);
const loading = ref(false);
const busy = ref(false);
const testing = ref(false);
const error = ref('');
const success = ref('');

const selected = computed(
  () => settings.value?.providers.find((item) => item.provider === selectedProvider.value),
);
const providerOptions = computed(
  () =>
    settings.value?.providers.map((item) => ({
      label: item.label,
      value: item.provider,
    })) ?? [],
);
const currentSummary = computed(() => {
  const current = settings.value;
  if (!current?.enabled) return '尚未启用个人 AI，保存配置后即可使用所选模型。';
  const active = current.providers.find((item) => item.provider === current.activeProvider);
  return (
    '当前使用：' +
    (current.activeProviderLabel ?? active?.label ?? 'AI 模型') +
    ' · ' +
    (active?.model ?? '')
  );
});

function selectProvider(value: string | number) {
  const provider = String(value) as PersonalAiProviderCode;
  const row = settings.value?.providers.find((item) => item.provider === provider);
  if (!row) return;
  selectedProvider.value = provider;
  model.value = row.model || row.models[0] || '';
  apiKey.value = '';
  temperature.value = row.temperature ?? 0.7;
  consentAccepted.value = !!row.consentConfirmed;
  revealKey.value = false;
  error.value = '';
  success.value = '';
}

async function loadSettings() {
  loading.value = true;
  error.value = '';
  success.value = '';
  try {
    settings.value = await aiApi.personalSettings();
    const initial =
      settings.value.activeProvider ||
      settings.value.providers.find((item) => item.configured)?.provider ||
      'deepseek';
    const row = settings.value.providers.find((item) => item.provider === initial);
    selectedProvider.value = initial;
    model.value = row?.model || row?.models[0] || 'deepseek-chat';
    apiKey.value = '';
    temperature.value = row?.temperature ?? 0.7;
    consentAccepted.value = !!row?.consentConfirmed;
    revealKey.value = false;
  } catch (cause) {
    error.value = toUserMessage(cause, 'AI 设置加载失败，请稍后重试');
  } finally {
    loading.value = false;
  }
}

async function testConnection() {
  if (busy.value || testing.value) return;
  if (!consentAccepted.value) {
    error.value = '请先阅读并确认第三方 AI 数据传输提示';
    return;
  }
  testing.value = true;
  error.value = '';
  success.value = '';
  try {
    const result = await aiApi.testPersonalProvider(selectedProvider.value, {
      model: model.value,
      apiKey: apiKey.value || undefined,
      temperature: temperature.value,
      consentAccepted: true,
    });
    if (!result.success) {
      error.value = result.message || '连接测试失败，请检查 API Key 和模型名称';
      return;
    }
    success.value = result.message || '连接测试成功';
    MessagePlugin.success(success.value);
  } catch (cause) {
    error.value = toUserMessage(cause, '连接测试失败，请检查 API Key 和模型名称');
  } finally {
    testing.value = false;
  }
}

async function saveAndEnable() {
  if (busy.value || loading.value || testing.value) return;
  if (!consentAccepted.value) {
    error.value = '请先阅读并确认第三方 AI 数据传输提示';
    return;
  }
  busy.value = true;
  error.value = '';
  success.value = '';
  try {
    settings.value = await aiApi.savePersonalProvider(selectedProvider.value, {
      model: model.value,
      apiKey: apiKey.value || undefined,
      temperature: temperature.value,
      consentAccepted: true,
    });
    apiKey.value = '';
    success.value = '配置已加密保存，并已设为当前账号默认模型';
    MessagePlugin.success(success.value);
    emit('saved');
  } catch (cause) {
    error.value = toUserMessage(cause, '保存失败，请检查配置后重试');
  } finally {
    busy.value = false;
  }
}

async function activate() {
  if (!selected.value?.configured || busy.value || testing.value) return;
  busy.value = true;
  error.value = '';
  success.value = '';
  try {
    settings.value = await aiApi.activatePersonalProvider(selectedProvider.value);
    success.value = '已切换当前账号默认模型';
    MessagePlugin.success(success.value);
    emit('saved');
  } catch (cause) {
    error.value = toUserMessage(cause, '切换模型失败，请重新确认配置');
  } finally {
    busy.value = false;
  }
}

async function disable() {
  if (busy.value || testing.value || !settings.value?.enabled) return;
  busy.value = true;
  error.value = '';
  success.value = '';
  try {
    settings.value = await aiApi.disablePersonalProviders();
    success.value = '个人 AI 已停用';
    MessagePlugin.success(success.value);
    emit('saved');
  } catch (cause) {
    error.value = toUserMessage(cause, '停用个人 AI 失败');
  } finally {
    busy.value = false;
  }
}

async function remove() {
  if (!selected.value?.configured || busy.value || testing.value) return;
  if (
    !window.confirm(
      '确定删除当前账号保存的 ' + selected.value.label + ' 配置吗？此操作不会影响其他账号。',
    )
  )
    return;
  busy.value = true;
  error.value = '';
  success.value = '';
  try {
    settings.value = await aiApi.removePersonalProvider(selectedProvider.value);
    apiKey.value = '';
    success.value = '服务商配置已删除';
    MessagePlugin.success(success.value);
    emit('saved');
  } catch (cause) {
    error.value = toUserMessage(cause, '删除配置失败');
  } finally {
    busy.value = false;
  }
}

function close() {
  emit('close');
}

function onWindowKeydown(event: KeyboardEvent) {
  if (props.open && event.key === 'Escape') close();
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      void loadSettings();
      window.addEventListener('keydown', onWindowKeydown);
    } else {
      window.removeEventListener('keydown', onWindowKeydown);
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => window.removeEventListener('keydown', onWindowKeydown));
</script>

<template>
  <Teleport to="body">
    <Transition name="ai-settings-drawer">
      <div
        v-if="props.open"
        class="ai-settings-drawer__backdrop"
        @click.self="close"
      >
        <aside
          class="ai-settings-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="AI 模型设置"
        >
          <header class="ai-settings-drawer__header">
            <strong>AI 设置</strong>
            <button
              class="ai-settings-drawer__close"
              type="button"
              aria-label="关闭 AI 设置"
              @click="close"
            >
              ×
            </button>
          </header>

          <div class="ai-settings-drawer__body" aria-live="polite">
            <div v-if="loading" class="ai-settings-drawer__loading">
              <t-loading size="large" text="正在读取当前账号的模型配置…" />
            </div>
            <template v-else-if="settings">
              <label class="ai-settings-drawer__field">
                <span>服务商</span>
                <t-select
                  :value="selectedProvider"
                  :options="providerOptions"
                  :disabled="busy || testing"
                  @change="selectProvider"
                />
              </label>

              <label class="ai-settings-drawer__field">
                <span>模型</span>
                <t-input
                  v-model="model"
                  :disabled="busy || testing"
                  :placeholder="selected?.models[0] || '请输入模型名称'"
                  :maxlength="191"
                />
                <small v-if="selected?.models.length">
                  可填写服务商已开通的模型标识，常用模型：{{ selected.models.join('、') }}
                </small>
              </label>

              <label class="ai-settings-drawer__field">
                <span>API Key</span>
                <div class="ai-settings-drawer__key">
                  <t-input
                    v-model="apiKey"
                    :type="revealKey ? 'text' : 'password'"
                    autocomplete="new-password"
                    spellcheck="false"
                    :disabled="busy || testing"
                    :placeholder="
                      selected?.configured
                        ? '已保存密钥，留空则保持不变'
                        : '请输入服务商提供的 API Key'
                    "
                  />
                  <button
                    type="button"
                    :disabled="busy || testing"
                    @click="revealKey = !revealKey"
                  >
                    {{ revealKey ? '隐藏' : '显示' }}
                  </button>
                </div>
                <small>密钥只提交给 DocCRM 后端并加密保存，不会回显到浏览器。</small>
              </label>

              <label class="ai-settings-drawer__field">
                <span>API 基础地址</span>
                <t-input :value="selected?.apiBase || ''" readonly />
                <small>使用系统为该服务商配置的官方地址。</small>
              </label>

              <label class="ai-settings-drawer__field ai-settings-drawer__temperature">
                <span>Temperature</span>
                <t-input-number
                  v-model="temperature"
                  :min="0"
                  :max="2"
                  :step="0.1"
                  :disabled="busy || testing"
                />
                <small>取值 0–2，数值越高，回答越灵活；建议使用 0.7。</small>
              </label>

              <div class="ai-settings-drawer__hint">
                <strong>{{ currentSummary }}</strong>
                <p>
                  {{
                    selected?.configured
                      ? '该服务商已有保存配置；API Key 留空将沿用已保存的密钥。'
                      : '首次配置需要填写该服务商的 API Key，并完成下方的数据传输确认。'
                  }}
                </p>
              </div>

              <label class="ai-settings-drawer__consent">
                <t-checkbox v-model="consentAccepted" :disabled="busy || testing">
                  我已了解：使用云端 AI 时，当前问题及我有权访问的相关业务资料片段可能发送给所选服务商处理。
                </t-checkbox>
              </label>

              <p v-if="error" class="ai-settings-drawer__message is-error">{{ error }}</p>
              <p v-else-if="success" class="ai-settings-drawer__message is-success">
                {{ success }}
              </p>

              <div class="ai-settings-drawer__manage">
                <button
                  v-if="selected?.configured && !selected.enabled"
                  type="button"
                  :disabled="busy || testing"
                  @click="activate"
                >
                  切换到此模型
                </button>
                <button
                  v-if="settings.enabled"
                  type="button"
                  :disabled="busy || testing"
                  @click="disable"
                >
                  停用个人 AI
                </button>
                <button
                  v-if="selected?.configured"
                  type="button"
                  class="is-danger"
                  :disabled="busy || testing"
                  @click="remove"
                >
                  删除当前配置
                </button>
              </div>
            </template>
            <div v-else class="ai-settings-drawer__load-error">
              <strong>暂时无法读取模型配置</strong>
              <p>请检查网络或登录状态，然后重新打开设置。</p>
              <t-button variant="outline" @click="loadSettings">重新加载</t-button>
            </div>
          </div>

          <footer class="ai-settings-drawer__footer">
            <t-button
              variant="outline"
              :loading="testing"
              :disabled="busy || loading || !consentAccepted"
              @click="testConnection"
            >
              测试连接
            </t-button>
            <span class="ai-settings-drawer__footer-spacer"></span>
            <t-button
              :loading="busy"
              :disabled="testing || loading || !consentAccepted"
              @click="saveAndEnable"
            >
              保存
            </t-button>
            <t-button variant="text" :disabled="busy" @click="close">关闭</t-button>
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.ai-settings-drawer__backdrop {
  position: fixed;
  inset: 0;
  z-index: 3500;
  display: flex;
  justify-content: flex-end;
  background: rgb(20 27 40 / 48%);
}
.ai-settings-drawer {
  display: flex;
  width: min(420px, 100vw);
  height: 100%;
  max-height: 100dvh;
  flex-direction: column;
  background: var(--td-bg-color-container);
  color: var(--td-text-color-primary);
  box-shadow: -12px 0 36px rgb(0 0 0 / 14%);
}
.ai-settings-drawer__header {
  display: flex;
  flex: none;
  min-height: 56px;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px;
  border-bottom: 1px solid var(--td-border-level-1-color);
}
.ai-settings-drawer__header strong {
  font-size: 16px;
  font-weight: 650;
}
.ai-settings-drawer__close {
  display: grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--td-text-color-placeholder);
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
}
.ai-settings-drawer__close:hover {
  background: var(--td-bg-color-secondarycontainer);
  color: var(--td-text-color-primary);
}
.ai-settings-drawer__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 16px;
  overscroll-behavior: contain;
}
.ai-settings-drawer__loading,
.ai-settings-drawer__load-error {
  display: grid;
  min-height: 220px;
  place-content: center;
  justify-items: center;
  gap: 10px;
  color: var(--td-text-color-secondary);
  text-align: center;
}
.ai-settings-drawer__load-error strong {
  color: var(--td-text-color-primary);
}
.ai-settings-drawer__load-error p {
  margin: 0;
  font-size: 12px;
}
.ai-settings-drawer__field {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-bottom: 18px;
  color: var(--td-text-color-primary);
  font-size: 13px;
  font-weight: 600;
}
.ai-settings-drawer__field > span {
  line-height: 1.3;
}
.ai-settings-drawer__field :deep(.t-input),
.ai-settings-drawer__field :deep(.t-input-number),
.ai-settings-drawer__field :deep(.t-select) {
  width: 100%;
}
.ai-settings-drawer__field small {
  color: var(--td-text-color-placeholder);
  font-size: 11px;
  font-weight: 400;
  line-height: 1.5;
}
.ai-settings-drawer__key {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ai-settings-drawer__key :deep(.t-input) {
  flex: 1;
  min-width: 0;
}
.ai-settings-drawer__key button {
  flex: none;
  min-width: 44px;
  min-height: 34px;
  border: 0;
  border-radius: 6px;
  background: var(--td-bg-color-secondarycontainer);
  color: var(--td-text-color-secondary);
  font-size: 12px;
  cursor: pointer;
}
.ai-settings-drawer__key button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.ai-settings-drawer__temperature :deep(.t-input-number) {
  width: 128px;
}
.ai-settings-drawer__hint {
  margin: 0 0 14px;
  padding: 11px 12px;
  border-radius: 7px;
  background: var(--crm-brand-soft);
  color: var(--td-text-color-secondary);
  font-size: 12px;
  line-height: 1.55;
}
.ai-settings-drawer__hint strong {
  color: var(--td-text-color-primary);
  font-weight: 600;
}
.ai-settings-drawer__hint p {
  margin: 5px 0 0;
}
.ai-settings-drawer__consent {
  display: block;
  margin: 0 0 14px;
  color: var(--td-text-color-secondary);
  font-size: 11px;
  line-height: 1.55;
}
.ai-settings-drawer__consent :deep(.t-checkbox) {
  align-items: flex-start;
  white-space: normal;
}
.ai-settings-drawer__message {
  margin: 0 0 12px;
  padding: 9px 10px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.5;
}
.ai-settings-drawer__message.is-error {
  background: var(--crm-error-soft);
  color: var(--td-error-color);
}
.ai-settings-drawer__message.is-success {
  background: var(--crm-success-soft);
  color: var(--td-success-color);
}
.ai-settings-drawer__manage {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
}
.ai-settings-drawer__manage button {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--td-brand-color);
  font-size: 12px;
  cursor: pointer;
}
.ai-settings-drawer__manage button.is-danger {
  color: var(--td-error-color);
}
.ai-settings-drawer__manage button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.ai-settings-drawer__footer {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--td-border-level-1-color);
  background: var(--td-bg-color-container);
}
.ai-settings-drawer__footer-spacer {
  flex: 1;
}
.ai-settings-drawer-enter-active,
.ai-settings-drawer-leave-active {
  transition: opacity 0.2s ease;
}
.ai-settings-drawer-enter-active .ai-settings-drawer,
.ai-settings-drawer-leave-active .ai-settings-drawer {
  transition: transform 0.24s ease;
}
.ai-settings-drawer-enter-from,
.ai-settings-drawer-leave-to {
  opacity: 0;
}
.ai-settings-drawer-enter-from .ai-settings-drawer,
.ai-settings-drawer-leave-to .ai-settings-drawer {
  transform: translateX(100%);
}
@media (max-width: 520px) {
  .ai-settings-drawer {
    width: 100vw;
  }
}
</style>
