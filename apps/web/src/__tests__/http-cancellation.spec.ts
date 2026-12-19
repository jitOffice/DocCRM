import { afterEach, describe, expect, it, vi } from 'vitest';
import axios, { AxiosError, type AxiosAdapter } from 'axios';
import { MessagePlugin } from 'tdesign-vue-next';
import { http, apiGet, ApiError } from '@/services/http';

const originalAdapter = http.defaults.adapter;
afterEach(() => {
  http.defaults.adapter = originalAdapter;
  vi.restoreAllMocks();
});
function fail(status: number): AxiosAdapter {
  return async (config) => {
    throw new AxiosError('failure', 'ERR_BAD_REQUEST', config, undefined, {
      status,
      statusText: 'Failure',
      config,
      headers: {},
      data: { code: status * 100, message: '业务记录不存在或无权查看' },
    });
  };
}
describe('HTTP cancellation and genuine errors', () => {
  it.each([403, 404])('preserves one global message for a current %s', async (status) => {
    const toast = vi.spyOn(MessagePlugin, 'error');
    http.defaults.adapter = fail(status);
    await expect(apiGet('/documents/bindings/workspace')).rejects.toBeInstanceOf(ApiError);
    expect(toast).toHaveBeenCalledTimes(1);
  });
  it('keeps local silent requests configurable without swallowing rejection', async () => {
    const toast = vi.spyOn(MessagePlugin, 'error');
    http.defaults.adapter = fail(403);
    await expect(apiGet('/documents/bindings/workspace', { silent: true })).rejects.toMatchObject({
      status: 403,
    });
    expect(toast).not.toHaveBeenCalled();
  });
  it('does not turn active cancellation into a global business error', async () => {
    const toast = vi.spyOn(MessagePlugin, 'error');
    const controller = new AbortController();
    http.defaults.adapter = async (config) => {
      controller.abort();
      throw new AxiosError('stale', 'ERR_BAD_REQUEST', config, undefined, {
        status: 404,
        statusText: 'Not Found',
        config,
        headers: {},
        data: { code: 40400, message: '旧请求' },
      });
    };
    const result = await apiGet('/documents/bindings/workspace', {
      signal: controller.signal,
    }).catch((e) => e);
    expect(axios.isCancel(result)).toBe(true);
    expect(toast).not.toHaveBeenCalled();
  });
  it('recognizes axios cancellation even when no response/config is attached', async () => {
    const toast = vi.spyOn(MessagePlugin, 'error');
    http.defaults.adapter = async () => {
      throw new axios.CanceledError();
    };
    expect(axios.isCancel(await apiGet('/documents/bindings/workspace').catch((e) => e))).toBe(
      true,
    );
    expect(toast).not.toHaveBeenCalled();
  });
  it('does not report a body-level failure from an aborted successful transport', async () => {
    const toast = vi.spyOn(MessagePlugin, 'error');
    const controller = new AbortController();
    http.defaults.adapter = async (config) => {
      controller.abort();
      return {
        status: 200,
        statusText: 'OK',
        config,
        headers: {},
        data: { code: 40300, message: '过期响应' },
      };
    };
    expect(
      axios.isCancel(
        await apiGet('/documents/bindings/workspace', { signal: controller.signal }).catch(
          (e) => e,
        ),
      ),
    ).toBe(true);
    expect(toast).not.toHaveBeenCalled();
  });
});
