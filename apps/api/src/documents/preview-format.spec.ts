import { classifyPreview } from './preview-format';
import { strToU8, zipSync } from 'fflate';
describe('Preview byte validation from reference e-docs implementation', () => {
  it.each(['docx', 'xlsx', 'pptx', 'ofd'])('recognizes real %s package structure', (ext) => {
    const main: Record<string, string> = {
      docx: 'word/document.xml',
      xlsx: 'xl/workbook.xml',
      pptx: 'ppt/presentation.xml',
      ofd: 'Doc_0/Document.xml',
    };
    const parts: Record<string, Uint8Array> = {};
    if (ext === 'ofd') {
      parts['OFD.xml'] = strToU8('<ofd/>');
    } else {
      parts['[Content_Types].xml'] = strToU8('<Types/>');
      parts['_rels/.rels'] = strToU8('<Relationships/>');
    }
    const bytes = Buffer.from(zipSync({ ...parts, [main[ext]]: strToU8('<root/>') }));
    expect(classifyPreview(bytes, 'test.' + ext)).toMatchObject({
      extension: ext,
      delivery: 'sdk',
    });
    expect(() => classifyPreview(bytes, 'spoof.txt')).toThrow('不一致');
  });
  it('rejects ZIP containers without the required Office structure', () => {
    const bytes = Buffer.from(zipSync({ 'word/document.xml': strToU8('<x/>') }));
    expect(() => classifyPreview(bytes, 'fake.docx')).toThrow('结构不完整');
  });
  it.each(['txt', 'md', 'html'])('keeps %s as bytes and never serves active text MIME', (ext) => {
    expect(classifyPreview(Buffer.from('<script>alert(1)</script>'), 'safe.' + ext).mimeType).toBe(
      'application/octet-stream',
    );
  });
  it('uses SDK for PDF and the reference native image channel for PNG', () => {
    expect(classifyPreview(Buffer.from('%PDF-1.7'), 'a.pdf').delivery).toBe('sdk');
    expect(classifyPreview(Buffer.from('89504e470d0a1a0a00000000', 'hex'), 'a.png')).toMatchObject({
      delivery: 'image',
      mimeType: 'image/png',
    });
  });
  it('rejects legacy Office, SVG, binary text and oversized text', () => {
    for (const name of ['a.doc', 'a.svg', 'a.txt'])
      expect(() => classifyPreview(Buffer.from([0, 1, 2, 3]), name)).toThrow();
    expect(() => classifyPreview(Buffer.alloc(10 * 1024 * 1024 + 1, 65), 'large.txt')).toThrow(
      '过大',
    );
  });
});
