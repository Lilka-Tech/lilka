import { expect, it } from 'bun:test';
import { buildCronExpression, parseCronExpression, parseDaysOfWeek } from '@/client/lilka/lib/cron-schedule.helper';

it('builds daily cron expressions', () => {
  expect(buildCronExpression({ preset: 'daily', hour: 12, minute: 30, daysOfWeek: [1], dayOfMonth: 1, expression: '' })).toBe('30 12 * * *');
});

it('builds weekly cron expressions with one or many days', () => {
  expect(buildCronExpression({ preset: 'weekly', hour: 10, minute: 15, daysOfWeek: [3], dayOfMonth: 1, expression: '' })).toBe('15 10 * * 3');
  expect(buildCronExpression({ preset: 'weekly', hour: 9, minute: 0, daysOfWeek: [0, 2, 5], dayOfMonth: 1, expression: '' })).toBe('0 9 * * 0,2,5');
});

it('round-trips weekly and monthly presets', () => {
  const weekly = buildCronExpression({ preset: 'weekly', hour: 10, minute: 15, daysOfWeek: [3], dayOfMonth: 1, expression: '' });
  expect(parseCronExpression(weekly).preset).toBe('weekly');
  expect(parseCronExpression(weekly).daysOfWeek).toEqual([3]);

  const multiWeekly = buildCronExpression({ preset: 'weekly', hour: 9, minute: 0, daysOfWeek: [0, 1], dayOfMonth: 1, expression: '' });
  expect(parseCronExpression(multiWeekly).preset).toBe('weekly');
  expect(parseCronExpression(multiWeekly).daysOfWeek).toEqual([0, 1]);

  const monthly = buildCronExpression({ preset: 'monthly', hour: 7, minute: 5, daysOfWeek: [1], dayOfMonth: 20, expression: '' });
  expect(parseCronExpression(monthly).preset).toBe('monthly');
  expect(parseCronExpression(monthly).dayOfMonth).toBe(20);
});

it('maps legacy weekday ranges to weekly presets', () => {
  const parsed = parseCronExpression('0 9 * * 1-5');
  expect(parsed.preset).toBe('weekly');
  expect(parsed.daysOfWeek).toEqual([1, 2, 3, 4, 5]);
});

it('parses comma-separated days of week', () => {
  expect(parseDaysOfWeek('0,3,5')).toEqual([0, 3, 5]);
});

it('keeps unknown expressions as custom', () => {
  const parsed = parseCronExpression('*/15 * * * *');
  expect(parsed.preset).toBe('custom');
  expect(parsed.expression).toBe('*/15 * * * *');
});

it('parses sunday without resetting to daily', () => {
  const parsed = parseCronExpression('0 9 * * 0');
  expect(parsed.preset).toBe('weekly');
  expect(parsed.daysOfWeek).toEqual([0]);
});
