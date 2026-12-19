export type EditorHandle = JitwordEditorInstance;

declare global {
  interface JitwordEditorInstance {
    on(event: string, handler: (payload?: unknown) => void): void;
    destroy(): void | Promise<void>;
    ready?(): Promise<unknown>;
    save?(): Promise<unknown>;
    getPermission?(): Promise<unknown>;
    setReadonly?(readonly: boolean): Promise<unknown>;
    getContent?(): Promise<unknown>;
    importDocx?(options: {
      content: Blob;
      fileName: string;
      mode: 'replace';
      timeout: number;
    }): Promise<unknown>;
  }

  interface JitwordSdk {
    createEditor(config: {
      container: HTMLElement | string;
      editorUrl: string;
      apiBase: string;
      docId: string;
      documentType: 'document';
      tenantKey: string;
      providerKey: string;
      auth: {
        mode: 'embed-ticket';
        getEmbedTicket: () => Promise<string>;
      };
      ui: { theme: 'auto'; chrome: 'toolbar' | 'full'; readonly?: boolean };
      debug: { enabled: boolean };
    }): JitwordEditorInstance;
  }

  interface Window {
    JitWord?: JitwordSdk;
    __jitwordSdkPromise?: Promise<void>;
  }
}
