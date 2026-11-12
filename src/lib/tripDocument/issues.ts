export type IssueAction = 'repaired' | 'dropped' | 'defaulted' | 'quarantined' | 'kept-unreadable' | 'write-failed' | 'blocked';

export interface DataIssue {
  code: string;
  path: string;
  action: IssueAction;
  detail?: string;
}

export interface Normalized<T> {
  value: T;
  issues: DataIssue[];
}
