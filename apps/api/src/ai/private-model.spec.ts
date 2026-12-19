import { personalCloudModelUrl, privateModelUrl } from './private-model';
describe('private model destinations', () => {
  it.each([
    'https://api.example.com/v1',
    'https://8.8.8.8/v1',
    'http://10.0.0.1.evil.test/v1',
    'http://192.169.1.1/v1',
    'http://172.32.0.1/v1',
    'http://[::ffff:8.8.8.8]/v1',
    'https://user:secret@10.0.0.1/v1',
  ])('blocks public or ambiguous endpoint %s', (url) => {
    expect(() => privateModelUrl(url)).toThrow('仅允许');
  });
  it.each([
    'http://127.0.0.1:11434/v1',
    'https://10.0.0.1/v1',
    'http://172.16.0.1/v1',
    'http://192.168.1.1/v1',
    'http://[::1]:11434/v1',
    'https://[fd12::1]/v1',
  ])('allows private endpoint %s', (url) => {
    expect(privateModelUrl(url)).toBe(url);
  });
  it('pins localhost to literal loopback to avoid DNS routing', () => {
    expect(privateModelUrl('http://localhost:11434/v1')).toBe('http://127.0.0.1:11434/v1');
  });
});

describe('personal cloud model destinations', () => {
  it.each([
    ['deepseek', 'https://api.deepseek.com/v1'],
    ['kimi', 'https://api.moonshot.cn/v1'],
    ['qwen', 'https://dashscope.aliyuncs.com/compatible-mode/v1'],
  ])('allows the fixed official HTTPS endpoint for %s', (provider, url) => {
    expect(personalCloudModelUrl(provider, url)).toBe(url);
  });

  it.each([
    ['deepseek', 'http://api.deepseek.com/v1'],
    ['deepseek', 'https://api.deepseek.com.evil.test/v1'],
    ['deepseek', 'https://user:pass@api.deepseek.com/v1'],
    ['deepseek', 'https://api.deepseek.com:8443/v1'],
    ['deepseek', 'https://api.deepseek.com/v1?next=1'],
    ['kimi', 'https://api.deepseek.com/v1'],
    ['qwen', 'https://127.0.0.1/compatible-mode/v1'],
  ])('rejects non-official or unsafe cloud endpoint %s %s', (provider, url) => {
    expect(() => personalCloudModelUrl(provider, url)).toThrow('官方 HTTPS');
  });

  it('rejects unknown providers', () => {
    expect(() => personalCloudModelUrl('custom', 'https://api.deepseek.com/v1')).toThrow('不支持');
  });
});
