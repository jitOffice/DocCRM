import { describe, expect, it } from 'vitest';
import { requestFailureMessage, toUserMessage } from '@/utils/user-message';

describe('user-facing failure messages', () => {
  it.each([
    'Internal Server Error',
    'AxiosError: Request failed with status code 500',
    'Prisma 错误: SELECT * FROM sys_user',
    '请求 /api/v1/internal/users 失败',
    'TypeError: 无法读取属性 at app.ts:12',
    '数据库错误 C:\\private\\data.sql',
  ])('does not expose technical details: %s', (value) => {
    expect(requestFailureMessage(value, 500)).toBe('服务暂时不可用，请稍后重试或联系管理员');
  });
  it('preserves actionable Chinese validation and permission feedback', () => {
    expect(toUserMessage(new Error('请先填写转化原因'))).toBe('请先填写转化原因');
    expect(requestFailureMessage('当前记录已被其他人修改，请刷新后重试', 409)).toBe(
      '当前记录已被其他人修改，请刷新后重试',
    );
  });
  it('rewrites raw class-validator dumps into plain Chinese without leaking field paths', () => {
    const raw =
      'items.0.name must be longer than or equal to 1 characters; items.0.单价须为非负金额，最多两位小数';
    const friendly = requestFailureMessage(raw, 400);
    expect(friendly).toBe('明细第1项名称不能为空；明细第1项：单价须为非负金额，最多两位小数');
    expect(friendly).not.toMatch(/must|should|items\.0|\.name|unitPrice/i);
  });
  it('humanizes single-field english constraint messages', () => {
    expect(toUserMessage(new Error('name must be longer than or equal to 1 characters'))).toBe(
      '名称不能为空',
    );
    expect(toUserMessage(new Error('email must be a valid email address'))).toBe(
      '邮箱格式不正确',
    );
  });
  it.each([0, 401, 403, 404, 409, 429, 500])('provides Chinese feedback for HTTP %s', (status) => {
    expect(requestFailureMessage(undefined, status)).toMatch(/[\u3400-\u9fff]/u);
  });
});
