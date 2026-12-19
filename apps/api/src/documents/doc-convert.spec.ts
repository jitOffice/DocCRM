import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { documentFormat } from './document-parser';

describe('legacy DOC attachment conversion', () => {
  it('accepts a binary DOC signature and rejects unrelated binary data', () => {
    expect(documentFormat('协议.doc', Buffer.from('d0cf11e0a1b11ae100', 'hex'))).toBe('doc');
    expect(() => documentFormat('协议.doc', Buffer.from('invalid binary'))).toThrow(
      'INVALID_SIGNATURE',
    );
  });
  it('converts the real binary DOC fixture used by e-docs into readable DOCX', () => {
    // Use native Node for the ESM converter, as the running API does.
    const script = `
      const fs = require('node:fs');
      const { convertDocToDocx } = require('./src/documents/doc-convert');
      const { parseDocument } = require('./src/documents/document-parser');
      convertDocToDocx(fs.readFileSync('./test/fixtures/sample.doc')).then(bytes => {
        if (bytes.readUInt32LE(0) !== 0x04034b50) throw Error('Not DOCX');
        if (!parseDocument('docx', bytes).some(chunk => chunk.text.length > 0)) throw Error('Empty');
        console.log('DOC_CONVERSION_VERIFIED');
      }).catch(() => { process.exitCode = 1; });
    `;
    const output = execFileSync(
      process.execPath,
      [require.resolve('ts-node/dist/bin.js'), '--transpile-only', '-e', script],
      {
        cwd: resolve(__dirname, '../..'),
        encoding: 'utf8',
        timeout: 30000,
        windowsHide: true,
      },
    );
    expect(output).toContain('DOC_CONVERSION_VERIFIED');
  }, 35000);
});
