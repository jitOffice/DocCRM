import type {
  AuthTokenData,
  PasswordResetRequestResponse,
  PasswordResetVerifyResponse,
  PasswordResetConfirmResponse,
  CurrentUserProfile,
  LoginRequest,
  LogoutResponseData,
  RegisterRequest,
  RegisterResponseData,
  RegistrationPrecheckRequest,
  RegistrationPrecheckResponse,
  SendEmailVerificationResponse,
} from '@doccrm/shared';
import { apiGet, apiPost } from './http';

export const authApi = {
  requestPasswordReset(email: string): Promise<PasswordResetRequestResponse> {
    return apiPost('/auth/password-reset/request', { email }, { silent: true, skipAuthRefresh: true });
  },
  verifyPasswordReset(email: string, code: string): Promise<PasswordResetVerifyResponse> {
    return apiPost('/auth/password-reset/verify', { email, code }, { silent: true, skipAuthRefresh: true });
  },
  confirmPasswordReset(resetToken: string, newPassword: string): Promise<PasswordResetConfirmResponse> {
    return apiPost('/auth/password-reset/confirm', { resetToken, newPassword }, { silent: true, skipAuthRefresh: true });
  },
  sendEmailVerificationCode(email: string): Promise<SendEmailVerificationResponse> {
    return apiPost<SendEmailVerificationResponse>(
      '/auth/email-verification/send',
      { email },
      { silent: true, skipAuthRefresh: true },
    );
  },

  precheckRegistration(
    payload: RegistrationPrecheckRequest,
  ): Promise<RegistrationPrecheckResponse> {
    return apiPost<RegistrationPrecheckResponse>('/auth/registration/precheck', payload, {
      silent: true,
      skipAuthRefresh: true,
    });
  },

  register(payload: RegisterRequest): Promise<RegisterResponseData> {
    return apiPost<RegisterResponseData>('/auth/register', payload, {
      silent: true,
      skipAuthRefresh: true,
    });
  },

  login(payload: LoginRequest): Promise<AuthTokenData> {
    return apiPost<AuthTokenData>('/auth/login', payload, {
      silent: true,
      skipAuthRefresh: true,
    });
  },

  refresh(): Promise<AuthTokenData> {
    return apiPost<AuthTokenData>('/auth/refresh', undefined, {
      silent: true,
      skipAuthRefresh: true,
    });
  },

  logout(): Promise<LogoutResponseData> {
    return apiPost<LogoutResponseData>('/auth/logout', undefined, {
      silent: true,
    });
  },

  me(): Promise<CurrentUserProfile> {
    return apiGet<CurrentUserProfile>('/auth/me');
  },
};
