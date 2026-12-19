import { BadRequestException, Logger } from '@nestjs/common';

type ReamModule = typeof import('reamkit');
let reamPromise: Promise<ReamModule> | null = null;
const logger = new Logger('DocConversion');

/** Same conversion path as e-docs; keep the uploaded DOC bytes as the original. */
export async function convertDocToDocx(buffer: Buffer): Promise<Buffer> {
  try {
    if (!reamPromise) {
      // Native dynamic import is required for this ESM dependency in the CJS API.
      const nativeImport = new Function('specifier', 'return import(specifier)') as (
        name: string,
      ) => Promise<ReamModule>;
      reamPromise = nativeImport('reamkit').catch((error) => {
        reamPromise = null;
        throw error;
      });
    }
    const { Ream } = await reamPromise;
    const parsed = Ream.parse(new Uint8Array(buffer));
    if (parsed.format === 'docx') return buffer;
    if (parsed.format !== 'doc') throw new Error('Unsupported Word format');
    const result = Buffer.from(await parsed.convert('docx'));
    if (!result.length || result.length > 10 * 1024 * 1024)
      throw new Error('Invalid converted size');
    return result;
  } catch (error) {
    logger.warn({
      stage: 'doc-conversion',
      message: error instanceof Error ? error.message : String(error),
    });
    throw new BadRequestException('旧版 Word 文档暂时无法转换，请另存为 DOCX 后上传。');
  }
}
