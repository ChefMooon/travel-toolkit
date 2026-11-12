import type { DataIssue } from '@/lib/tripDocument/issues';

export type LoggedDataIssue = DataIssue & { source: string; at: string };

const seenIssues = new Set<string>();
const issueLog: LoggedDataIssue[] = [];
const MAX_ISSUE_LOG = 200;

export function reportDataIssues(source: string, issues: readonly DataIssue[]): void {
  for (const issue of issues) {
    const key = `${source}|${issue.code}|${issue.path}`;
    if (seenIssues.has(key)) continue;
    seenIssues.add(key);
    console.warn('[data]', source, issue);
    issueLog.push({ ...issue, source, at: new Date().toISOString() });
    if (issueLog.length > MAX_ISSUE_LOG) issueLog.shift();
  }
}

export function getDataIssueLog(): readonly LoggedDataIssue[] {
  return issueLog;
}

export function clearDataIssueLog(): void {
  seenIssues.clear();
  issueLog.length = 0;
}
