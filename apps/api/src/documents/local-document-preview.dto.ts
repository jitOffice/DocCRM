import { IsIn, IsInt, IsUUID, Min } from 'class-validator';
import { LOCAL_DOCUMENT_BUSINESS_TYPES } from './local-document.types';
import type { LocalDocumentBusinessType } from './local-document.types';

export class LocalDocumentPreviewDto {
  @IsIn(LOCAL_DOCUMENT_BUSINESS_TYPES) businessType!: LocalDocumentBusinessType;
  @IsUUID() businessId!: string;
  @IsInt() @Min(1) version!: number;
}
