import { UnsupportedMediaTypeException } from '@nestjs/common';
import { extname } from 'node:path';

export interface PreviewFormat {
  extension: string;
  delivery: 'sdk' | 'image';
  mimeType: string;
}

/** Ported from e-docs archives/preview.file.ts, reading the already verified byte buffer. */
export function classifyPreview(bytes: Buffer, name: string): PreviewFormat {
  const extension = extname(name).slice(1).toLowerCase();
  const sdk = (actual: string): PreviewFormat => {
    if (extension !== actual)
      throw new UnsupportedMediaTypeException(
        '文件内容与格式不一致，无法在线预览，请下载原始附件核对',
      );
    if (bytes.length > (['txt', 'md', 'html'].includes(actual) ? 10 : 50) * 1024 * 1024)
      throw new UnsupportedMediaTypeException('文件过大，无法在线预览，请下载原始附件查看');
    return { extension: actual, delivery: 'sdk', mimeType: 'application/octet-stream' };
  };
  if (bytes.subarray(0, 4).equals(Buffer.from('%PDF'))) return sdk('pdf');
  const image = (exts: string[], mimeType: string): PreviewFormat => {
    if (!exts.includes(extension))
      throw new UnsupportedMediaTypeException('图片内容与格式不一致，请下载原始附件核对');
    return { extension, delivery: 'image', mimeType };
  };
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
    return image(['png'], 'image/png');
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')))
    return image(['jpg', 'jpeg'], 'image/jpeg');
  if (['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString()))
    return image(['gif'], 'image/gif');
  if (bytes.subarray(0, 2).toString() === 'BM') return image(['bmp'], 'image/bmp');
  if (bytes.subarray(0, 4).equals(Buffer.from('504b0304', 'hex'))) {
    const entries = new Set(zipNames(bytes).map((s) => s.toLowerCase()));
    if (entries.has('[content_types].xml') && entries.has('_rels/.rels')) {
      if (entries.has('word/document.xml')) return sdk('docx');
      if (entries.has('xl/workbook.xml')) return sdk('xlsx');
      if (entries.has('ppt/presentation.xml')) return sdk('pptx');
    }
    if (entries.has('ofd.xml') && [...entries].some((s) => /^doc_\d+\/document\.xml$/.test(s)))
      return sdk('ofd');
    throw new UnsupportedMediaTypeException('文档结构不完整或格式不受支持，请下载原始附件查看');
  }
  if (['doc', 'xls', 'ppt'].includes(extension))
    throw new UnsupportedMediaTypeException(
      '旧版 Office 文件暂不支持在线预览，请下载原始附件，或另存为 DOCX、XLSX、PPTX 后上传',
    );
  if (['txt', 'md', 'html'].includes(extension) && bytes.length) {
    // Active content is only passed as bytes to the Preview SDK, never rendered as HTML.
    if (!bytes.includes(0)) return sdk(extension);
  }
  throw new UnsupportedMediaTypeException('该文件格式暂不支持在线预览，请下载原始附件查看');
}

function zipNames(bytes: Buffer): string[] {
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (
      bytes.readUInt32LE(i) !== 0x06054b50 ||
      i + 22 + bytes.readUInt16LE(i + 20) !== bytes.length
    )
      continue;
    const count = bytes.readUInt16LE(i + 10),
      size = bytes.readUInt32LE(i + 12);
    let p = bytes.readUInt32LE(i + 16);
    const end = p + size;
    if (count > 2000 || end > i || size > 2 * 1024 * 1024) return [];
    const names: string[] = [];
    for (let n = 0; n < count; n++) {
      if (p + 46 > end || bytes.readUInt32LE(p) !== 0x02014b50) return [];
      const len = bytes.readUInt16LE(p + 28);
      const next = p + 46 + len + bytes.readUInt16LE(p + 30) + bytes.readUInt16LE(p + 32);
      if (next > end) return [];
      const name = bytes.toString('utf8', p + 46, p + 46 + len);
      if (name.includes('..') || name.includes('\\') || name.startsWith('/')) return [];
      names.push(name);
      p = next;
    }
    return p === end ? names : [];
  }
  return [];
}
