import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';
import { documentFormat, parseDocument } from './document-parser';
// Adapted from MedDoc document-version.service.ts::diffLines.
export interface DiffLine {
  type: 'equal' | 'add' | 'remove';
  text: string;
  leftLine: number | null;
  rightLine: number | null;
}

const MAX_DIFF_LINES = 1800;

export function diffLines(left: string[], right: string[]): DiffLine[] {
  if (left.length > MAX_DIFF_LINES || right.length > MAX_DIFF_LINES) {
    throw new BadRequestException('版本内容行数过多，无法在线比较');
  }
  const m = left.length;
  const n = right.length;
  const table: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      table[i][j] =
        left[i] === right[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const changes: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (left[i] === right[j]) {
      changes.push({ type: 'equal', text: left[i], leftLine: i + 1, rightLine: j + 1 });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      changes.push({ type: 'remove', text: left[i], leftLine: i + 1, rightLine: null });
      i += 1;
    } else {
      changes.push({ type: 'add', text: right[j], leftLine: null, rightLine: j + 1 });
      j += 1;
    }
  }
  while (i < m) {
    changes.push({ type: 'remove', text: left[i], leftLine: i + 1, rightLine: null });
    i += 1;
  }
  while (j < n) {
    changes.push({ type: 'add', text: right[j], leftLine: null, rightLine: j + 1 });
    j += 1;
  }
  return changes;
}

export const sha256 = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');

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

/** Parse the exact ProseMirror document returned by JitWord; never infer a revision ID. */
export function parseEditorContentJson(contentJson: string): {
  document: Record<string, unknown>;
  text: string;
} {
  if (Buffer.byteLength(contentJson, 'utf8') > 8 * 1024 * 1024)
    throw new BadRequestException(
      '\u7f16\u8f91\u5668\u6b63\u6587\u8d85\u8fc7\u5b89\u5168\u9650\u5236',
    );
  let document: unknown;
  try {
    document = JSON.parse(contentJson) as unknown;
  } catch {
    throw new BadRequestException(
      '\u7f16\u8f91\u5668\u6b63\u6587\u4e0d\u662f\u6709\u6548\u7684 JSON \u6587\u6863',
    );
  }
  if (
    !document ||
    typeof document !== 'object' ||
    Array.isArray(document) ||
    (document as { type?: unknown }).type !== 'doc'
  )
    throw new BadRequestException(
      '\u7f16\u8f91\u5668\u6b63\u6587\u683c\u5f0f\u65e0\u6548\uff0c\u7f3a\u5c11\u6587\u6863\u6839\u8282\u70b9',
    );
  const text = editorContentText(document);
  return { document: document as Record<string, unknown>, text };
}

/** Extract text from supported ProseMirror blocks while retaining paragraph/list/table order. */
export function editorContentText(input: unknown): string {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    (input as { type?: unknown }).type !== 'doc'
  )
    throw new BadRequestException('\u7f16\u8f91\u5668\u6b63\u6587\u683c\u5f0f\u65e0\u6548');
  const paragraphs: string[] = [];
  let visited = 0;
  const walk = (node: unknown, depth: number): string => {
    if (!node || typeof node !== 'object' || Array.isArray(node) || depth > 40 || ++visited > 20000)
      throw new BadRequestException(
        '\u7f16\u8f91\u5668\u6b63\u6587\u7ed3\u6784\u8d85\u51fa\u6838\u9a8c\u9650\u5236',
      );
    const n = node as { type?: unknown; text?: unknown; content?: unknown };
    if (n.type === 'text') {
      if (typeof n.text !== 'string') throw new BadRequestException('Invalid editor text node');
      return n.text;
    }
    if (n.type === 'hardBreak' || n.type === 'pageBreak') return '\n';
    if (EDITOR_EMPTY_NODES.has(String(n.type))) return '';
    if (!EDITOR_CONTAINER_NODES.has(String(n.type)))
      throw new BadRequestException(
        '\u7f16\u8f91\u5668\u6b63\u6587\u5305\u542b\u6682\u4e0d\u652f\u6301\u6838\u9a8c\u7684\u5185\u5bb9\u7ed3\u6784',
      );
    if (n.content !== undefined && !Array.isArray(n.content))
      throw new BadRequestException(
        '\u7f16\u8f91\u5668\u6b63\u6587\u5b50\u8282\u70b9\u683c\u5f0f\u65e0\u6548',
      );
    const text = ((n.content as unknown[] | undefined) ?? [])
      .map((child) => walk(child, depth + 1))
      .join('');
    if (n.type === 'paragraph' || n.type === 'heading') paragraphs.push(text.trim());
    return text;
  };
  walk(input, 0);
  const text = paragraphs.filter(Boolean).join('\n');
  if (!text || text.length > 200000)
    throw new BadRequestException(
      '\u7f16\u8f91\u5668\u6b63\u6587\u4e3a\u7a7a\u6216\u8d85\u8fc7\u957f\u5ea6\u9650\u5236',
    );
  return text;
}
export function inspectSnapshot(bytes: Buffer) {
  try {
    documentFormat('snapshot.docx', bytes);
    const chunks = parseDocument('docx', bytes);
    // parseDocument bounds archive expansion and rejects unsafe XML/embedded objects.
    const files = unzipSync(bytes, {
      filter: (e) => ['word/document.xml', '[Content_Types].xml', '_rels/.rels'].includes(e.name),
    });
    if (!files['[Content_Types].xml'] || !files['_rels/.rels']) throw Error('Incomplete package');
    const types = new TextDecoder('utf-8', { fatal: true }).decode(files['[Content_Types].xml']);
    const rels = new TextDecoder('utf-8', { fatal: true }).decode(files['_rels/.rels']);
    if (
      !types.includes(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
      ) ||
      !rels.includes('relationships/officeDocument')
    )
      throw Error('Invalid DOCX package');
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(files['word/document.xml']);
    if (
      !xml.includes('http://schemas.openxmlformats.org/wordprocessingml/2006/main') ||
      !/<w:document\b/.test(xml) ||
      !/<w:body\b/.test(xml)
    )
      throw Error('Invalid Word body');
    // Verify readable body text while preserving JitWord-rendered tables and images; block OLE, tracked changes and fields.
    if (/<w:(?:object|ins|del|fldChar|instrText)\b/i.test(xml)) throw Error('Unsupported body');
    const text = chunks.map((c) => c.text).join('\n');
    if (!text.trim()) throw Error('Empty body');
    return {
      text,
      sha256: sha256(bytes),
      bodyHash: sha256(files['word/document.xml']),
      byteSize: bytes.length,
    };
  } catch {
    throw new ConflictException('正文格式无效、超出限制或包含暂不支持核验的复杂内容');
  }
}
export function comparableText(text: string) {
  return text.normalize('NFC').replace(/\r\n?/g, '\n').trim();
}
