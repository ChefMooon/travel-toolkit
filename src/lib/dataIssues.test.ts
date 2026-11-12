import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearDataIssueLog, getDataIssueLog, reportDataIssues } from './dataIssues';

describe('data issue reporting', () => {
  afterEach(() => {
    clearDataIssueLog();
    vi.restoreAllMocks();
  });

  it('warns once per source code and path', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const issue = { code: 'invalid', path: 'trip.name', action: 'repaired' as const };
    reportDataIssues('trip', [issue]);
    reportDataIssues('trip', [issue]);
    reportDataIssues('settings', [issue]);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenNthCalledWith(1, '[data]', 'trip', issue);
  });

  it('logs each new issue once and caps the log at 200 entries dropping the oldest', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    reportDataIssues('trip', Array.from({ length: 205 }, (_, index) => ({
      code: 'invalid', path: `field${index}`, action: 'repaired' as const,
    })));
    const log = getDataIssueLog();
    expect(log).toHaveLength(200);
    expect(log[0]?.path).toBe('field5');
    expect(log[199]?.path).toBe('field204');
    expect(log[0]?.source).toBe('trip');
    expect(log[0]?.at).toMatch(/^\d{4}-/);
  });

  it('clearDataIssueLog resets the log and the once-per-session memory', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const issue = { code: 'invalid', path: 'field', action: 'repaired' as const };
    reportDataIssues('trip', [issue]);
    clearDataIssueLog();
    reportDataIssues('trip', [issue]);
    expect(getDataIssueLog()).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
