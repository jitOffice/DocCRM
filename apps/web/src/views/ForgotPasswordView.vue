<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref } from 'vue';
import { LockOnIcon, MailIcon } from 'tdesign-icons-vue-next';
import AuthBrandPanel from '@/components/auth/AuthBrandPanel.vue';
import { authApi } from '@/services/auth';
import { isValidEmailAddress } from '@/utils/email-validation';
import { toUserMessage } from '@/utils/user-message';
import { ApiError } from '@/services/http';

const step = ref(1);
const form = reactive({ email: '', code: '', password: '', confirmation: '' });
const busy = ref(false);
const error = ref('');
const notice = ref('');
const touchedEmail = ref(false);
const verifiedEmail = ref('');
const locked = ref(false);
const countdown = ref(0);
const tokenExpired = ref(false);
let resetToken = '';
let tokenDeadline = 0;
let resendDeadline = 0;
let feedbackTimer: number | undefined;

function clearFeedback(): void {
  if (feedbackTimer !== undefined) {
    window.clearTimeout(feedbackTimer);
    feedbackTimer = undefined;
  }
  notice.value = '';
  error.value = '';
}

function showNotice(message: string): void {
  clearFeedback();
  notice.value = message;
  feedbackTimer = window.setTimeout(() => {
    notice.value = '';
    feedbackTimer = undefined;
  }, 4000);
}

function showError(message: string): void {
  clearFeedback();
  error.value = message;
  feedbackTimer = window.setTimeout(() => {
    error.value = '';
    feedbackTimer = undefined;
  }, 4000);
}

const email = computed(() => form.email.trim().toLowerCase());
const emailError = computed(() =>
  touchedEmail.value && (!isValidEmailAddress(email.value) || email.value.length > 191)
    ? '请输入有效的邮箱地址'
    : '',
);
const passwordError = computed(() =>
  form.password && ([...form.password].length < 12 || [...form.password].length > 128)
    ? '密码长度须为 12–128 位'
    : '',
);
const confirmationError = computed(() =>
  form.confirmation && form.password !== form.confirmation ? '两次输入的密码不一致' : '',
);
const timer = window.setInterval(() => {
  countdown.value = Math.max(0, Math.ceil((resendDeadline - Date.now()) / 1000));
  if (resetToken && Date.now() >= tokenDeadline) {
    resetToken = '';
    tokenExpired.value = true;
    form.password = '';
    form.confirmation = '';
    showError('重置凭证已过期，请重新获取验证码');
  }
}, 250);
onBeforeUnmount(() => {
  window.clearInterval(timer);
  if (feedbackTimer !== undefined) window.clearTimeout(feedbackTimer);
  resetToken = '';
  form.password = '';
  form.confirmation = '';
});

async function sendCode(): Promise<void> {
  if (busy.value || countdown.value > 0) return;
  touchedEmail.value = true;
  if (emailError.value) return;
  busy.value = true;
  clearFeedback();
  try {
    const response = await authApi.requestPasswordReset(email.value);
    verifiedEmail.value = email.value;
    showNotice(response.message);
    form.code = '';
    locked.value = false;
    countdown.value = response.resendAfterSeconds;
    resendDeadline = Date.now() + response.resendAfterSeconds * 1000;
    step.value = 2;
  } catch (e) {
    showError(toUserMessage(e, '验证码申请失败，请稍后重试'));
    if (e instanceof ApiError && e.status === 429) {
      countdown.value = 60;
      resendDeadline = Date.now() + 60_000;
    }
  } finally {
    busy.value = false;
  }
}
async function verifyCode(): Promise<void> {
  if (busy.value || locked.value) return;
  clearFeedback();
  if (!/^\d{6}$/.test(form.code)) {
    showError('请输入 6 位邮箱验证码');
    return;
  }
  busy.value = true;
  try {
    const response = await authApi.verifyPasswordReset(verifiedEmail.value, form.code);
    resetToken = response.resetToken;
    tokenDeadline = Date.now() + response.expiresInSeconds * 1000;
    tokenExpired.value = false;
    form.code = '';
    step.value = 3;
  } catch (e) {
    showError(toUserMessage(e, '验证码验证失败，请稍后重试'));
    if (/错误次数过多|已过期|已使用/.test(error.value)) locked.value = true;
  } finally {
    busy.value = false;
  }
}
async function confirmReset(): Promise<void> {
  if (busy.value) return;
  clearFeedback();
  if (!resetToken || Date.now() >= tokenDeadline) {
    tokenExpired.value = true;
    showError('重置凭证已过期，请重新获取验证码');
    return;
  }
  if (!form.password) {
    showError('请输入新密码');
    return;
  }
  if (passwordError.value) {
    showError(passwordError.value);
    return;
  }
  if (!form.confirmation || form.password !== form.confirmation) {
    showError('两次输入的密码不一致');
    return;
  }
  busy.value = true;
  try {
    await authApi.confirmPasswordReset(resetToken, form.password);
    resetToken = '';
    form.password = '';
    form.confirmation = '';
    step.value = 4;
  } catch (e) {
    showError(toUserMessage(e, '密码重置失败，请稍后重试'));
    if (/重置凭证|密码已更新/.test(error.value)) {
      resetToken = '';
      tokenExpired.value = true;
    }
  } finally {
    busy.value = false;
  }
}
function restart(): void {
  step.value = 1;
  resetToken = '';
  tokenExpired.value = false;
  form.password = '';
  form.confirmation = '';
  form.code = '';
  clearFeedback();
}
</script>

<template>
  <div class="reset-page">
    <AuthBrandPanel variant="login" />
    <section class="reset-panel">
      <t-card class="reset-card" :bordered="false">
        <template v-if="step < 4">
          <div class="reset-card__header">
            <h2>{{ ['找回密码', '验证邮箱', '设置新密码'][step - 1] }}</h2>
          </div>
          <t-alert v-if="notice" theme="success" :message="notice" class="reset-alert" />
          <t-alert v-if="error" theme="error" :message="error" class="reset-alert" role="alert" />
          <form v-if="step === 1" class="reset-form" @submit.prevent="sendCode">
            <label class="reset-field">
              <span class="reset-label">邮箱地址</span>
              <t-input
                v-model="form.email"
                aria-label="邮箱地址"
                name="reset-email"
                autocomplete="email"
                placeholder="请输入邮箱地址"
                size="large"
                :maxlength="191"
                :status="emailError ? 'error' : undefined"
                @change="touchedEmail = true"
              >
                <template #prefix-icon><MailIcon /></template>
              </t-input>
              <p v-if="emailError" class="field-error" role="alert">{{ emailError }}</p>
            </label>
            <t-button
              type="submit"
              theme="primary"
              size="large"
              block
              :loading="busy"
              :disabled="countdown > 0"
              >{{ countdown > 0 ? countdown + ' 秒后重发' : '发送验证码' }}</t-button
            >
          </form>
          <form v-else-if="step === 2" class="reset-form" @submit.prevent="verifyCode">
            <label class="reset-field">
              <span class="reset-label">邮箱验证码</span>
              <t-input
                v-model="form.code"
                aria-label="邮箱验证码"
                name="reset-code"
                placeholder="请输入 6 位邮箱验证码"
                type="tel"
                autocomplete="one-time-code"
                :maxlength="6"
                size="large"
                :disabled="locked"
              />
            </label>
            <div class="reset-resend">
              <span
                v-if="countdown > 0"
                class="reset-countdown"
                data-testid="resend-countdown"
                role="status"
                aria-live="polite"
              >
                {{ countdown }} 秒后重发
              </span>
              <t-button
                v-else
                variant="text"
                theme="primary"
                :disabled="busy"
                data-testid="resend-code"
                @click="sendCode"
                >重新发送验证码</t-button
              >
              <t-button variant="text" :disabled="busy" @click="restart">更换邮箱</t-button>
            </div>
            <t-button
              type="submit"
              theme="primary"
              size="large"
              block
              :loading="busy"
              :disabled="locked"
              >验证邮箱</t-button
            >
          </form>
          <form v-else class="reset-form" @submit.prevent="confirmReset">
            <label class="reset-field">
              <span class="reset-label">新密码</span>
              <t-input
                v-model="form.password"
                type="password"
                aria-label="新密码"
                name="reset-password"
                autocomplete="new-password"
                placeholder="新密码（12–128 位）"
                size="large"
              >
                <template #prefix-icon><LockOnIcon /></template>
              </t-input>
              <p v-if="passwordError" class="field-error" role="alert">{{ passwordError }}</p>
            </label>
            <label class="reset-field">
              <span class="reset-label">确认新密码</span>
              <t-input
                v-model="form.confirmation"
                type="password"
                aria-label="确认新密码"
                name="reset-confirmation"
                autocomplete="new-password"
                placeholder="请再次输入新密码"
                size="large"
              >
                <template #prefix-icon><LockOnIcon /></template>
              </t-input>
              <p v-if="confirmationError" class="field-error" role="alert">
                {{ confirmationError }}
              </p>
            </label>
            <t-button v-if="tokenExpired" theme="primary" size="large" block @click="restart"
              >重新获取验证码</t-button
            >
            <t-button v-else type="submit" theme="primary" size="large" block :loading="busy"
              >确认重置密码</t-button
            >
          </form>
        </template>
        <div v-else class="reset-success" role="status">
          <div class="reset-success__icon" aria-hidden="true">✓</div>
          <h2>密码重置成功</h2>
          <p>密码重置成功，请使用新密码登录。</p>
          <router-link to="/login"
            ><t-button theme="primary" size="large" block>返回登录</t-button></router-link
          >
        </div>
        <p v-if="step < 4" class="reset-login"><router-link to="/login">返回登录</router-link></p>
      </t-card>
    </section>
  </div>
</template>

<style scoped>
.reset-page {
  display: grid;
  grid-template-columns: minmax(480px, 1fr) minmax(460px, 560px);
  min-height: 100vh;
  background: var(--td-bg-color-page);
}
.reset-panel {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48px;
  background: var(--td-bg-color-container);
}
.reset-card {
  width: 100%;
  max-width: 420px;
  min-width: 0;
  box-shadow: none;
}
.reset-card__header h2,
.reset-success h2 {
  margin: 0;
  font-size: var(--crm-font-number);
  font-weight: 780;
  line-height: 1.22;
}
.reset-card__header {
  margin-bottom: 28px;
}
.reset-label {
  display: block;
  margin-bottom: 8px;
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-secondary);
}
.reset-field {
  display: block;
  margin-bottom: 24px;
}
.reset-alert {
  margin-bottom: 20px;
}
.field-error {
  margin: 6px 0 0;
  color: var(--td-error-color);
  font-size: var(--crm-font-caption);
}
.reset-resend {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: -12px 0 20px;
}
.reset-countdown {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 0 8px;
  color: #7b8798;
  font-size: var(--crm-font-caption);
  line-height: 1.5;
  cursor: default;
  user-select: none;
}
.reset-login {
  margin: 24px 0 0;
  font-size: var(--crm-font-caption);
}
.reset-login a {
  color: #1769e0;
  text-decoration: none;
}
.reset-login a:hover {
  color: #1256bb;
}
.reset-success {
  padding: 32px 8px;
  text-align: center;
}
.reset-success p {
  margin: 16px 0 28px;
  color: var(--td-text-color-secondary);
  font-size: 14px;
  line-height: 1.9;
}
.reset-success a {
  text-decoration: none;
}
.reset-success__icon {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  margin: 0 auto 18px;
  border-radius: 50%;
  background: var(--td-success-color-light);
  color: var(--td-success-color);
  font-size: 30px;
  font-weight: 700;
}
@media (max-width: 1280px) {
  .reset-page {
    grid-template-columns: minmax(420px, 1fr) minmax(420px, 520px);
  }
}
@media (max-width: 900px) {
  .reset-page {
    grid-template-columns: minmax(0, 1fr);
    min-height: 100dvh;
  }
  .reset-panel {
    padding: 32px 20px;
    align-items: flex-start;
  }
  .reset-card :deep(.t-card__body) {
    padding: 8px 0;
  }
  .reset-card__header h2,
  .reset-success h2 {
    font-size: var(--crm-font-title);
  }
}
</style>
