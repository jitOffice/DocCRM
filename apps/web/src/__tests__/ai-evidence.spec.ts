import { describe, expect, it } from 'vitest';
import type { AiEvidence } from '@/services/ai';
import { buildAiEvidencePresentation, normalizeAiAnswerReferences } from '@/utils/ai-evidence';

function documentEvidence(ref: string, chunkId: string, ordinal: number, version = 1): AiEvidence {
  return {
    ref,
    sourceType: 'document',
    documentId: 'doc-1',
    chunkId,
    ordinal,
    name: '年度服务合同.docx',
    locator: '第 ' + ordinal + ' 段',
    version,
    businessType: 'contract',
    businessId: 'contract-1',
  };
}

describe('AI evidence presentation', () => {
  it('groups the same document version into one card and keeps distinct paragraphs', () => {
    const result = buildAiEvidencePresentation([
      documentEvidence('E1', 'chunk-1', 12),
      documentEvidence('E2', 'chunk-2', 28),
      documentEvidence('E3', 'chunk-1', 12),
      documentEvidence('E4', 'chunk-3', 52, 2),
    ]);

    expect(result.groups).toHaveLength(2);
    expect(result.groups[0].items.map((item) => item.ref)).toEqual(['E1', 'E2']);
    expect(result.groups[1].version).toBe(2);
    expect(result.referenceCount).toBe(3);
    expect(result.referenceMap.get('E3')).toBe('E1');
  });

  it('keeps different documents separate even when their chunk identifiers match', () => {
    const second = { ...documentEvidence('E2', 'chunk-1', 12), documentId: 'doc-2' };
    const result = buildAiEvidencePresentation([documentEvidence('E1', 'chunk-1', 12), second]);

    expect(result.groups).toHaveLength(2);
    expect(result.referenceCount).toBe(2);
  });

  it('rewrites citations that pointed to a collapsed duplicate', () => {
    const result = buildAiEvidencePresentation([
      documentEvidence('E1', 'chunk-1', 12),
      documentEvidence('E2', 'chunk-1', 12),
      documentEvidence('E3', 'chunk-2', 28),
    ]);

    expect(normalizeAiAnswerReferences('事实 [E2]，另见 [E3]。', result.referenceMap)).toBe(
      '事实 [E1]，另见 [E3]。',
    );
  });
});
