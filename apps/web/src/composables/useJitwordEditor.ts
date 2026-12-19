import { onBeforeUnmount, ref, shallowRef } from 'vue';
import {
  createSnapshotEventKey,
  snapshotsApi,
  snapshotEditorJson,
  snapshotEditorText,
  type SaveRequest,
} from '@/services/document-snapshots';
import { localDocumentsApi } from '@/services/local-documents';
import type { EditorHandle } from '@/types/jitword';
import {
  documentBindingsApi,
  type BusinessDocumentBinding,
  type JitwordStatus,
  type LocalDocumentImportSource,
} from '@/services/documents';
import { toUserMessage } from '@/utils/user-message';

/**
 * JitWord 编辑器生命周期（从原弹窗组件抽取，供独立编辑页复用）。
 * 页面式承载：不依赖 visible 属性，由 start()/dispose() 驱动，杜绝同一 documentId 上的重复初始化/竞态。
 * 只收紧不放大权限：真实权限始终以后端现签 ticket 为准，UI 的 readonly 仅是 SDK 初值。
 */
export interface JitwordEditorController {
  host: ReturnType<typeof shallowRef<HTMLDivElement | null>>;
  loading: ReturnType<typeof ref<boolean>>;
  importing: ReturnType<typeof ref<boolean>>;
  error: ReturnType<typeof ref<string>>;
  permission: ReturnType<typeof ref<'READ' | 'EDIT' | null>>;
  connectionState: ReturnType<typeof ref<string>>;
  saveState: ReturnType<typeof ref<string>>;
  collaborationState: ReturnType<typeof ref<string>>;
  snapshotStatus: ReturnType<typeof ref<string>>;
  snapshotRequest: ReturnType<typeof ref<SaveRequest | null>>;
  snapshotBusy: ReturnType<typeof ref<boolean>>;
  crmSaveBusy: ReturnType<typeof ref<boolean>>;
  canSnapshot: ReturnType<typeof ref<boolean>>;
  canSaveToCrm: ReturnType<typeof ref<boolean>>;
  saveToCrm: () => Promise<void>;
  hasUnpersistedChanges: () => boolean;
  saveBeforeLeave: () => Promise<boolean>;
  importFinished: ReturnType<typeof ref<boolean>>;
  start: (
    binding: BusinessDocumentBinding,
    status: JitwordStatus,
    source: LocalDocumentImportSource | null,
  ) => void;
  reconnect: () => void;
  dispose: () => Promise<void>;
}

type Source = LocalDocumentImportSource | null;
type Status = JitwordStatus | null;
type Binding = BusinessDocumentBinding | null;

export function useJitwordEditor(options?: {
  onImported?: (sourceId: string) => void;
  onImportFailed?: () => void;
}): JitwordEditorController {
  const host = shallowRef<HTMLDivElement | null>(null);
  const loading = ref(false);
  const importing = ref(false);
  const error = ref('');
  const permission = ref<'READ' | 'EDIT' | null>(null);
  const connectionState = ref('');
  const saveState = ref('保存状态待确认');
  const collaborationState = ref('协作者状态待确认');
  const canSnapshot = ref(false);
  const canSaveToCrm = ref(false);
  const snapshotBusy = ref(false);
  const crmSaveBusy = ref(false);
  const snapshotStatus = ref(
    'JitWord 保存编辑内容后，DocCRM 会自动生成正式版本；也可点击「保存入库」',
  );
  const snapshotRequest = ref<SaveRequest | null>(null);
  const importFinished = ref(false);

  let snapshotTimer: ReturnType<typeof setTimeout> | undefined;
  let resumeSnapshotPoll: (() => void) | undefined;
  let manualSaveInProgress = false;
  let manualSaveFailed = false;
  let lastPersistedContentJson = '';
  let editorContentRevision = 0;
  let editorSavedRevision = 0;
  let editorPersistedRevision = 0;
  let autoSnapshotRunning = false;
  let autoSnapshotPending = false;
  const activeSessionIds = new Set<string>();
  let editor: EditorHandle | null = null;
  let generation = 0;
  let transition = 0;
  let activeBindingId = '';
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  let autoImportGeneration = -1;
  let importAttemptId = '';
  let editorReady = false;
  let permissionCheckPromise: Promise<void> | null = null;
  let active = false;

  function refreshSaveAvailability(instance: EditorHandle | null = editor): void {
    canSaveToCrm.value = Boolean(
      active &&
      editorReady &&
      permission.value === 'EDIT' &&
      typeof instance?.save === 'function' &&
      typeof instance?.getContent === 'function',
    );
  }

  let bindingRef: Binding = null;
  let statusRef: Status = null;
  let sourceRef: Source = null;

  function safeError(payload: unknown): string {
    const code = (payload as { code?: unknown } | null)?.code;
    if (code === 'HANDSHAKE_TIMEOUT' || code === 'REQUEST_TIMEOUT')
      return '文档连接超时，请检查网络后重新连接';
    if (code === 'ACTION_UNSUPPORTED') return '当前文档服务暂不支持此操作，请联系管理员';
    return '在线文档服务暂时不可用，请稍后重试。';
  }

  type RemotePermissionState = 'EDIT' | 'READ' | 'DENIED' | 'UNKNOWN';

  function readRemotePermission(input: unknown, depth = 0): RemotePermissionState {
    if (depth > 3 || input == null) return 'UNKNOWN';
    if (typeof input === 'string') {
      const value = input
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, '_');
      if (['EDIT', 'WRITE', 'EDITOR', 'OWNER', 'FULL', 'READ_WRITE'].includes(value)) return 'EDIT';
      if (['READ', 'VIEW', 'VIEWER', 'READ_ONLY', 'READONLY'].includes(value)) return 'READ';
      if (['DENIED', 'NONE', 'PRIVATE', 'REVOKED', 'NO_ACCESS', 'ACCESS_DENIED'].includes(value))
        return 'DENIED';
      return 'UNKNOWN';
    }
    if (typeof input !== 'object' || Array.isArray(input)) return 'UNKNOWN';

    const value = input as Record<string, unknown>;
    if (
      value.canAccess === false ||
      value.canView === false ||
      value.canRead === false ||
      value.allowed === false ||
      value.accessGranted === false
    )
      return 'DENIED';
    if (
      value.hostReadonly === true ||
      value.readOnly === true ||
      value.readonly === true ||
      value.canEdit === false ||
      value.canWrite === false
    )
      return 'READ';
    if (
      value.canEdit === true ||
      value.canWrite === true ||
      value.editable === true ||
      value.isEditable === true
    )
      return 'EDIT';
    if (Array.isArray(value.scopes)) {
      if (!value.scopes.includes('document:read')) return 'DENIED';
      return value.scopes.includes('document:edit') ? 'EDIT' : 'READ';
    }
    for (const key of ['permission', 'access', 'level', 'mode', 'role', 'status']) {
      const state = readRemotePermission(value[key], depth + 1);
      if (state !== 'UNKNOWN') return state;
    }
    for (const key of ['data', 'result', 'document']) {
      const state = readRemotePermission(value[key], depth + 1);
      if (state !== 'UNKNOWN') return state;
    }
    if (value.canView === true || value.canRead === true || value.allowed === true) return 'READ';
    return 'UNKNOWN';
  }

  async function verifyPermissionChange(
    instance: EditorHandle,
    token: number,
    payload: unknown,
  ): Promise<void> {
    if (token !== generation || !active) return;
    connectionState.value = '正在确认最新访问权限';
    try {
      const [remotePayload, crmPermission] = await Promise.all([
        instance.getPermission ? instance.getPermission() : Promise.resolve(payload),
        documentBindingsApi.getPermission(activeBindingId),
      ]);
      if (token !== generation || !active) return;
      const remoteState =
        readRemotePermission(remotePayload) === 'UNKNOWN'
          ? readRemotePermission(payload)
          : readRemotePermission(remotePayload);
      if (!crmPermission.canView || remoteState === 'DENIED') {
        stopEditor('当前账号已失去该文档的查看权限，请重新打开确认最新权限。');
        return;
      }
      if (remoteState === 'UNKNOWN') {
        stopEditor('文档权限暂时无法核验，请重新打开确认最新权限。');
        return;
      }
      const next = crmPermission.permission === 'EDIT' && remoteState === 'EDIT' ? 'EDIT' : 'READ';
      if (next === 'READ' && remoteState === 'EDIT') {
        stopEditor('文档权限已变化，请重新打开确认最新权限。');
        return;
      }
      permission.value = next;
      refreshSaveAvailability(instance);
      connectionState.value =
        next === 'EDIT' ? '权限已确认，可以编辑' : '权限已更新，当前为只读查看';
      if (next === 'READ' && sourceRef?.importRequired && !importFinished.value)
        stopEditor('当前账号没有编辑此文档的权限，附件初始化未完成。');
    } catch (cause) {
      if (token === generation)
        stopEditor(toUserMessage(cause, '文档权限暂时无法核验，请重新打开确认最新权限。'));
    }
  }

  async function ensureImportPermission(token: number): Promise<void> {
    while (permissionCheckPromise) {
      const pending = permissionCheckPromise;
      await pending;
      if (permissionCheckPromise === pending) break;
    }
    if (token !== generation || !active) throw new Error('文档窗口已关闭');
    if (permission.value !== 'EDIT') throw new Error('文档当前不具备编辑权限');
  }

  async function loadSdk(url: string): Promise<void> {
    if (window.JitWord) return;
    if (window.__jitwordSdkPromise) return window.__jitwordSdkPromise;
    window.__jitwordSdkPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      const finish = (ok: boolean) => {
        clearTimeout(timer);
        script.onload = null;
        script.onerror = null;
        if (ok && window.JitWord) resolve();
        else {
          script.remove();
          reject(new Error('文档服务加载失败'));
        }
      };
      const timer = setTimeout(() => finish(false), 15000);
      script.src = url;
      script.async = true;
      script.dataset.jitwordSdk = 'v1';
      script.onload = () => finish(true);
      script.onerror = () => finish(false);
      document.head.appendChild(script);
    }).catch((cause: unknown) => {
      window.__jitwordSdkPromise = undefined;
      throw cause;
    });
    return window.__jitwordSdkPromise;
  }

  async function getEmbedTicket(expectedGeneration: number): Promise<string> {
    const bindingId = activeBindingId;
    if (!bindingId || expectedGeneration !== generation || !active)
      throw new Error('文档窗口已关闭');
    try {
      const issued = await (importAttemptId
        ? documentBindingsApi.createSession(bindingId, importAttemptId)
        : documentBindingsApi.createSession(bindingId));
      if (expectedGeneration !== generation || !active) {
        await documentBindingsApi.revokeSession(bindingId, issued.sessionId).catch(() => undefined);
        throw new Error('文档窗口已关闭');
      }
      activeSessionIds.add(issued.sessionId);
      permission.value = issued.permission;
      refreshSaveAvailability();
      connectionState.value = '访问权限已确认';
      return issued.ticket;
    } catch (cause) {
      if (expectedGeneration === generation) {
        stopEditor(toUserMessage(cause, '在线文档暂时无法打开，请稍后重试。'));
      }
      throw new Error('文档访问授权失败');
    }
  }

  async function cleanup(): Promise<void> {
    generation += 1;
    clearTimeout(readyTimer);
    clearTimeout(snapshotTimer);
    snapshotTimer = undefined;
    resumeSnapshotPoll?.();
    resumeSnapshotPoll = undefined;
    canSnapshot.value = false;
    canSaveToCrm.value = false;
    snapshotBusy.value = false;
    crmSaveBusy.value = false;
    manualSaveInProgress = false;
    manualSaveFailed = false;
    lastPersistedContentJson = '';
    editorContentRevision = 0;
    editorSavedRevision = 0;
    editorPersistedRevision = 0;
    autoSnapshotRunning = false;
    autoSnapshotPending = false;
    snapshotRequest.value = null;
    permissionCheckPromise = null;
    editorReady = false;
    const current = editor;
    const bindingId = activeBindingId;
    const sessionIds = [...activeSessionIds];
    const source = sourceRef;
    const attempt = importAttemptId;
    importAttemptId = '';
    if (bindingId && source?.importRequired && attempt && !importFinished.value) {
      void documentBindingsApi
        .failLocalDocumentImport(bindingId, source.id, attempt)
        .finally(() => options?.onImportFailed?.())
        .catch(() => undefined);
    }
    editor = null;
    activeSessionIds.clear();
    activeBindingId = '';
    loading.value = false;
    importing.value = false;
    permission.value = null;
    connectionState.value = '';
    const revocations = bindingId
      ? Promise.all(
          sessionIds.map((id) =>
            documentBindingsApi.revokeSession(bindingId, id).catch(() => undefined),
          ),
        )
      : Promise.resolve();
    try {
      void Promise.resolve(current?.destroy()).catch(() => undefined);
    } catch {
      /* Continue revocation even if the SDK throws synchronously. */
    }
    host.value?.querySelectorAll('iframe').forEach((frame) => frame.remove());
    await revocations;
  }

  function stopEditor(message: string) {
    void cleanup();
    error.value = message;
    connectionState.value = '文档连接已关闭';
  }

  // 可恢复异常：保留编辑器，仅提示真实原因并提供“重新连接”，不武断判定“连接已关闭”。
  function warnEditor(message: string) {
    error.value = message;
    connectionState.value = '文档连接异常，可尝试重新连接';
  }

  async function pollSnapshot(
    bindingId: string,
    id: string,
    token: number,
    contentJson: string,
    contentRevision: number,
  ): Promise<SaveRequest | null> {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      try {
        const result = await snapshotsApi.status(bindingId, id);
        if (token !== generation) return null;
        snapshotRequest.value = result;
        snapshotStatus.value =
          result.status === 'PERSISTED'
            ? 'CRM 已核验正文并正式入库为版本 ' + result.version
            : result.status === 'SUPERSEDED'
              ? '较新的保存正在处理，CRM 将以最新正文生成版本'
              : result.status === 'FAILED'
                ? '正文未能完成正式入库，请再次保存以重试'
                : 'CRM 正在核验已保存正文，尚未完成入库';
        if (['PERSISTED', 'SUPERSEDED', 'FAILED'].includes(result.status)) {
          snapshotBusy.value = false;
          if (result.status === 'PERSISTED') {
            lastPersistedContentJson = contentJson;
            editorPersistedRevision = Math.max(editorPersistedRevision, contentRevision);
          }
          return result;
        }
      } catch {
        if (token === generation) {
          snapshotBusy.value = false;
          snapshotStatus.value = '保存结果暂不可用，请返回业务详情查看正式版本是否已入库';
        }
        return null;
      }

      await new Promise<void>((resolve) => {
        const resume = () => {
          if (resumeSnapshotPoll === resume) resumeSnapshotPoll = undefined;
          snapshotTimer = undefined;
          resolve();
        };
        resumeSnapshotPoll = resume;
        snapshotTimer = setTimeout(resume, 2000);
      });
      if (token !== generation) return null;
    }

    if (token === generation) {
      snapshotBusy.value = false;
      snapshotStatus.value = 'CRM 仍在核验，暂未确认入库结果；请返回业务详情刷新正式版本列表';
    }
    return null;
  }

  /**
   * This workflow is started by a confirmed JitWord save after content changes,
   * the explicit DocCRM save action, or the first local-attachment import. The
   * API worker verifies the current actor's business permission, renders or
   * exports the exact editor body, checks the DOCX package and SHA-256, then
   * commits an immutable CRM version.
   */
  async function submitSnapshotFromSavedContent(
    token = generation,
    waitForPersistence = false,
    contentRevision = editorContentRevision,
  ): Promise<SaveRequest | null> {
    if (!editor?.getContent || permission.value !== 'EDIT' || !activeBindingId) return null;
    if (snapshotBusy.value) {
      snapshotStatus.value = 'CRM 正在核验上一条保存请求，请稍后再试';
      return null;
    }
    const bindingId = activeBindingId;
    snapshotBusy.value = true;
    snapshotStatus.value = '在线文档已保存，CRM 正在读取正文并准备入库';
    let failureStage = '读取在线文档正文';
    try {
      // Match the proven JitArchives integration: use the SDK's default response shape.
      // The returned result may wrap the ProseMirror document under result/json.
      const content = await editor.getContent();
      if (token !== generation) return null;
      if (editorContentRevision !== contentRevision) {
        snapshotBusy.value = false;
        snapshotStatus.value = '文档又有新的修改，等待最新内容保存后自动入库';
        return null;
      }
      failureStage = '校验在线文档正文';
      const text = snapshotEditorText(content);
      const contentJson = snapshotEditorJson(content);
      failureStage = '提交 CRM 正式版本';
      if (contentJson === lastPersistedContentJson) {
        editorPersistedRevision = Math.max(editorPersistedRevision, contentRevision);
        snapshotBusy.value = false;
        snapshotStatus.value = '当前正文与最新正式版本一致，无需重复入库';
        return null;
      }
      const result = await snapshotsApi.save(
        bindingId,
        text,
        createSnapshotEventKey(),
        contentJson,
      );
      if (token !== generation) return null;
      snapshotRequest.value = result;
      if (waitForPersistence)
        return await pollSnapshot(bindingId, result.id, token, contentJson, contentRevision);
      void pollSnapshot(bindingId, result.id, token, contentJson, contentRevision);
      return result;
    } catch (cause) {
      if (token === generation) {
        snapshotBusy.value = false;
        if (import.meta.env.DEV) {
          console.warn('[DocCRM] 正式版本入库失败', { stage: failureStage, cause });
        }
        snapshotStatus.value = toUserMessage(cause, failureStage + '失败，CRM 尚未入库，请重试');
      }
      return null;
    }
  }

  async function persistAutoSnapshot(token: number): Promise<void> {
    if (
      token !== generation ||
      !active ||
      !editorReady ||
      permission.value !== 'EDIT' ||
      importing.value ||
      manualSaveInProgress ||
      crmSaveBusy.value
    )
      return;
    if (autoSnapshotRunning || snapshotBusy.value) {
      autoSnapshotPending = true;
      return;
    }
    const revision = editorSavedRevision;
    if (revision <= editorPersistedRevision || editorContentRevision !== revision) return;

    autoSnapshotRunning = true;
    try {
      snapshotStatus.value = 'JitWord 已保存，DocCRM 正在核验正文并自动入库';
      await submitSnapshotFromSavedContent(token, true, revision);
    } finally {
      autoSnapshotRunning = false;
      if (autoSnapshotPending && token === generation && active) {
        autoSnapshotPending = false;
        void persistAutoSnapshot(token);
      }
    }
  }

  function hasUnpersistedChanges(): boolean {
    return permission.value === 'EDIT' && editorContentRevision > editorPersistedRevision;
  }

  async function saveBeforeLeave(): Promise<boolean> {
    if (!hasUnpersistedChanges()) return true;
    const token = generation;

    // If JitWord's autosave-triggered CRM snapshot is already running, let its
    // durable API request finish before deciding whether another save is needed.
    for (let attempt = 0; attempt < 240 && (snapshotBusy.value || crmSaveBusy.value); attempt++) {
      if (token !== generation) return false;
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
    }
    if (token !== generation) return false;
    if (!hasUnpersistedChanges()) return true;
    if (snapshotBusy.value || crmSaveBusy.value) {
      snapshotStatus.value = '保存入库仍在处理中，请稍后再离开';
      return false;
    }

    snapshotStatus.value = '检测到尚未入库的修改，正在保存并入库…';
    await saveToCrm();
    return (
      token === generation && !hasUnpersistedChanges() && !snapshotBusy.value && !crmSaveBusy.value
    );
  }

  async function saveToCrm(): Promise<void> {
    if (crmSaveBusy.value) {
      snapshotStatus.value = '正在保存入库，请勿重复点击';
      return;
    }
    if (snapshotBusy.value) {
      snapshotStatus.value = 'CRM 正在核验上一条保存请求，完成后即可再次入库';
      return;
    }

    const instance = editor;
    const token = generation;
    if (!editorReady) {
      snapshotStatus.value = '在线文档尚未连接完成，请稍候再保存入库';
      return;
    }
    if (permission.value !== 'EDIT') {
      snapshotStatus.value = '当前账号没有编辑权限，无法保存入库';
      return;
    }
    if (!instance || typeof instance.save !== 'function') {
      snapshotStatus.value = '在线文档暂不支持保存，请重新连接后重试';
      return;
    }
    if (typeof instance.getContent !== 'function') {
      snapshotStatus.value = '在线文档暂时无法读取正文，CRM 未执行入库';
      return;
    }
    if (!activeBindingId) {
      snapshotStatus.value = '未找到关联的业务文档，CRM 未执行入库';
      return;
    }

    crmSaveBusy.value = true;
    manualSaveInProgress = true;
    manualSaveFailed = false;
    snapshotStatus.value = '正在请求在线文档保存当前正文…';
    try {
      // The vendor SDK save() is an RPC Promise: it resolves on the iframe response
      // and rejects on iframe error/timeout. Do not infer success from UI events alone.
      await instance.save();
      if (token !== generation || editor !== instance) return;
      if (manualSaveFailed) throw new Error('编辑器未确认保存成功');

      saveState.value = '在线文档已保存';
      manualSaveInProgress = false;
      snapshotStatus.value = '在线文档已保存，CRM 正在核验正文并正式入库';
      const result = await submitSnapshotFromSavedContent(token, true);
      if (token !== generation) return;
      if (result?.status === 'PERSISTED') {
        snapshotStatus.value = 'CRM 已核验正文并正式入库为版本 ' + result.version;
      } else if (result?.status === 'FAILED') {
        snapshotStatus.value = '正文未能完成正式入库，请检查内容与访问权限后重试';
      } else if (result?.status === 'SUPERSEDED') {
        snapshotStatus.value = '保存请求已被更新的正文取代，请稍后刷新正式版本列表';
      }
    } catch (cause) {
      if (token === generation) {
        saveState.value = '保存异常，请保留内容并检查网络';
        snapshotStatus.value = manualSaveFailed
          ? 'JitWord 未确认保存成功，CRM 未执行正式入库'
          : toUserMessage(cause, '在线文档保存失败，CRM 未执行正式入库，请检查网络后重试');
      }
    } finally {
      manualSaveInProgress = false;
      if (token === generation) crmSaveBusy.value = false;
    }
  }
  async function importLinkedAttachment(instance: EditorHandle, token: number) {
    const source = sourceRef;
    const binding = bindingRef;
    if (!source?.importRequired || !binding) return;
    if (typeof instance.importDocx !== 'function') {
      stopEditor('在线文档初始化失败，请重新初始化。');
      return;
    }
    if (permission.value !== 'EDIT') {
      stopEditor('当前账号只能查看该文档，无法修改。');
      return;
    }
    importing.value = true;
    error.value = '';
    saveState.value = '正在导入本地附件正文';
    let importStage = 'DOWNLOAD';
    try {
      await ensureImportPermission(token);
      const file = await localDocumentsApi.collaborationFile(source.localDocumentVersionId);
      await ensureImportPermission(token);
      if (typeof instance.save !== 'function')
        throw new Error('当前文档服务不支持保存，附件正文尚未导入');
      try {
        await instance.ready?.();
      } catch {
        /* 某些 SDK 版本的 ready() 会提前 Reject；下面仍尝试 importDocx 并按错误类型重试。 */
      }
      await ensureImportPermission(token);
      importStage = 'IMPORT';
      for (let attempt = 1; ; attempt += 1) {
        try {
          await instance.importDocx({
            content: file,
            fileName: source.originalName,
            mode: 'replace',
            timeout: 60000,
          });
          await ensureImportPermission(token);
          break;
        } catch (cause) {
          const detail = cause instanceof Error ? cause.message : String(cause);
          if (attempt >= 3 || !/not ready/i.test(detail)) throw cause;
          await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
          if (token !== generation || !active) return;
        }
      }
      await ensureImportPermission(token);
      importStage = 'SAVE';
      await instance.save();
      await ensureImportPermission(token);
      importStage = 'VERIFY';
      await documentBindingsApi.completeLocalDocumentImport(binding.id, source.id, importAttemptId);
      importFinished.value = true;
      importAttemptId = '';
      await ensureImportPermission(token);
      saveState.value = '附件正文已导入并保存';
      if (typeof editor?.getContent === 'function') {
        snapshotStatus.value = '正在生成 CRM 正文版本';
        await submitSnapshotFromSavedContent(token, true);
      } else {
        snapshotStatus.value =
          '附件已保存到协同文档；当前编辑器未提供正文读取能力，CRM 正文版本尚未生成';
      }
      options?.onImported?.(source.id);
    } catch (cause) {
      if (import.meta.env.DEV) {
        const detail = cause as { code?: unknown; message?: unknown };
        console.error(
          'JitWord import stage failed',
          importStage,
          String(detail?.code || ''),
          String(detail?.message || '').slice(0, 250),
        );
      }
      if (token === generation) stopEditor(toUserMessage(cause, '附件正文导入失败，请重新尝试。'));
    } finally {
      if (token === generation) importing.value = false;
    }
  }

  async function initialize(): Promise<void> {
    const currentGeneration = ++generation;
    const binding = bindingRef;
    const status = statusRef;
    activeBindingId = binding?.id || '';
    loading.value = true;
    importFinished.value = false;
    error.value = '';
    permission.value = null;
    saveState.value = '保存状态待确认';
    canSnapshot.value = false;
    canSaveToCrm.value = false;
    crmSaveBusy.value = false;
    collaborationState.value = '协作者状态待确认';
    connectionState.value = '正在连接文档服务';
    if (
      !binding ||
      !status?.ticketIssuanceEnabled ||
      !status.tenantKey ||
      !status.providerKey ||
      !status.editorUrl ||
      !status.apiBaseUrl ||
      !status.sdkUrl
    ) {
      stopEditor('在线文档服务暂时不可用，请稍后重试。');
      return;
    }
    try {
      if (currentGeneration !== generation || !active) return;
      const initialPermission = await documentBindingsApi.getPermission(binding.id);
      if (!initialPermission.canView) throw new Error('当前账号没有查看该文档的权限。');
      if (currentGeneration !== generation || !active) return;
      permission.value = initialPermission.permission;
      await loadSdk(status.sdkUrl);
      if (currentGeneration !== generation || !active) return;
      if (sourceRef?.importRequired) {
        const attempt = await documentBindingsApi.startLocalDocumentImport(
          binding.id,
          sourceRef.id,
        );
        if (currentGeneration !== generation || !active) {
          await documentBindingsApi.failLocalDocumentImport(
            binding.id,
            sourceRef.id,
            attempt.importAttemptId,
          );
          return;
        }
        importAttemptId = attempt.importAttemptId;
      }
      if (!host.value || !window.JitWord) throw new Error('文档服务未就绪');
      const instance = window.JitWord.createEditor({
        container: host.value,
        editorUrl: status.editorUrl,
        apiBase: status.apiBaseUrl,
        docId: binding.docId,
        documentType: 'document',
        tenantKey: status.tenantKey,
        providerKey: status.providerKey,
        auth: { mode: 'embed-ticket', getEmbedTicket: () => getEmbedTicket(currentGeneration) },
        ui: { theme: 'auto', chrome: 'full', readonly: permission.value !== 'EDIT' },
        debug: { enabled: false },
      });
      editor = instance;
      const current = () => currentGeneration === generation;
      readyTimer = setTimeout(() => {
        if (!current()) return;
        stopEditor('在线文档初始化失败，请联系管理员或稍后重试。文档加载超时。');
      }, 30000);
      const markEditorReady = () => {
        if (!current() || editorReady) return;
        clearTimeout(readyTimer);
        editorReady = true;
        loading.value = false;
        error.value = '';
        connectionState.value = '文档已连接';
        canSnapshot.value = typeof instance.getContent === 'function';
        refreshSaveAvailability(instance);
        if (sourceRef?.importRequired && autoImportGeneration !== currentGeneration) {
          autoImportGeneration = currentGeneration;
          if (permission.value !== 'EDIT') {
            stopEditor('当前账号只能查看该文档，无法修改。');
            return;
          }
          void importLinkedAttachment(instance, currentGeneration);
        }
      };
      instance.on('ready', markEditorReady);
      // The vendor SDK exposes ready() as the handshake Promise. Use both the
      // event and Promise so save availability does not depend on event timing.
      void instance
        .ready?.()
        .then(markEditorReady)
        .catch((cause: unknown) => {
          if (current()) warnEditor(toUserMessage(cause, '在线文档连接失败，请重新连接。'));
        });
      instance.on('error', (payload) => {
        if (!current()) return;
        warnEditor(safeError(payload));
      });
      instance.on('auth.sessionExpired', () => {
        if (!current()) return;
        stopEditor('在线文档访问凭证已失效，请重新打开。');
      });
      instance.on('auth.userDisabled', () => {
        if (!current()) return;
        stopEditor('当前账号的文档访问已停用，请联系管理员');
      });
      instance.on('auth.refreshRequired', () => {
        if (current()) connectionState.value = '正在确认最新访问权限';
      });
      instance.on('permissionChanged', (payload) => {
        if (!current() || !editorReady || !activeSessionIds.size) return;
        const previous = permissionCheckPromise ?? Promise.resolve();
        const check = previous
          .catch(() => undefined)
          .then(() => verifyPermissionChange(instance, currentGeneration, payload));
        permissionCheckPromise = check;
        void check.finally(() => {
          if (permissionCheckPromise === check) permissionCheckPromise = null;
        });
      });
      instance.on('connectionChanged', () => {
        if (current()) connectionState.value = '文档连接状态已更新';
      });
      instance.on('onlineUsersChanged', () => {
        if (current()) collaborationState.value = '协作者已更新，可在编辑器中查看';
      });
      instance.on('saveStateChanged', (payload) => {
        if (!current()) return;
        const state = (payload as { saveStatus?: unknown } | null)?.saveStatus;
        saveState.value =
          state === 'saving'
            ? '正在保存'
            : state === 'saved'
              ? '在线文档已保存'
              : state === 'error'
                ? '保存异常，请保留内容并检查网络'
                : '保存状态已更新，请留意编辑器提示';

        // JitWord's initial/idle saved signal is ignored. A confirmed save creates a CRM
        // version only when contentChanged has advanced the editor revision.
        if (state === 'saved') {
          if (manualSaveInProgress) {
            snapshotStatus.value = '在线文档已保存，正在核验正文并正式入库';
          } else if (!editorReady) {
            snapshotStatus.value = '等待文档连接完成后核验保存状态';
          } else if (!importing.value && editorContentRevision > editorPersistedRevision) {
            editorSavedRevision = editorContentRevision;
            snapshotStatus.value = 'JitWord 已保存，DocCRM 正在自动核验并入库';
            void persistAutoSnapshot(currentGeneration);
          } else if (!importing.value) {
            snapshotStatus.value = '在线文档已保存，当前正文已与正式版本同步';
          }
        } else if (state === 'saving' || state === 'error') {
          if (state === 'error') {
            if (manualSaveInProgress) manualSaveFailed = true;
            snapshotStatus.value = manualSaveInProgress
              ? 'JitWord 保存失败，CRM 未执行正式入库'
              : '在线文档保存失败，请检查网络后重试';
          }
        }
      });
      instance.on('contentChanged', () => {
        if (!current()) return;
        editorContentRevision += 1;
        saveState.value = '文档内容已修改，等待 JitWord 保存';
      });
    } catch (cause) {
      if (currentGeneration === generation) {
        stopEditor(toUserMessage(cause, '在线文档初始化失败，请联系管理员或稍后重试。'));
      }
    }
  }

  function reconnect() {
    const token = ++transition;
    void cleanup().then(() => {
      if (token === transition && active) void initialize();
    });
  }

  function start(
    binding: BusinessDocumentBinding,
    status: JitwordStatus,
    source: LocalDocumentImportSource | null,
  ) {
    if (bindingRef?.id !== binding.id) {
      lastPersistedContentJson = '';
      snapshotStatus.value = '点击右上角「保存入库」按钮，保存正文并生成 CRM 正式版本';
      snapshotRequest.value = null;
    }
    active = true;
    bindingRef = binding;
    statusRef = status;
    sourceRef = source;
    void initialize();
  }

  async function dispose(): Promise<void> {
    active = false;
    transition += 1;
    await cleanup();
  }

  onBeforeUnmount(() => {
    void dispose();
  });

  return {
    host,
    loading,
    importing,
    error,
    permission,
    connectionState,
    saveState,
    collaborationState,
    snapshotStatus,
    snapshotRequest,
    snapshotBusy,
    crmSaveBusy,
    canSnapshot,
    canSaveToCrm,
    saveToCrm,
    hasUnpersistedChanges,
    saveBeforeLeave,
    importFinished,
    start,
    reconnect,
    dispose,
  };
}
