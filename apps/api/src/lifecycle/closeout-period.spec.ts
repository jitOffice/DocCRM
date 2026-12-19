import { CloseoutService } from './closeout.service';
describe('R05 Beijing business periods', () => {
  afterEach(() => jest.useRealTimers());
  it.each([
    '2026-12-01T00:30:00+08:00',
    '2026-12-01T07:59:00+08:00',
    '2026-12-01T08:00:00+08:00',
    '2027-01-01T00:30:00+08:00',
    '2026-12-31T23:59:00+08:00',
    '2026-11-16T15:00:00+08:00',
  ])('uses one Beijing calendar at %s', (time) => {
    jest.useFakeTimers().setSystemTime(new Date(time));
    const service = Object.create(CloseoutService.prototype);
    const period = service.period({});
    const day = time.slice(0, 10);
    expect(period.from.toISOString()).toBe(
      new Date(day.slice(0, 7) + '-01T00:00:00+08:00').toISOString(),
    );
    expect(period.to.getTime()).toBe(new Date(day + 'T00:00:00+08:00').getTime() + 86400000);
    expect(period.from.getTime() - period.previousFrom.getTime()).toBe(
      period.to.getTime() - period.from.getTime(),
    );
  });
  it('preserves explicit inclusive date ranges across a year boundary', () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-01-01T00:30:00+08:00'));
    const result = Object.create(CloseoutService.prototype).period({
      start: '2026-12-30',
      end: '2027-01-02',
    });
    expect(result.from.toISOString()).toBe('2026-12-29T16:00:00.000Z');
    expect(result.to.toISOString()).toBe('2027-01-02T16:00:00.000Z');
  });
});
