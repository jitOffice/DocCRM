<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { MessagePlugin } from 'tdesign-vue-next';
import { toUserMessage } from '@/utils/user-message';
import {
  aiApi,
  type PersonalAiProvider,
  type PersonalAiProviderCode,
  type PersonalAiSettings,
} from '@/services/ai';

const router = useRouter();
const settings = ref<PersonalAiSettings | null>(null);
const selectedProvider = ref<PersonalAiProviderCode>('deepseek');
const loading = ref(false);
const busy = ref(false);
const testing = ref(false);
const error = ref('');
const success = ref('');
const draft = reactive({
  model: 'deepseek-chat',
  apiKey: '',
  temperature: 0.7,
  consentAccepted: false,
});

const selected = computed<PersonalAiProvider | undefined>(() =>
  settings.value?.providers.find((item) => item.provider === selectedProvider.value),
);
function chooseProvider(provider: PersonalAiProviderCode) {
  selectedProvider.value = provider;
  const row = settings.value?.providers.find((item) => item.provider === provider);
  draft.model = row?.model || row?.models[0] || '';
  draft.apiKey = '';
  draft.temperature = row?.temperature ?? 0.7;
  draft.consentAccepted = !!row?.consentConfirmed;
  error.value = '';
  success.value = '';
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    settings.value = await aiApi.personalSettings();
    const initial =
      settings.value.activeProvider ||
      settings.value.providers.find((item) => item.configured)?.provider ||
      'deepseek';
    chooseProvider(initial);
  } catch (cause) {
    error.value = toUserMessage(cause, '个人 AI 设置加载失败，请稍后重试');
  } finally {
    loading.value = false;
  }
}

async function testConnection() {
  if (busy.value || testing.value) return;
  if (!draft.consentAccepted) {
    error.value = '请先阅读并确认第三方 AI 数据传输提示';
    return;
  }
  testing.value = true;
  error.value = '';
  success.value = '';
  try {
    const result = await aiApi.testPersonalProvider(selectedProvider.value, {
      model: draft.model,
      apiKey: draft.apiKey || undefined,
      temperature: draft.temperature,
      consentAccepted: true,
    });
    success.value = result.message || '连接测试成功';
    MessagePlugin.success(success.value);
  } catch (cause) {
    error.value = toUserMessage(cause, '连接测试失败，请检查 API Key 和模型名称');
  } finally {
    testing.value = false;
  }
}

async function saveAndEnable() {
  if (busy.value || loading.value) return;
  if (!draft.consentAccepted) {
    error.value = '请先阅读并确认第三方 AI 数据传输提示';
    return;
  }
  busy.value = true;
  error.value = '';
  success.value = '';
  try {
    settings.value = await aiApi.savePersonalProvider(selectedProvider.value, {
      model: draft.model,
      apiKey: draft.apiKey || undefined,
      temperature: draft.temperature,
      consentAccepted: true,
    });
    draft.apiKey = '';
    success.value = '配置已加密保存，并已设为当前账号默认模型';
    MessagePlugin.success(success.value);
    await load();
  } catch (cause) {
    error.value = toUserMessage(cause, '保存失败，请检查配置后重试');
  } finally {
    busy.value = false;
  }
}

async function activate() {
  if (!selected.value?.configured || busy.value) return;
  busy.value = true;
  error.value = '';
  success.value = '';
  try {
    settings.value = await aiApi.activatePersonalProvider(selectedProvider.value);
    success.value = '已切换当前账号默认模型';
    MessagePlugin.success(success.value);
    await load();
  } catch (cause) {
    error.value = toUserMessage(cause, '切换模型失败，请重新确认配置');
  } finally {
    busy.value = false;
  }
}

async function disable() {
  if (busy.value || !settings.value?.enabled) return;
  busy.value = true;
  error.value = '';
  success.value = '';
  try {
    settings.value = await aiApi.disablePersonalProviders();
    success.value = '个人 AI 已停用';
    MessagePlugin.success(success.value);
    await load();
  } catch (cause) {
    error.value = toUserMessage(cause, '停用个人 AI 失败');
  } finally {
    busy.value = false;
  }
}

async function remove() {
  if (!selected.value?.configured || busy.value) return;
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
    success.value = '服务商配置已删除';
    draft.apiKey = '';
    MessagePlugin.success(success.value);
    await load();
  } catch (cause) {
    error.value = toUserMessage(cause, '删除配置失败');
  } finally {
    busy.value = false;
  }
}

onMounted(() => void load());
</script>

<template>
  <div class="doccrm-page personal-ai-page">
    <AppPageHeader
      title="个人 AI 设置"
      description="管理当前账号使用的模型服务商与 API 凭据。每个账号独立配置，密钥仅在服务端加密保存。"
    >
      <template #actions>
        <t-button variant="outline" @click="router.push({ name: 'ai-workspace' })"
          >返回 AI 工作台</t-button
        >
      </template>
    </AppPageHeader>

    <section class="personal-ai-hero">
      <div class="personal-ai-hero__copy">
        <span class="personal-ai-eyebrow">PERSONAL AI CONFIGURATION</span>
        <h2>让 AI 按你的业务方式工作</h2>
        <p>
          选择服务商、填写 API Key，并测试连接。配置完成后，AI 工作台会自动使用当前账号的默认模型。
        </p>
      </div>
      <div class="personal-ai-current">
        <span class="personal-ai-current__label">当前默认模型</span>
        <strong>{{ settings?.activeProviderLabel || '尚未配置' }}</strong>
        <span>{{ settings?.enabled ? '已启用，可在 AI 工作台使用' : '完成配置后即可启用' }}</span>
      </div>
    </section>

    <t-alert v-if="error" theme="error" :message="error" />
    <t-alert v-else-if="success" theme="success" :message="success" />

    <div v-if="loading" class="personal-ai-loading">
      <t-loading size="large" text="正在读取当前账号的模型配置…" />
    </div>

    <div v-else-if="settings" class="personal-ai-layout">
      <aside class="personal-ai-provider-panel">
        <div class="personal-ai-section-heading">
          <span>STEP 01 · 服务商</span>
          <h3>选择 AI 服务商</h3>
          <p>可以保存多家服务商配置，同一时间只启用一个默认模型。</p>
        </div>

        <button
          v-for="item in settings.providers"
          :key="item.provider"
          type="button"
          class="personal-ai-provider"
          :class="{
            'is-selected': selectedProvider === item.provider,
            'is-active': item.enabled,
          }"
          :disabled="busy || testing"
          @click="chooseProvider(item.provider)"
        >
          <div class="personal-ai-provider__top">
            <span class="personal-ai-provider__mark">{{
              item.provider === 'deepseek' ? 'DS' : item.provider === 'kimi' ? 'K' : 'Q'
            }}</span>
            <t-tag v-if="item.enabled" theme="success" variant="light">当前默认</t-tag>
            <t-tag v-else-if="item.configured" theme="primary" variant="light">已保存</t-tag>
            <t-tag v-else theme="default" variant="light">未配置</t-tag>
          </div>
          <strong>{{ item.label }}</strong>
          <span>{{ item.description }}</span>
          <small>支持：{{ item.models.join('、') }}</small>
        </button>

        <div class="personal-ai-security-note">
          <span class="personal-ai-security-note__icon">盾</span>
          <div>
            <strong>账号级安全隔离</strong>
            <p>API Key 经过服务端加密，不会在页面回显，也不会与其他账号共用。</p>
          </div>
        </div>
      </aside>

      <section class="personal-ai-config-panel">
        <template v-if="selected">
          <div class="personal-ai-section-heading personal-ai-config-heading">
            <div>
              <span>STEP 02 · 连接配置</span>
              <h3>{{ selected.label }} 配置</h3>
              <p>{{ selected.description }}。请使用服务商控制台签发的 API Key。</p>
            </div>
            <t-tag v-if="selected.enabled" theme="success" variant="light">正在使用</t-tag>
          </div>

          <t-form label-align="top" class="personal-ai-form">
            <div class="personal-ai-form-grid">
              <t-form-item label="模型名称" required>
                <t-input
                  v-model="draft.model"
                  :disabled="busy || testing"
                  :placeholder="selected.models[0]"
                  :maxlength="191"
                />
                <div class="personal-ai-help">
                  可填写服务商账号实际开通的模型标识。预设：{{ selected.models.join('、') }}
                </div>
              </t-form-item>

              <t-form-item label="API Key" :required="!selected.configured">
                <t-input
                  v-model="draft.apiKey"
                  type="password"
                  autocomplete="new-password"
                  :disabled="busy || testing"
                  :placeholder="
                    selected.configured
                      ? '已保存密钥；留空则沿用原密钥'
                      : '粘贴服务商提供的 API Key'
                  "
                />
                <div class="personal-ai-help">
                  密钥只提交给 DocCRM 后端，加密保存后不会再次返回浏览器。
                </div>
              </t-form-item>

              <t-form-item label="API 基础地址">
                <t-input :model-value="selected.apiBase" readonly />
                <div class="personal-ai-help">
                  使用服务商官方 HTTPS 地址，避免自定义地址带来的服务器请求风险。
                </div>
              </t-form-item>

              <t-form-item label="Temperature">
                <t-input-number
                  v-model="draft.temperature"
                  :min="0"
                  :max="2"
                  :step="0.1"
                  :disabled="busy || testing"
                />
                <div class="personal-ai-help">控制回答随机度，范围 0–2，默认 0.7。</div>
              </t-form-item>
            </div>

            <div class="personal-ai-consent">
              <div class="personal-ai-consent__title">第三方数据传输确认</div>
              <p>
                使用云端 AI 时，当前问题以及 DocCRM
                根据你的权限检索出的相关客户、合同、交付、工单或文档片段，可能发送给所选服务商处理。请确认你有权传输这些资料，并遵守服务商的数据处理政策。
              </p>
              <t-checkbox v-model="draft.consentAccepted" :disabled="busy || testing">
                我已阅读并同意上述第三方数据传输说明
              </t-checkbox>
            </div>
          </t-form>

          <div class="personal-ai-actions">
            <t-button
              variant="outline"
              :loading="testing"
              :disabled="busy || loading || !draft.consentAccepted"
              @click="testConnection"
              >测试连接</t-button
            >
            <t-button
              :loading="busy"
              :disabled="testing || loading || !draft.consentAccepted"
              @click="saveAndEnable"
              >保存并设为默认</t-button
            >
            <t-button
              v-if="selected.configured && !selected.enabled"
              variant="outline"
              :disabled="busy || testing"
              @click="activate"
              >切换到此模型</t-button
            >
            <t-button
              v-if="settings.enabled"
              variant="outline"
              theme="warning"
              :disabled="busy || testing"
              @click="disable"
              >停用个人 AI</t-button
            >
            <t-button
              v-if="selected.configured"
              variant="text"
              theme="danger"
              :disabled="busy || testing"
              @click="remove"
              >删除配置</t-button
            >
          </div>
        </template>

        <div v-else class="personal-ai-no-selection">
          <strong>请选择左侧服务商</strong>
          <p>选择 DeepSeek、Kimi 或通义千问后，即可填写模型连接信息。</p>
        </div>
      </section>
    </div>

    <div v-else class="personal-ai-load-error">
      <strong>暂时无法读取模型配置</strong>
      <p>请检查网络或登录状态，然后重新加载。</p>
      <t-button variant="outline" @click="load">重新加载</t-button>
    </div>
  </div>
</template>

<style scoped>
.personal-ai-page {
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 100%;
  max-width: 1440px;
  margin: 0 auto;
}
.personal-ai-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 28px;
  min-height: 156px;
  padding: 26px 30px;
  border: 1px solid color-mix(in srgb, var(--td-brand-color) 18%, var(--td-border-level-1-color));
  border-radius: 16px;
  background:
    radial-gradient(
      circle at 88% 10%,
      color-mix(in srgb, var(--td-brand-color) 13%, transparent),
      transparent 34%
    ),
    linear-gradient(
      115deg,
      color-mix(in srgb, var(--td-brand-color) 7%, var(--td-bg-color-container)),
      var(--td-bg-color-container) 72%
    );
}
.personal-ai-hero__copy {
  min-width: 0;
}
.personal-ai-eyebrow {
  color: var(--td-brand-color);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
}
.personal-ai-hero h2 {
  margin: 9px 0 7px;
  color: var(--td-text-color-primary);
  font-size: clamp(20px, 2.2vw, 26px);
  font-weight: 700;
}
.personal-ai-hero p {
  max-width: 680px;
  margin: 0;
  color: var(--td-text-color-secondary);
  font-size: 13px;
  line-height: 1.8;
}
.personal-ai-current {
  display: flex;
  flex: 0 0 230px;
  flex-direction: column;
  gap: 7px;
  padding: 17px 19px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 12px;
  background: color-mix(in srgb, var(--td-bg-color-container) 90%, transparent);
}
.personal-ai-current__label {
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.personal-ai-current strong {
  color: var(--td-text-color-primary);
  font-size: 18px;
}
.personal-ai-current > span:last-child {
  color: var(--td-text-color-secondary);
  font-size: 11px;
}
.personal-ai-layout {
  display: grid;
  grid-template-columns: minmax(260px, 320px) minmax(0, 1fr);
  align-items: start;
  gap: 18px;
}
.personal-ai-provider-panel,
.personal-ai-config-panel {
  min-width: 0;
  padding: 22px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 14px;
  background: var(--td-bg-color-container);
  box-shadow: 0 4px 18px rgba(22, 49, 86, 0.035);
}
.personal-ai-section-heading {
  margin-bottom: 16px;
}
.personal-ai-section-heading > span {
  color: var(--td-brand-color);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
}
.personal-ai-section-heading h3 {
  margin: 7px 0 5px;
  color: var(--td-text-color-primary);
  font-size: 17px;
}
.personal-ai-section-heading p {
  margin: 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
  line-height: 1.7;
}
.personal-ai-provider {
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  margin-top: 10px;
  padding: 15px;
  border: 1px solid var(--td-border-level-2-color);
  border-radius: 12px;
  background: var(--td-bg-color-container);
  color: var(--td-text-color-primary);
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    transform 0.18s ease;
}
.personal-ai-provider:hover {
  border-color: var(--td-brand-color);
  transform: translateY(-1px);
}
.personal-ai-provider.is-selected {
  border-color: var(--td-brand-color);
  background: color-mix(in srgb, var(--td-brand-color) 4%, var(--td-bg-color-container));
  box-shadow: 0 0 0 2px var(--td-brand-color-focus);
}
.personal-ai-provider__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.personal-ai-provider__mark {
  display: inline-grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border-radius: 10px;
  background: color-mix(in srgb, var(--td-brand-color) 10%, var(--td-bg-color-container));
  color: var(--td-brand-color);
  font-size: 13px;
  font-weight: 800;
}
.personal-ai-provider > strong {
  font-size: 15px;
}
.personal-ai-provider > span:not(.personal-ai-provider__mark) {
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.personal-ai-provider > small {
  color: var(--td-text-color-placeholder);
  font-size: 11px;
}
.personal-ai-security-note {
  display: flex;
  gap: 11px;
  margin-top: 16px;
  padding: 14px;
  border-radius: 10px;
  background: var(--crm-neutral-soft);
}
.personal-ai-security-note__icon {
  display: grid;
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  place-items: center;
  border-radius: 8px;
  background: var(--crm-brand-soft);
  color: var(--td-brand-color);
  font-size: 12px;
  font-weight: 700;
}
.personal-ai-security-note strong {
  font-size: 12px;
}
.personal-ai-security-note p {
  margin: 4px 0 0;
  color: var(--td-text-color-secondary);
  font-size: 11px;
  line-height: 1.65;
}
.personal-ai-config-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 20px;
}
.personal-ai-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 18px;
  row-gap: 4px;
}
.personal-ai-form :deep(.t-form__item) {
  min-width: 0;
}
.personal-ai-form :deep(.t-input),
.personal-ai-form :deep(.t-input-number) {
  width: 100%;
}
.personal-ai-help {
  margin-top: 5px;
  color: var(--td-text-color-secondary);
  font-size: 11px;
  line-height: 1.6;
}
.personal-ai-consent {
  margin-top: 7px;
  padding: 16px;
  border: 1px solid color-mix(in srgb, var(--td-warning-color) 24%, var(--td-border-level-1-color));
  border-radius: 11px;
  background: color-mix(in srgb, var(--td-warning-color) 6%, var(--td-bg-color-container));
}
.personal-ai-consent__title {
  margin-bottom: 6px;
  color: var(--td-text-color-primary);
  font-size: 13px;
  font-weight: 700;
}
.personal-ai-consent p {
  margin: 0 0 11px;
  color: var(--td-text-color-secondary);
  font-size: 12px;
  line-height: 1.75;
}
.personal-ai-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
  margin-top: 20px;
  padding-top: 17px;
  border-top: 1px solid var(--td-border-level-1-color);
}
.personal-ai-no-selection,
.personal-ai-load-error,
.personal-ai-loading {
  display: grid;
  min-height: 220px;
  place-content: center;
  justify-items: center;
  gap: 10px;
  color: var(--td-text-color-secondary);
  text-align: center;
}
.personal-ai-no-selection strong,
.personal-ai-load-error strong {
  color: var(--td-text-color-primary);
  font-size: 15px;
}
.personal-ai-no-selection p,
.personal-ai-load-error p {
  margin: 0;
  font-size: 12px;
}
@media (max-width: 980px) {
  .personal-ai-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .personal-ai-provider-panel {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }
  .personal-ai-section-heading {
    grid-column: 1 / -1;
  }
  .personal-ai-provider {
    margin-top: 0;
  }
  .personal-ai-security-note {
    grid-column: 1 / -1;
  }
}
@media (max-width: 640px) {
  .personal-ai-hero {
    align-items: stretch;
    flex-direction: column;
    padding: 20px;
  }
  .personal-ai-current {
    flex-basis: auto;
  }
  .personal-ai-provider-panel,
  .personal-ai-config-panel {
    padding: 16px;
  }
  .personal-ai-provider-panel {
    grid-template-columns: minmax(0, 1fr);
  }
  .personal-ai-section-heading {
    grid-column: auto;
  }
  .personal-ai-form-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .personal-ai-actions :deep(.t-button) {
    flex: 1 1 auto;
  }
}

.personal-ai-provider-panel,
.personal-ai-config-panel {
  border-radius: var(--crm-radius);
  box-shadow: var(--crm-shadow);
}
.personal-ai-current {
  box-shadow: var(--crm-shadow);
}
.personal-ai-provider:hover {
  transform: none;
  box-shadow: var(--crm-shadow);
}
</style>
