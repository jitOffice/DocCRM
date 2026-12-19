import type { AiEvidence } from '@/services/ai';

export interface AiEvidenceGroup {
  key: string;
  name: string;
  sourceType?: AiEvidence['sourceType'];
  version: number;
  items: AiEvidence[];
}

export interface AiEvidencePresentation {
  groups: AiEvidenceGroup[];
  referenceMap: Map<string, string>;
  referenceCount: number;
}

function evidenceGroupKey(evidence: AiEvidence) {
  if (evidence.sourceType === 'business') {
    const businessId = evidence.businessId || evidence.snapshot?.id || evidence.documentId;
    return `business:${evidence.businessType}:${businessId}`;
  }
  return `document:${evidence.documentId}:v${evidence.version}`;
}

function evidenceIdentity(evidence: AiEvidence) {
  if (evidence.sourceType === 'business') {
    const businessId = evidence.businessId || evidence.snapshot?.id || evidence.documentId;
    return `business:${evidence.businessType}:${businessId}`;
  }
  const location = evidence.chunkId?.trim()
    ? `chunk:${evidence.chunkId}`
    : `ordinal:${evidence.ordinal}`;
  return `document:${evidence.documentId}:v${evidence.version}:${location}`;
}

/**
 * Show one card per source document/version while retaining each distinct
 * paragraph as an independently traceable citation. Exact duplicate chunks
 * are collapsed and their citation references are mapped to the first one.
 */
export function buildAiEvidencePresentation(evidence: AiEvidence[]): AiEvidencePresentation {
  const groups = new Map<string, AiEvidenceGroup>();
  const seenEvidence = new Map<string, string>();
  const referenceMap = new Map<string, string>();

  for (const item of evidence) {
    const identity = evidenceIdentity(item);
    const existingRef = seenEvidence.get(identity);
    if (existingRef) {
      referenceMap.set(item.ref, existingRef);
      continue;
    }

    const groupKey = evidenceGroupKey(item);
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        key: groupKey,
        name: item.name,
        sourceType: item.sourceType,
        version: item.version,
        items: [],
      };
      groups.set(groupKey, group);
    }

    group.items.push(item);
    seenEvidence.set(identity, item.ref);
    referenceMap.set(item.ref, item.ref);
  }

  const result = [...groups.values()];
  return {
    groups: result,
    referenceMap,
    referenceCount: result.reduce((total, group) => total + group.items.length, 0),
  };
}

export function normalizeAiAnswerReferences(answer: string, referenceMap: Map<string, string>) {
  return answer.replace(/\[(E\d+)\]/g, (citation, reference: string) => {
    const canonical = referenceMap.get(reference);
    return canonical ? `[${canonical}]` : citation;
  });
}
