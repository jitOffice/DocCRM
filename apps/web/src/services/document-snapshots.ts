import type { AxiosRequestConfig } from 'axios';
import { apiGet, apiPost, http } from './http';
export interface Snapshot {
  id: string;
  version: number;
  sha256: string;
  byteSize: number;
  createdByName: string;
  createdAt: string;
  source: string;
  current: boolean;
  text?: string;
}
export interface SaveRequest {
  id: string;
  status: string;
  seq: number;
  version: number | null;
  attempts: number;
}
export interface BusinessComment {
  id: string;
  snapshotId: string;
  parentId: string | null;
  quote: string;
  start: number;
  body: string;
  createdByName: string;
  createdAt: string;
}
/**
 * Generate an idempotency key without requiring a secure browser context.
 * crypto.randomUUID() is unavailable on private-LAN HTTP origins; getRandomValues()
 * is supported there and produces a standard UUID v4. The fallback is only an
 * idempotency identifier, never an authentication or authorization secret.
 */
export function createSnapshotEventKey(): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

const base = (binding: string) => '/documents/bindings/' + binding + '/snapshots';
export const snapshotsApi = {
  list: (binding: string, config?: AxiosRequestConfig) =>
    apiGet<{ items: Snapshot[]; currentVersion: number }>(base(binding), config),
  detail: (binding: string, id: string) =>
    apiGet<Snapshot & { text: string }>(base(binding) + '/' + id),
  file: async (binding: string, id: string) => {
    const response = await http.get(base(binding) + '/' + id + '/file', {
      responseType: 'blob',
    });
    return response.data as Blob;
  },
  diff: (binding: string, from: string, to: string) =>
    apiGet<{ changes: { type: string; text: string }[] }>(base(binding) + '/diff', {
      params: { from, to },
    }),
  restore: (binding: string, id: string, expectedCurrentVersion: number) =>
    apiPost<{ message: string }>(base(binding) + '/' + id + '/restore', { expectedCurrentVersion }),
  save: (binding: string, expectedText: string, eventKey: string, contentJson?: string) =>
    apiPost<SaveRequest>(base(binding) + '/save', { expectedText, eventKey, contentJson }),
  status: (binding: string, id: string) => apiGet<SaveRequest>(base(binding) + '/requests/' + id),
  retry: (binding: string, id: string) =>
    apiPost<SaveRequest>(base(binding) + '/requests/' + id + '/retry'),
  comments: (binding: string, id: string) =>
    apiGet<{ items: BusinessComment[] }>(base(binding) + '/' + id + '/comments'),
  comment: (
    binding: string,
    body: { snapshotId: string; parentId?: string; quote: string; start: number; body: string },
  ) => apiPost<BusinessComment>(base(binding) + '/comments', body),
};
const EDITOR_CONTAINER_NODES = new Set([
  'doc',
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'table',
  'tableRow',
  'tableCell',
  'tableHeader',
  'taskList',
  'taskItem',
  'bullet_list',
  'ordered_list',
  'list_item',
]);
const EDITOR_EMPTY_NODES = new Set([
  'hardBreak',
  'horizontalRule',
  'pageBreak',
  'image',
  'imageBlock',
]);

function findEditorDocument(
  input: unknown,
  depth: number,
  visited: WeakSet<object>,
): Record<string, unknown> | null {
  if (depth > 8 || input == null) return null;
  let value: unknown = input;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value) || visited.has(value))
    return null;
  visited.add(value);
  const record = value as Record<string, unknown>;
  if (record.type === 'doc') return record;

  // Match JitArchives' proven SDK response handling: inspect each known wrapper
  // independently instead of stopping at the first present-but-empty json field.
  for (const key of ['result', 'content', 'data', 'doc', 'json']) {
    const document = findEditorDocument(record[key], depth + 1, visited);
    if (document) return document;
  }
  return null;
}

function editorDocument(input: unknown): Record<string, unknown> {
  const document = findEditorDocument(input, 0, new WeakSet<object>());
  if (!document) throw Error('Editor did not return a ProseMirror document');
  return document;
}

function editorDocumentText(document: Record<string, unknown>): string {
  const paragraphs: string[] = [];
  let visited = 0;
  const walk = (node: unknown, depth: number): string => {
    if (!node || typeof node !== 'object' || Array.isArray(node) || depth > 40 || ++visited > 20000)
      throw Error('Editor content exceeds verification limits');
    const n = node as { type?: unknown; text?: unknown; content?: unknown };
    if (n.type === 'text') {
      if (typeof n.text !== 'string') throw Error('Invalid editor text node');
      return n.text;
    }
    if (n.type === 'hardBreak' || n.type === 'pageBreak') return '\n';
    if (EDITOR_EMPTY_NODES.has(String(n.type))) return '';
    if (!EDITOR_CONTAINER_NODES.has(String(n.type)))
      throw Error('Unsupported editor content structure');
    if (n.content !== undefined && !Array.isArray(n.content))
      throw Error('Invalid editor child nodes');
    const text = ((n.content as unknown[] | undefined) ?? [])
      .map((child) => walk(child, depth + 1))
      .join('');
    if (n.type === 'paragraph' || n.type === 'heading') paragraphs.push(text.trim());
    return text;
  };
  walk(document, 0);
  const text = paragraphs.filter(Boolean).join('\n');
  if (!text || text.length > 200000) throw Error('Editor content is empty or too large');
  return text;
}

/** Extract the exact ProseMirror doc JSON; retain lists/tables/images rather than flattening them away. */
export function snapshotEditorJson(input: unknown): string {
  const document = editorDocument(input);
  editorDocumentText(document);
  const json = JSON.stringify(document);
  if (new TextEncoder().encode(json).byteLength > 8 * 1024 * 1024)
    throw Error('Editor content is too large');
  return json;
}
export function snapshotEditorText(input: unknown): string {
  return editorDocumentText(editorDocument(input));
}
