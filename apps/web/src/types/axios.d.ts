import 'axios';

declare module 'axios' {
  interface AxiosRequestConfig {
    silent?: boolean;
    skipAuthRefresh?: boolean;
    _retry?: boolean;
  }
}
