import { ApiProperty } from '@nestjs/swagger';

export class ApiErrorDto {
  @ApiProperty({
    description: '统一错误码',
    example: 40100,
    examples: [40000, 40100, 40300, 40400, 42900, 50000, 50300],
  })
  code!: number;

  @ApiProperty({ description: '可安全展示给用户的错误信息', example: '邮箱或密码错误' })
  message!: string;

  @ApiProperty({
    description: '错误时固定为 null',
    type: 'object',
    nullable: true,
    example: null,
  })
  data!: Record<string, never> | null;

  @ApiProperty({
    description: '请求 traceId，与服务端日志和响应头 x-trace-id 一致',
    example: '082f446a-4eb5-4876-9924-013dbcbc12fe',
  })
  traceId!: string;
}
