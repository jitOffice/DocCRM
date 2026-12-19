import { strToU8, zipSync } from 'fflate';
import { documentFormat, MAX_DOCUMENT_BYTES, parseDocument } from './document-parser';

const docx = (xml: string) => Buffer.from(zipSync({ 'word/document.xml': strToU8(xml) }));
describe('local document parser security and evidence', () => {
  it('accepts UTF-8 text and keeps source line locations', () => {
    expect(documentFormat('会议纪要.TXT', Buffer.from('客户预算'))).toBe('txt');
    expect(parseDocument('txt', Buffer.from('客户预算\r\n付款周期为三十天。'))).toEqual([
      { ordinal: 0, locator: '第 1–2 行', text: '客户预算\n付款周期为三十天。' },
    ]);
  });
  it.each(['file.pdf', 'file.exe', 'file.docm', 'file.xlsm', 'file.txt.exe'])(
    'rejects unsupported format %s',
    (name) => {
      expect(() => documentFormat(name, Buffer.from('content'))).toThrow('UNSUPPORTED_FORMAT');
    },
  );
  it('rejects binary, invalid UTF-8, short ZIP signatures and oversized uploads', () => {
    expect(() => documentFormat('data.txt', Buffer.from([0xff, 0xfe]))).toThrow('INVALID_UTF8');
    expect(() => documentFormat('data.txt', Buffer.from([0]))).toThrow('INVALID_UTF8');
    expect(() => documentFormat('data.docx', Buffer.from([1]))).toThrow('INVALID_SIGNATURE');
    expect(() => documentFormat('data.txt', Buffer.alloc(MAX_DOCUMENT_BYTES + 1))).toThrow(
      'INVALID_SIZE',
    );
  });
  it('extracts DOCX paragraphs and XML entities with stable source positions', () => {
    const chunks = parseDocument(
      'docx',
      docx(
        '<w:document xmlns:w="urn:test"><w:body><w:p><w:r><w:t>客户预算 &amp; 合同</w:t></w:r></w:p><w:p><w:r><w:t>付款周期</w:t></w:r></w:p></w:body></w:document>',
      ),
    );
    expect(chunks.map((c) => c.text)).toEqual(['客户预算 & 合同', '付款周期']);
    expect(chunks[1].locator).toBe('第 2 段');
  });
  it('rejects external entities, malformed XML, macros, traversal and decompression bombs', () => {
    expect(() =>
      parseDocument(
        'docx',
        docx('<!DOCTYPE d [<!ENTITY x SYSTEM "file:///etc/passwd">]><d>&x;</d>'),
      ),
    ).toThrow('UNSAFE_XML');
    expect(() => parseDocument('docx', docx('<root><broken></root>'))).toThrow(
      'MALFORMED_DOCUMENT',
    );
    for (const name of ['word/vbaProject.bin', '../escape.xml']) {
      expect(() =>
        parseDocument(
          'docx',
          Buffer.from(zipSync({ 'word/document.xml': strToU8('<root/>'), [name]: strToU8('bad') })),
        ),
      ).toThrow('UNSAFE_ARCHIVE');
    }
    expect(() =>
      parseDocument(
        'docx',
        Buffer.from(zipSync({ 'word/document.xml': new Uint8Array(21 * 1024 * 1024) })),
      ),
    ).toThrow('ARCHIVE_LIMIT');
  });
  it('extracts XLSX shared/inline strings and cached values without executing formulas', () => {
    const bytes = Buffer.from(
      zipSync({
        'xl/sharedStrings.xml': strToU8('<sst><si><t>付款周期</t></si></sst>'),
        'xl/worksheets/sheet1.xml': strToU8(
          '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>三十天</t></is></c><c r="C1"><f>WEBSERVICE("https://invalid")</f><v>30</v></c></row></sheetData></worksheet>',
        ),
      }),
    );
    const result = parseDocument('xlsx', bytes);
    expect(result.map((c) => c.text)).toEqual(['付款周期', '三十天', '30']);
    expect(result[1].locator).toBe('sheet1.xml · B1');
  });
  it('keeps surrogate pairs intact when splitting long text', () => {
    const value = 'a'.repeat(1499) + '😀' + 'b'.repeat(1600);
    const result = parseDocument('txt', Buffer.from(value));
    expect(result.map((c) => c.text).join('')).toBe(value);
    expect(result.every((c) => c.text.length <= 1500)).toBe(true);
  });
  it('reports empty and structurally invalid documents rather than inventing text', () => {
    expect(() => parseDocument('txt', Buffer.from(' \n\n'))).toThrow('NO_TEXT');
    expect(() =>
      parseDocument('docx', Buffer.from(zipSync({ 'file.txt': strToU8('text') }))),
    ).toThrow('INVALID_PACKAGE');
  });
});
