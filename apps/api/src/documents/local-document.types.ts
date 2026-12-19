const DOCUMENT_BUSINESS_TYPES = ['lead','customer','opportunity','contract'] as const;
export const LOCAL_DOCUMENT_BUSINESS_TYPES = [...DOCUMENT_BUSINESS_TYPES, 'delivery'] as const;
export type LocalDocumentBusinessType = (typeof LOCAL_DOCUMENT_BUSINESS_TYPES)[number];
