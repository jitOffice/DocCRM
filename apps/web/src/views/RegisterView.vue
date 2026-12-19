<script setup lang="ts">
import FingerprintJS from '@fingerprintjs/fingerprintjs';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { LockOnIcon, MailIcon } from 'tdesign-icons-vue-next';
import { type FormRules, type SubmitContext } from 'tdesign-vue-next';
import type { RegisterRequest, RegistrationAccountState } from '@doccrm/shared';
import { authApi } from '@/services/auth';
import { toUserMessage } from '@/utils/user-message';
import { isValidEmailAddress } from '@/utils/email-validation';
import AuthBrandPanel from '@/components/auth/AuthBrandPanel.vue';

const router = useRouter();
const submitting = ref(false);
const fingerprintLoading = ref(true);
const fingerprintError = ref(false);
const fingerprint = ref('');
const errorMessage = ref('');
const submitted = ref(false);
const inviteDialogVisible = ref(false);
const qrImageLoaded = ref(false);
const qrImageError = ref(false);
const sendingVerificationCode = ref(false);
const verificationCountdown = ref(0);
const verificationEmail = ref('');
const verificationMessage = ref('');
const accountState = ref<RegistrationAccountState | 'UNKNOWN'>('UNKNOWN');
const accountStateMessage = ref('');
const prechecking = ref(false);
const resubmitted = ref(false);
let verificationCountdownTimer: number | undefined;
const inviteAnchorRef = ref<HTMLElement | null>(null);
const inviteCardRef = ref<HTMLElement | null>(null);
const REPLY_KEYWORD = 'DocCRM';

const formData = reactive({
  email: '',
  verificationCode: '',
  password: '',
  invitationCode: new URLSearchParams(window.location.hash.slice(1)).get('invite') ?? '',
});

const currentEmail = computed(() => formData.email.trim().toLowerCase());
const resendCountdownActive = computed(
  () => verificationCountdown.value > 0 && verificationEmail.value === currentEmail.value,
);
const accountStateNotice = computed(() =>
  accountState.value === 'UNKNOWN' || accountState.value === 'NEW'
    ? ''
    : accountStateMessage.value,
);
const accountStateTheme = computed(() =>
  accountState.value === 'PENDING' || accountState.value === 'REJECTED' ? 'warning' : 'info',
);
const blocksSubmit = computed(() =>
  ['PENDING', 'APPROVED', 'UNAVAILABLE'].includes(accountState.value),
);
const submitButtonText = computed(() =>
  accountState.value === 'REJECTED' ? '重新提交审核' : '立即注册',
);

watch(currentEmail, (email) => {
  if (verificationEmail.value && email !== verificationEmail.value) {
    verificationMessage.value = '邮箱已更改，请重新获取验证码';
    formData.verificationCode = '';
  }
  accountState.value = 'UNKNOWN';
  accountStateMessage.value = '';
  resubmitted.value = false;
});

const rules: FormRules = {
  email: [
    { required: true, message: '请输入企业邮箱', type: 'error', trigger: 'all' },
    {
      validator: (value: unknown) =>
        isValidEmailAddress(value)
          ? { result: true, message: '' }
          : { result: false, message: '请输入有效的邮箱地址', type: 'error' },
      message: '请输入有效的邮箱地址',
      type: 'error',
      trigger: 'all',
    },
  ],
  verificationCode: [
    { required: true, message: '请输入邮箱验证码', type: 'error' },
    {
      pattern: /^\d{6}$/,
      message: '请输入 6 位邮箱验证码',
      type: 'error',
    },
  ],
  password: [
    { required: true, message: '请设置登录密码', type: 'error' },
    { min: 12, max: 128, message: '密码长度须为 12–128 位', type: 'error' },
  ],
  invitationCode: [
    { required: true, message: '请输入企业邀请码', type: 'error' },
    { max: 64, message: '邀请码长度不能超过 64 个字符', type: 'error' },
  ],
};

function closeInviteHelp(): void {
  inviteDialogVisible.value = false;
}

function toggleInviteHelp(): void {
  if (inviteDialogVisible.value) {
    closeInviteHelp();
    return;
  }

  qrImageLoaded.value = false;
  qrImageError.value = false;
  inviteDialogVisible.value = true;
  nextTick(adjustInviteCardPosition);
}

function adjustInviteCardPosition(): void {
  const card = inviteCardRef.value;
  if (!card) return;

  card.style.removeProperty('--card-right-offset');
  const cardRect = card.getBoundingClientRect();
  if (cardRect.right > window.innerWidth - 8) {
    card.style.setProperty('--card-right-offset', `${cardRect.right - (window.innerWidth - 8)}px`);
  }

  const adjustedRect = card.getBoundingClientRect();
  if (adjustedRect.left < 8) {
    card.style.setProperty('--card-right-offset', `${cardRect.width + (cardRect.left - 8)}px`);
  }
}

function handleDocumentClick(event: MouseEvent): void {
  if (!inviteDialogVisible.value) return;
  const target = event.target;
  if (!(target instanceof Node)) return;
  if (inviteAnchorRef.value?.contains(target) || inviteCardRef.value?.contains(target)) return;
  closeInviteHelp();
}

function onQrImageLoad(): void {
  qrImageLoaded.value = true;
  qrImageError.value = false;
}

function onQrImageError(): void {
  qrImageError.value = true;
  qrImageLoaded.value = false;
}

onMounted(async () => {
  document.addEventListener('click', handleDocumentClick, true);
  window.addEventListener('resize', adjustInviteCardPosition);
  try {
    const agent = await FingerprintJS.load();
    const result = await agent.get();
    if (!/^[a-f0-9]{32}$/i.test(result.visitorId)) {
      throw new Error('浏览器设备标识格式无效');
    }
    fingerprint.value = result.visitorId;
  } catch {
    fingerprintError.value = true;
  } finally {
    fingerprintLoading.value = false;
  }
});

onBeforeUnmount(() => {
  document.removeEventListener('click', handleDocumentClick, true);
  window.removeEventListener('resize', adjustInviteCardPosition);
  if (verificationCountdownTimer !== undefined) {
    window.clearInterval(verificationCountdownTimer);
  }
});

async function sendEmailVerificationCode(): Promise<void> {
  if (!isValidEmailAddress(currentEmail.value)) {
    errorMessage.value = '请先输入正确的企业邮箱';
    return;
  }
  if (sendingVerificationCode.value || resendCountdownActive.value) return;

  sendingVerificationCode.value = true;
  errorMessage.value = '';
  verificationMessage.value = '';

  try {
    const result = await authApi.sendEmailVerificationCode(currentEmail.value);
    verificationEmail.value = currentEmail.value;
    verificationCountdown.value = result.resendAfterSeconds;
    verificationMessage.value = `验证码已发送至 ${currentEmail.value}，10 分钟内有效，请查收邮箱。`;

    if (verificationCountdownTimer !== undefined) {
      window.clearInterval(verificationCountdownTimer);
    }
    verificationCountdownTimer = window.setInterval(() => {
      if (verificationCountdown.value <= 1) {
        verificationCountdown.value = 0;
        if (verificationCountdownTimer !== undefined) {
          window.clearInterval(verificationCountdownTimer);
          verificationCountdownTimer = undefined;
        }
        return;
      }
      verificationCountdown.value -= 1;
    }, 1000);
  } catch (error) {
    errorMessage.value = toUserMessage(error, '验证码发送失败，请稍后重试');
  } finally {
    sendingVerificationCode.value = false;
  }
}

function canPrecheck(): boolean {
  return (
    isValidEmailAddress(currentEmail.value) &&
    /^\d{6}$/.test(formData.verificationCode.trim()) &&
    formData.invitationCode.trim().length > 0
  );
}

async function runPrecheck(
  silent = true,
): Promise<{ ok: boolean; state: RegistrationAccountState | 'UNKNOWN' }> {
  if (!canPrecheck()) return { ok: false, state: 'UNKNOWN' };
  if (prechecking.value) return { ok: false, state: accountState.value };

  prechecking.value = true;
  try {
    const result = await authApi.precheckRegistration({
      email: currentEmail.value,
      verificationCode: formData.verificationCode.trim(),
      invitationCode: formData.invitationCode.trim(),
    });
    accountState.value = result.state;
    accountStateMessage.value = result.message;
    return { ok: true, state: result.state };
  } catch (error) {
    if (!silent) {
      errorMessage.value = toUserMessage(error, '注册状态检查未完成，请稍后重试');
    }
    return { ok: false, state: 'UNKNOWN' };
  } finally {
    prechecking.value = false;
  }
}

function handlePrecheckBlur(): void {
  void runPrecheck(true);
}

async function handleSubmit(context: SubmitContext): Promise<void> {
  if (context.validateResult !== true || submitting.value || submitted.value || prechecking.value) {
    return;
  }

  if (!isValidEmailAddress(formData.email)) {
    errorMessage.value = '请输入有效的邮箱地址';
    return;
  }

  if (!verificationEmail.value || verificationEmail.value !== currentEmail.value) {
    errorMessage.value = '请先获取当前邮箱的验证码';
    return;
  }

  if (!fingerprint.value) {
    errorMessage.value = '浏览器设备校验暂不可用，请刷新页面后重试。';
    return;
  }

  errorMessage.value = '';

  if (accountState.value === 'UNKNOWN' || accountState.value === 'NEW') {
    const precheck = await runPrecheck(false);
    if (!precheck.ok) return;
    if (precheck.state !== 'NEW' && precheck.state !== 'REJECTED') return;
  }

  if (blocksSubmit.value) return;

  submitting.value = true;

  const payload: RegisterRequest = {
    email: currentEmail.value,
    password: formData.password,
    verificationCode: formData.verificationCode.trim(),
    invitationCode: formData.invitationCode.trim(),
    fingerprint: fingerprint.value,
  };

  try {
    const result = await authApi.register(payload);
    resubmitted.value = Boolean(result.resubmitted);
    submitted.value = result.registered && result.pendingApproval;
  } catch (error) {
    const message = toUserMessage(error, '注册申请提交失败，请稍后重试');
    if (message.includes('正在审核中')) {
      accountState.value = 'PENDING';
      accountStateMessage.value = message;
    } else if (message.includes('已注册，请直接登录')) {
      accountState.value = 'APPROVED';
      accountStateMessage.value = message;
    } else if (message.includes('此前审核未通过')) {
      accountState.value = 'REJECTED';
      accountStateMessage.value = message;
    } else if (message.includes('暂不可用于注册')) {
      accountState.value = 'UNAVAILABLE';
      accountStateMessage.value = message;
    } else {
      errorMessage.value = message;
    }
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="register-page">
    <AuthBrandPanel variant="register" />

    <section class="register-panel">
      <t-card class="register-card" :bordered="false">
        <template v-if="!submitted">
          <div class="register-card__header">
            <h2>注册账号</h2>
            <p>填写信息并提交注册申请</p>
          </div>

          <t-alert
            v-if="errorMessage"
            theme="error"
            :message="errorMessage"
            class="register-alert"
          />

          <t-alert
            v-if="accountStateNotice"
            :theme="accountStateTheme"
            :message="accountStateNotice"
            class="register-alert"
          />

          <t-form
            :data="formData"
            :rules="rules"
            label-width="0"
            :show-error-message="true"
            @submit="handleSubmit"
          >
            <t-form-item name="email">
              <div class="register-email-row">
                <t-input
                  v-model="formData.email"
                  size="large"
                  placeholder="请输入企业邮箱"
                  aria-label="企业邮箱"
                  autocomplete="email"
                  clearable
                >
                  <template #prefix-icon><MailIcon /></template>
                </t-input>
                <t-button
                  theme="default"
                  size="large"
                  class="register-code-trigger"
                  data-testid="send-email-verification-code"
                  :loading="sendingVerificationCode"
                  :disabled="sendingVerificationCode || resendCountdownActive"
                  @click="sendEmailVerificationCode"
                >
                  {{ resendCountdownActive ? `${verificationCountdown} 秒后重发` : '发送验证码' }}
                </t-button>
              </div>
            </t-form-item>

            <p v-if="verificationMessage" class="register-verification-hint">
              {{ verificationMessage }}
            </p>

            <t-form-item name="verificationCode">
              <t-input
                v-model="formData.verificationCode"
                size="large"
                placeholder="请输入 6 位邮箱验证码"
                aria-label="邮箱验证码"
                autocomplete="one-time-code"
                :maxlength="6"
                @blur="handlePrecheckBlur"
              >
                <template #prefix-icon><LockOnIcon /></template>
              </t-input>
            </t-form-item>

            <t-form-item name="password">
              <t-input
                v-model="formData.password"
                type="password"
                size="large"
                placeholder="设置登录密码（至少 12 位）"
                aria-label="登录密码"
                autocomplete="new-password"
              >
                <template #prefix-icon><LockOnIcon /></template>
              </t-input>
            </t-form-item>

            <t-form-item name="invitationCode">
              <div class="register-invite-row">
                <t-input
                  v-model="formData.invitationCode"
                  size="large"
                  placeholder="请输入企业邀请码"
                  aria-label="企业邀请码"
                  autocomplete="off"
                  :maxlength="64"
                  @blur="handlePrecheckBlur"
                />
                <div ref="inviteAnchorRef" class="register-invite-anchor">
                  <t-button
                    data-testid="invite-code-help"
                    theme="primary"
                    size="large"
                    class="register-invite-trigger"
                    @click="toggleInviteHelp"
                  >
                    获取邀请码
                  </t-button>
                  <Transition name="register-invite-card">
                    <div
                      v-if="inviteDialogVisible"
                      ref="inviteCardRef"
                      class="register-invite-popover"
                      @click.stop
                    >
                      <button
                        type="button"
                        class="register-invite-close"
                        aria-label="关闭"
                        @click="closeInviteHelp"
                      >
                        ×
                      </button>
                      <h4 class="register-invite-title">扫码获取邀请码</h4>
                      <div class="register-invite-qr-wrap">
                        <img
                          v-show="qrImageLoaded"
                          src="/invite-code-wechat.jpg"
                          alt="DocCRM微信公众号二维码"
                          class="register-invite-qr-image"
                          @load="onQrImageLoad"
                          @error="onQrImageError"
                        />
                        <div v-if="qrImageError" class="register-invite-qr-fallback">
                          <span>⚠</span>
                          <p>二维码加载失败，请刷新页面重试</p>
                        </div>
                        <div v-else-if="!qrImageLoaded" class="register-invite-qr-loading">
                          二维码加载中…
                        </div>
                      </div>
                      <ol class="register-invite-steps">
                        <li>微信扫码关注公众号</li>
                        <li>
                          回复口令 <span class="register-invite-keyword">{{ REPLY_KEYWORD }}</span>
                        </li>
                        <li>将邀请码填入上方输入框</li>
                      </ol>
                    </div>
                  </Transition>
                </div>
              </div>
            </t-form-item>

            <p v-if="fingerprintLoading" class="register-device-hint">正在进行浏览器设备校验…</p>
            <t-alert
              v-else-if="fingerprintError"
              theme="warning"
              message="浏览器设备校验未完成，请刷新页面或更换浏览器后重试。"
              class="register-alert"
            />
            <t-form-item>
              <t-button
                theme="primary"
                type="submit"
                size="large"
                block
                :loading="submitting"
                :disabled="
                  fingerprintLoading ||
                  fingerprintError ||
                  !fingerprint ||
                  submitting ||
                  prechecking ||
                  blocksSubmit
                "
              >
                {{ submitButtonText }}
              </t-button>
            </t-form-item>
          </t-form>

          <p class="register-card__hint">
            提交后账号将进入待审核状态。审核通过并分配角色后，方可登录使用。
          </p>
          <p class="register-card__login">
            已有账号？<router-link to="/login">返回登录</router-link>
          </p>
        </template>

        <div v-else class="register-success">
          <div class="register-success__icon">✓</div>
          <h2>{{ resubmitted ? '重新提交成功' : '注册申请已提交' }}</h2>
          <p v-if="resubmitted">重新提交成功，请等待管理员审核。</p>
          <p v-else>
            你的企业账号申请已成功提交，目前处于待审核状态。管理员审核通过并分配部门、角色后，即可使用账号登录
            DocCRM。
          </p>
          <t-button theme="primary" size="large" block @click="router.replace('/login')">
            返回登录
          </t-button>
        </div>
      </t-card>
    </section>
  </div>
</template>

<style scoped>
.register-page {
  display: grid;
  grid-template-columns: minmax(480px, 1fr) minmax(460px, 560px);
  min-height: 100vh;
  background: var(--td-bg-color-page);
}

.register-panel {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px 48px;
  background: var(--td-bg-color-container);
}

.register-card {
  width: 100%;
  max-width: 440px;
  box-shadow: none;
}

.register-card__header h2,
.register-success h2 {
  margin: 0;
  font-family: inherit;
  font-size: var(--crm-font-number);
  font-weight: 780;
  line-height: 1.22;
  letter-spacing: 0.2px;
  color: var(--td-text-color-primary);
}

.register-card__header p {
  margin: 8px 0 24px;
  color: var(--td-text-color-secondary);
}

.register-alert {
  margin-bottom: 16px;
}

.register-email-row {
  display: flex;
  align-items: stretch;
  gap: 8px;
  width: 100%;
}

.register-email-row :deep(.t-input) {
  flex: 1;
  min-width: 0;
}

.register-code-trigger {
  flex: 0 0 auto;
  min-width: 112px;
  white-space: nowrap;
}

.register-verification-hint {
  margin: -8px 0 12px;
  color: var(--td-success-color);
  font-size: var(--crm-font-caption);
  line-height: 1.6;
}

.register-invite-row {
  display: flex;
  align-items: stretch;
  gap: 8px;
  width: 100%;
}

.register-invite-row :deep(.t-input) {
  flex: 1;
  min-width: 0;
}

.register-invite-anchor {
  position: relative;
  flex: 0 0 auto;
}

.register-invite-trigger {
  flex: 0 0 auto;
  white-space: nowrap;
}

.register-invite-popover {
  --card-right-offset: 0px;
  position: absolute;
  right: var(--card-right-offset);
  bottom: calc(100% + 8px);
  z-index: 1200;
  width: 300px;
  max-width: calc(100vw - 32px);
  padding: 20px 18px 16px;
  color: var(--td-text-color-primary);
  text-align: center;
  background: #fff;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 12px;
  box-shadow:
    0 8px 28px rgba(15, 35, 65, 0.16),
    0 2px 6px rgba(15, 35, 65, 0.06);
}

.register-invite-card-enter-active,
.register-invite-card-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
}

.register-invite-card-enter-from,
.register-invite-card-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

.register-invite-close {
  position: absolute;
  top: 5px;
  right: 9px;
  padding: 4px;
  color: var(--td-text-color-placeholder);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
  background: transparent;
  border: 0;
}

.register-invite-close:hover {
  color: var(--td-text-color-primary);
}

.register-invite-title {
  margin: 0 0 12px;
  font-size: 14px;
  font-weight: 600;
  text-align: center;
}

.register-invite-qr-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 158px;
  margin-bottom: 10px;
}

.register-invite-qr-image {
  display: block;
  width: 150px;
  height: 150px;
  object-fit: contain;
  border: 1px solid #eee;
  border-radius: 8px;
}

.register-invite-qr-loading,
.register-invite-qr-fallback {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 150px;
  height: 150px;
  color: var(--td-text-color-placeholder);
  font-size: 12px;
  text-align: center;
  border: 1px dashed var(--td-border-level-1-color);
  border-radius: 8px;
}

.register-invite-qr-fallback span {
  margin-bottom: 6px;
  font-size: 24px;
}

.register-invite-qr-fallback p {
  margin: 0;
}

.register-invite-steps {
  width: 100%;
  max-width: 260px;
  padding-left: 22px;
  margin: 0 auto;
  color: var(--td-text-color-primary);
  font-size: 12px;
  line-height: 1.8;
  text-align: left;
}

.register-invite-steps li {
  padding-left: 2px;
}

.register-invite-keyword {
  display: inline-block;
  padding: 1px 8px;
  color: var(--td-brand-color);
  font-weight: 600;
  background: var(--td-brand-color-light);
  border-radius: 4px;
}

.register-device-hint {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 2px 0 16px;
  font-size: var(--crm-font-caption);
  line-height: 1.6;
  color: var(--td-text-color-placeholder);
}

.register-card__hint {
  margin: 8px 0 0;
  font-size: var(--crm-font-caption);
  line-height: 1.7;
  color: var(--td-text-color-placeholder);
}

.register-card__login {
  margin: 14px 0 0;
  text-align: center;
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-secondary);
}

.register-card__login a {
  color: var(--td-brand-color);
  font-weight: 600;
  text-decoration: none;
}

.register-card__login a:hover {
  color: var(--td-brand-color-hover);
}

.register-success {
  padding: 32px 8px;
  text-align: center;
}

.register-success__icon {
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

.register-success p {
  margin: 16px 0 28px;
  font-size: 14px;
  line-height: 1.9;
  color: var(--td-text-color-secondary);
}

@media (max-width: 1280px) {
  .register-page {
    grid-template-columns: minmax(420px, 1fr) minmax(420px, 520px);
  }
}

@media (max-width: 900px) {
  .register-page {
    grid-template-columns: minmax(0, 1fr);
    min-height: 100dvh;
  }

  .register-panel {
    padding: 24px 20px 36px;
    align-items: flex-start;
  }

  .register-card :deep(.t-card__body) {
    padding: 8px 0;
  }

  .register-card__header h2,
  .register-success h2 {
    font-size: var(--crm-font-title);
  }
}
</style>
