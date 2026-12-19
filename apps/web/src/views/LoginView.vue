<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { MessagePlugin, type FormRules, type SubmitContext } from 'tdesign-vue-next';
import { LockOnIcon, MailIcon } from 'tdesign-icons-vue-next';
import type { LoginRequest } from '@doccrm/shared';
import { useAuthStore } from '@/stores/auth';
import AuthBrandPanel from '@/components/auth/AuthBrandPanel.vue';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();

const formData = reactive<LoginRequest>({
  email: '',
  password: '',
});

const errorMessage = ref('');
const submitting = ref(false);

const rules: FormRules = {
  email: [
    { required: true, message: '请输入登录邮箱', type: 'error' },
    { email: true, message: '请输入有效的邮箱地址', type: 'error' },
  ],
  password: [
    { required: true, message: '请输入登录密码', type: 'error' },
    { min: 8, message: '密码长度至少为 8 位', type: 'error' },
  ],
};

async function handleSubmit(context: SubmitContext): Promise<void> {
  if (context.validateResult !== true || submitting.value) {
    return;
  }

  submitting.value = true;
  errorMessage.value = '';

  try {
    await authStore.login({
      email: formData.email.trim().toLowerCase(),
      password: formData.password,
    });
    MessagePlugin.success('登录成功');

    const redirect =
      typeof route.query.redirect === 'string' &&
      route.query.redirect.startsWith('/') &&
      !route.query.redirect.startsWith('//')
        ? route.query.redirect
        : '/workspace';

    await router.replace(redirect);
  } catch (error) {
    errorMessage.value = toUserMessage(error, '登录失败，请稍后重试');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="login-page">
    <AuthBrandPanel variant="login" />

    <section class="login-panel">
      <t-card class="login-card" :bordered="false">
        <div class="login-card__header">
          <h2>登录 DocCRM</h2>
          <p>使用企业账号登录智联客户平台</p>
        </div>

        <t-alert v-if="errorMessage" theme="error" :message="errorMessage" class="login-alert" />

        <t-form
          :data="formData"
          :rules="rules"
          label-width="0"
          :show-error-message="true"
          @submit="handleSubmit"
        >
          <t-form-item name="email">
            <t-input
              v-model="formData.email"
              size="large"
              placeholder="请输入邮箱"
              aria-label="登录邮箱"
              autocomplete="username"
              clearable
            >
              <template #prefix-icon><MailIcon /></template>
            </t-input>
          </t-form-item>

          <t-form-item name="password">
            <t-input
              v-model="formData.password"
              type="password"
              size="large"
              placeholder="请输入密码"
              aria-label="登录密码"
              autocomplete="current-password"
            >
              <template #prefix-icon><LockOnIcon /></template>
            </t-input>
          </t-form-item>

          <div class="login-card__forgot"><router-link to="/forgot-password">忘记密码？</router-link></div>

          <t-form-item>
            <t-button
              theme="primary"
              type="submit"
              size="large"
              block
              :loading="submitting || authStore.loading"
            >
              登录
            </t-button>
          </t-form-item>
        </t-form>

        <p class="login-card__register">
          还没有账号？<router-link to="/register">使用邀请码注册</router-link>
        </p>
      </t-card>
    </section>
  </div>
</template>

<style scoped>
.login-page {
  display: grid;
  grid-template-columns: minmax(480px, 1fr) minmax(460px, 560px);
  min-height: 100vh;
  background: var(--td-bg-color-page);
}



.login-panel {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48px;
  background: var(--td-bg-color-container);
}

.login-card {
  width: 100%;
  max-width: 420px;
  box-shadow: none;
}

.login-card__header h2 {
  margin: 0;
  font-family: inherit;
  font-size: var(--crm-font-number);
  font-weight: 780;
  line-height: 1.22;
  letter-spacing: 0.2px;
  color: var(--td-text-color-primary);
}

.login-card__header p {
  margin: 8px 0 28px;
  color: var(--td-text-color-secondary);
}

.login-alert {
  margin-bottom: 20px;
}

.login-card__forgot { display: flex; justify-content: flex-end; margin: -12px 0 20px; font-size: var(--crm-font-caption); }
.login-card__forgot a { color: #1769E0; text-decoration: none; }
.login-card__forgot a:hover { color: #1256bb; }

.login-card__register {
  display: block;
  margin: 24px 0 0;
  font-size: var(--crm-font-caption);
  line-height: 1.7;
  color: var(--td-text-color-secondary);
}

.login-card__register a {
  color: var(--td-brand-color);
  font-weight: 600;
  text-decoration: none;
}

.login-card__register a:hover {
  color: var(--td-brand-color-hover);
}

@media (max-width: 1280px) {
  .login-page {
    grid-template-columns: minmax(420px, 1fr) minmax(420px, 520px);
  }

}
@media (max-width: 900px) {
  .login-page {
    grid-template-columns: minmax(0, 1fr);
    min-height: 100dvh;
  }
  .login-panel {
    padding: 32px 20px;
    align-items: flex-start;
  }
  .login-card :deep(.t-card__body) {
    padding: 8px 0;
  }
  .login-card__header h2 {
    font-size: var(--crm-font-title);
  }
}
</style>
