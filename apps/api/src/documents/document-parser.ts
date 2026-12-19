import { extname } from 'node:path';
import { TextDecoder } from 'node:util';
import { unzipSync } from 'fflate';
import { SaxesParser } from 'saxes';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_CHARACTERS = 2_000_000;
export interface ParsedChunk {
  ordinal: number;
  locator: string;
  text: string;
}
export class DocumentParseError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export function documentFormat(name: string, bytes: Buffer): 'txt' | 'doc' | 'docx' | 'xlsx' {
  const extension = extname(name).toLowerCase().slice(1);
  if (!['txt', 'doc', 'docx', 'xlsx'].includes(extension))
    throw new DocumentParseError('UNSUPPORTED_FORMAT');
  if (!bytes.length || bytes.length > MAX_DOCUMENT_BYTES)
    throw new DocumentParseError('INVALID_SIZE');
  if (extension === 'doc') {
    const ole = Buffer.from('d0cf11e0a1b11ae1', 'hex');
    if (
      !bytes.subarray(0, 8).equals(ole) &&
      (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50)
    )
      throw new DocumentParseError('INVALID_SIGNATURE');
    return 'doc';
  }
  if (extension !== 'txt' && (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50))
    throw new DocumentParseError('INVALID_SIGNATURE');
  if (extension === 'txt') decode(bytes);
  return extension as 'txt' | 'doc' | 'docx' | 'xlsx';
}

function decode(bytes: Uint8Array): string {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    for (const char of text) {
      const code = char.charCodeAt(0);
      if (code < 32 && ![9, 10, 13].includes(code)) throw new Error('binary');
    }
    return text;
  } catch {
    throw new DocumentParseError('INVALID_UTF8');
  }
}

// No external entities, macros, scripts, formulas, remote links or embedded files are executed.
function xmlEvents(
  xml: string,
  open: (name: string, attributes: Record<string, string>) => void,
  text: (value: string) => void,
  close: (name: string) => void,
) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new DocumentParseError('UNSAFE_XML');
  const parser = new SaxesParser({ xmlns: false });
  parser.on('opentag', (tag) => open(tag.name.split(':').pop()!, tag.attributes));
  parser.on('text', text);
  parser.on('cdata', text);
  parser.on('closetag', (tag) => close(tag.name.split(':').pop()!));
  parser.write(xml).close();
}

export function parseDocument(
  format: 'txt' | 'doc' | 'docx' | 'xlsx',
  bytes: Buffer,
): ParsedChunk[] {
  if (format === 'doc') throw new DocumentParseError('DOC_CONVERSION_REQUIRED');
  const chunks: ParsedChunk[] = [];
  let characters = 0;
  function append(text: string, locator: string) {
    text = text.replace(/\r\n?/g, '\n').trim();
    characters += text.length;
    if (characters > MAX_TEXT_CHARACTERS) throw new DocumentParseError('TEXT_LIMIT');
    for (let offset = 0; offset < text.length;) {
      let end = Math.min(offset + 1500, text.length);
      if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
      chunks.push({
        ordinal: chunks.length,
        locator: locator + (offset ? ` · 字符 ${offset + 1}` : ''),
        text: text.slice(offset, end),
      });
      if (chunks.length > 10000) throw new DocumentParseError('CHUNK_LIMIT');
      offset = end;
    }
  }
  try {
    if (format === 'txt') {
      const lines = decode(bytes).split(/\r\n?|\n/);
      let block = '';
      let start = 1;
      for (let i = 0; i < lines.length; i++) {
        if (block.length + lines[i].length > 1500 && block) {
          append(block, `第 ${start}–${i} 行`);
          block = '';
          start = i + 1;
        }
        block += lines[i] + '\n';
      }
      append(block, `第 ${start}–${lines.length} 行`);
    } else {
      let expanded = 0;
      let entries = 0;
      const seen = new Set<string>();
      const files = unzipSync(bytes, {
        filter: (entry) => {
          if (
            ++entries > 2000 ||
            entry.name.includes('..') ||
            entry.name.startsWith('/') ||
            entry.name.includes('\\') ||
            seen.has(entry.name)
          )
            throw new DocumentParseError('UNSAFE_ARCHIVE');
          seen.add(entry.name);
          expanded += entry.originalSize;
          if (
            expanded > MAX_EXPANDED_BYTES ||
            entry.originalSize > MAX_EXPANDED_BYTES ||
            entry.size > MAX_DOCUMENT_BYTES
          )
            throw new DocumentParseError('ARCHIVE_LIMIT');
          if (/vbaProject|activeX|embeddings/i.test(entry.name))
            throw new DocumentParseError('UNSAFE_ARCHIVE');
          return format === 'docx'
            ? entry.name === 'word/document.xml'
            : /^xl\/(sharedStrings.xml|worksheets\/sheet\d+\.xml)$/.test(entry.name);
        },
      });
      if (format === 'docx') {
        if (!files['word/document.xml']) throw new DocumentParseError('INVALID_PACKAGE');
        let paragraph = '';
        let inText = false;
        let index = 0;
        xmlEvents(
          decode(files['word/document.xml']),
          (name) => {
            if (name === 't') inText = true;
            if (name === 'tab') paragraph += '\t';
            if (name === 'br') paragraph += '\n';
          },
          (text) => {
            if (inText) paragraph += text;
          },
          (name) => {
            if (name === 't') inText = false;
            if (name === 'p') {
              append(paragraph, `第 ${++index} 段`);
              paragraph = '';
            }
          },
        );
      } else {
        const shared: string[] = [];
        let sharedText = '';
        let inText = false;
        if (files['xl/sharedStrings.xml'])
          xmlEvents(
            decode(files['xl/sharedStrings.xml']),
            (name) => {
              if (name === 'si') sharedText = '';
              if (name === 't') inText = true;
            },
            (text) => {
              if (inText) sharedText += text;
            },
            (name) => {
              if (name === 't') inText = false;
              if (name === 'si') shared.push(sharedText);
            },
          );
        const sheets = Object.keys(files)
          .filter((name) => name.startsWith('xl/worksheets/'))
          .sort();
        if (!sheets.length) throw new DocumentParseError('INVALID_PACKAGE');
        for (const sheet of sheets) {
          let cell = '';
          let type = '';
          let reference = '';
          let capture = false;
          xmlEvents(
            decode(files[sheet]),
            (name, attributes) => {
              if (name === 'c') {
                cell = '';
                type = attributes.t || '';
                reference = attributes.r || '';
              }
              if (name === 'v' || name === 't') capture = true;
            },
            (text) => {
              if (capture) cell += text;
            },
            (name) => {
              if (name === 'v' || name === 't') capture = false;
              if (name === 'c')
                append(
                  type === 's' ? (shared[Number(cell)] ?? '') : cell,
                  `${sheet.split('/').pop()} · ${reference}`,
                );
            },
          );
        }
      }
    }
    if (!chunks.length) throw new DocumentParseError('NO_TEXT');
    if (chunks.length > 10000) throw new DocumentParseError('CHUNK_LIMIT');
    return chunks;
  } catch (error) {
    if (error instanceof DocumentParseError) throw error;
    throw new DocumentParseError('MALFORMED_DOCUMENT');
  }
}
