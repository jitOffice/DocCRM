import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  Matches,
} from 'class-validator';
export class SaveSnapshotDto {
  @IsString({ message: '请填写有效的文本' })
  @Matches(/^[A-Za-z0-9_-]{1,80}$/, { message: '保存标识无效' })
  eventKey!: string;
  @IsString({ message: '请填写有效的文本' })
  @MinLength(1, { message: '文本不能为空' })
  @MaxLength(200000, { message: '文本超过长度限制' })
  expectedText!: string;
  @IsOptional()
  @IsString({ message: '????????' })
  @MaxLength(8_000_000, { message: '??????????' })
  contentJson?: string;
}
export class RestoreSnapshotDto {
  @IsInt({ message: '请填写有效的序号' })
  @Min(0, { message: '序号不能小于允许范围' })
  @Max(2147483647, { message: '序号超出允许范围' })
  expectedCurrentVersion!: number;
}
export class SnapshotCommentDto {
  @IsUUID('all', { message: '请选择有效的正文版本或批注' }) snapshotId!: string;
  @IsOptional() @IsUUID('all', { message: '请选择有效的正文版本或批注' }) parentId?: string;
  @IsString({ message: '请填写有效的文本' })
  @MinLength(1, { message: '文本不能为空' })
  @MaxLength(500, { message: '文本超过长度限制' })
  quote!: string;
  @IsInt({ message: '请填写有效的序号' })
  @Min(0, { message: '序号不能小于允许范围' })
  @Max(2000000, { message: '序号超出允许范围' })
  start!: number;
  @IsString({ message: '请填写有效的文本' })
  @MinLength(1, { message: '文本不能为空' })
  @MaxLength(2000, { message: '文本超过长度限制' })
  body!: string;
}
