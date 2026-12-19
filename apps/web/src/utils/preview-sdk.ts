/**
 * JitWord-Preview 文件预览 SDK 加载器（纯前端渲染，零后端转换）。
 * - 懒加载：首次打开预览时才注入 <script>，不拖慢首屏；
 * - 使用与电子档案一致的固定厂商 CDN，地址不可由附件或 URL 参数覆盖；
 * - 只接受应用内固定的 Preview SDK 地址。
 */

/** SDK 内置可渲染的格式（位图不在其中，图片仍走 <img> 通道）。 */
export const PREVIEW_SDK_EXTS = [
  'docx',
  'xlsx',
  'pptx',
  'ofd',
  'pdf',
  'txt',
  'md',
  'html',
] as const;
/** SDK 不支持的位图（由预览弹窗用 <img> 展示）。 */
export const PREVIEW_NATIVE_IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'bmp'] as const;
/** 全部可预览格式（SDK 格式 + 浏览器原生图片通道），预览入口统一以此为准。 */
export const PREVIEW_EXTS: readonly string[] = [...PREVIEW_SDK_EXTS, ...PREVIEW_NATIVE_IMAGE_EXTS];
/** SDK 文本类格式（TXT / MD / HTML）单文件上限 10MB（官方错误码 text-file-too-large）。 */
export const PREVIEW_SDK_TEXT_EXTS = ['txt', 'md', 'html'] as const;
export const PREVIEW_SDK_TEXT_MAX_BYTES = 10 * 1024 * 1024;
/** SDK 单文件上限 50MB（官方错误码 file-too-large），超出不发起请求。 */
export const PREVIEW_SDK_MAX_BYTES = 50 * 1024 * 1024;
/** 后端未返回地址时的兜底（与后端默认值一致）。 */
export const DEFAULT_PREVIEW_SDK_URL = 'https://jitword.com/preview_sdk/file-preview.bundle.js';

export interface PreviewSdkError {
  code: string;
  title?: string;
  detail?: string;
}

export interface PreviewSdkProgress {
  phase: 'download' | 'inspect' | 'render';
  loaded?: number;
  total?: number;
}

export interface PreviewSdkInstance {
  open(input: Blob | File | ArrayBuffer, nameOrOptions?: string): Promise<void>;
  close(): void;
  destroy(): void;
  preload(...formats: string[]): void;
  on(event: string, cb: (payload: unknown) => void): () => void;
  off(event: string, cb: (payload: any) => void): void;
}

export interface PreviewSdkOptions {
  toolbar?: boolean;
  dropzone?: boolean;
  formats?: string[];
  assetPath?: string;
  onReady?: (info: { format: string; fileName: string }) => void;
  onError?: (error: PreviewSdkError) => void;
  onProgress?: (info: PreviewSdkProgress) => void;
  onPageChange?: (info: { page: number; total: number }) => void;
}

interface PreviewSdkGlobal {
  version?: string;
  createFilePreview(
    container: HTMLElement | string,
    options?: PreviewSdkOptions,
  ): PreviewSdkInstance;
  setMessages?: (messages: Record<string, { title?: string; detail?: string }>) => unknown;
}

declare global {
  interface Window {
    JitWordFilePreview?: PreviewSdkGlobal;
  }
}

/** 中文错误文案：覆盖官方默认英文提示，与全站文案风格保持一致。 */
const MESSAGES: Record<string, { title: string; detail: string }> = {
  'unsupported-extension': {
    title: '不支持预览该格式',
    detail: '预览引擎不支持该文件格式，请下载后查看',
  },
  'legacy-doc': {
    title: '旧版 Word 文档',
    detail: '旧版 .doc 不支持在线预览，请另存为 .docx 后重新上传',
  },
  'file-too-large': { title: '文件过大', detail: '在线预览仅支持 50MB 以内的文件，请下载后查看' },
  'text-file-too-large': {
    title: '文件过大',
    detail: '文本文件超过 10MB，无法在线预览，请下载后查看',
  },
  'text-invalid': { title: '文本无法解析', detail: '文件内容无法安全解析，请下载后查看' },
  'invalid-package': {
    title: '文件已损坏',
    detail: '文档结构非法或已损坏，请下载后核对或重新上传',
  },
  'package-type-mismatch': {
    title: '格式与内容不一致',
    detail: '文件扩展名与实际内容不一致，出于安全考虑拒绝预览',
  },
  'zip64-unsupported': {
    title: '暂不支持的文件结构',
    detail: '该压缩结构暂不支持预览，请下载后查看',
  },
  'unsafe-package': { title: '未通过安全检查', detail: '文档未通过安全检查，请下载后自行确认' },
  'document-too-complex': {
    title: '文档过于复杂',
    detail: '文档结构过于复杂，暂时无法在线渲染，请下载后查看',
  },
  'layout-incompatible': { title: '版式不兼容', detail: '文档版式暂不兼容预览引擎，请下载后查看' },
  'renderer-failed': { title: '渲染失败', detail: '文档无法完成渲染，请下载后查看' },
  'fetch-failed': { title: '文件读取失败', detail: '预览引擎加载或文件读取失败，请检查网络后重试' },
  'fetch-aborted': { title: '预览已中断', detail: '预览加载被中断，请重试' },
  'url-scheme-unsupported': { title: '地址不受支持', detail: '仅支持 http/https 地址的预览' },
  'url-format-unknown': { title: '无法识别格式', detail: '无法识别该文件格式，请下载后查看' },
};

/** 错误对象 → 中文原因（SDK 未给 title/detail 时也有兜底）。 */
export function previewErrorMessage(error: Partial<PreviewSdkError> | null | undefined): string {
  const code = String(error?.code ?? '');
  const hit = MESSAGES[code];
  if (hit) return `${hit.title}：${hit.detail}`;

  return '预览加载失败，请重试或下载查看';
}

/** 进度阶段 → 中文进度提示。 */
export function previewProgressText(info: PreviewSdkProgress): string {
  if (info.phase === 'download') {
    if (info.total && info.loaded) {
      const percent = Math.min(100, Math.round((info.loaded / info.total) * 100));
      return `正在读取文件…${percent}%`;
    }
    return '正在读取文件…';
  }
  if (info.phase === 'inspect') return '正在校验文件…';
  return '正在渲染文档…';
}

let pending: Promise<PreviewSdkGlobal> | null = null;

/** Same Preview SDK API as e-docs. Failed loads are removable and retryable. */
export function ensurePreviewSdk(url = DEFAULT_PREVIEW_SDK_URL): Promise<PreviewSdkGlobal> {
  // Vendor script URL is fixed by the application, never supplied by an attachment or query string.
  if (url !== DEFAULT_PREVIEW_SDK_URL)
    return Promise.reject(new Error('预览引擎地址无效，请联系管理员'));
  if (window.JitWordFilePreview?.createFilePreview)
    return Promise.resolve(window.JitWordFilePreview);
  if (pending) return pending;
  const task = new Promise<PreviewSdkGlobal>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error('预览引擎加载失败，请检查网络后重试'));
    };
    script.src = url;
    script.async = true;
    script.dataset.jitwordPreview = '1';
    script.onload = () => {
      clearTimeout(timer);
      const sdk = window.JitWordFilePreview;
      if (!sdk?.createFilePreview) {
        fail();
        return;
      }
      try {
        sdk.setMessages?.(MESSAGES);
      } catch {
        /* Application error panel remains available. */
      }
      resolve(sdk);
    };
    script.onerror = fail;
    const timer = setTimeout(fail, 30000);
    document.head.appendChild(script);
  });
  pending = task;
  void task.catch(() => {
    if (pending === task) pending = null;
  });
  return task;
}
