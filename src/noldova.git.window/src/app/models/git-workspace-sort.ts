/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { GitWorkspaceColumn } from "../enums/git-workspace-column.ts";
import type { GitPullRequestList } from "./git-pull-request-list.ts";
import type { GitRepositorySummary } from "./git-repository-summary.ts";
import type { GitWorkspaceRow } from "./git-workspace-row.ts";

// A page's order: a column and its direction, as a file manager's panel sorts. A row with nothing in the column, such
// as one not read yet, goes last in either direction, and rows the column holds alike keep the repositories' order, by
// name, then by parent folder.
export class GitWorkspaceSort {
  public static readonly byName: GitWorkspaceSort = new GitWorkspaceSort(GitWorkspaceColumn.Repository, false);

  private static readonly collator: Intl.Collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
  private static readonly weight: number = 1_000_000;
  private static readonly moreWeight: number = 0.5;
  private static readonly textColumns: readonly GitWorkspaceColumn[] = [GitWorkspaceColumn.Repository, GitWorkspaceColumn.Branch, GitWorkspaceColumn.PullRequest];

  public readonly column: GitWorkspaceColumn;
  public readonly isDescending: boolean;

  public constructor(column: GitWorkspaceColumn, isDescending: boolean) {
    this.column = column;
    this.isDescending = isDescending;
  }

  // The order a header's click gives: its column ascending, or the other way when it's already sorted by it.
  public next(column: GitWorkspaceColumn): GitWorkspaceSort {
    return new GitWorkspaceSort(column, column === this.column && !this.isDescending);
  }

  public apply(rows: readonly GitWorkspaceRow[]): readonly GitWorkspaceRow[] {
    const isText: boolean = GitWorkspaceSort.textColumns.includes(this.column);
    return [...rows].sort((a, b) => (isText ? this.compareKeys(this.textKeyOf(a), this.textKeyOf(b), GitWorkspaceSort.compareText)
      : this.compareKeys(this.numberKeyOf(a), this.numberKeyOf(b), (left, right) => left - right)) || GitWorkspaceSort.compareText(a.name, b.name)
      || GitWorkspaceSort.compareText(a.parent, b.parent));
  }

  private compareKeys<T>(left: T | null, right: T | null, compare: (left: T, right: T) => number): number {
    if (Object.isNull(left) || Object.isNull(right))
      return Number(Object.isNull(left)) - Number(Object.isNull(right));
    const order: number = compare(left, right);
    return this.isDescending ? -order : order;
  }

  // Repository by name; Branch by name, none for a detached head or a folder not read; Pull request by the pull request's
  // label, none for a branch without one or a host that can't be asked.
  private textKeyOf(row: GitWorkspaceRow): string | null {
    switch (this.column) {
      case GitWorkspaceColumn.Repository:
        return row.name;
      case GitWorkspaceColumn.Branch:
        return row.branch().length === 0 ? null : row.branch();
      default:
        return row.pullRequest()?.label ?? null;
    }
  }

  // Checks by failing checks; Open by how many pull requests are open, more after a full page, none while the host can't
  // be asked.
  private numberKeyOf(row: GitWorkspaceRow): number | null {
    switch (this.column) {
      case GitWorkspaceColumn.Checks:
        return row.checks().length === 0 ? null : row.failing();
      case GitWorkspaceColumn.Open: {
        const listed: GitPullRequestList | null = row.openListed();
        return Object.isNull(listed) ? null : listed.rows.length + (listed.hasMore ? GitWorkspaceSort.moreWeight : 0);
      }
      default:
        return this.summaryKeyOf(row.summary());
    }
  }

  // Sync by how far behind, then ahead; Changes by conflicts, then files; Fetched by when.
  private summaryKeyOf(summary: GitRepositorySummary | null): number | null {
    if (Object.isNull(summary) || summary.isUnread)
      return null;
    if (this.column === GitWorkspaceColumn.Sync)
      return Object.isNull(summary.upstream) ? null : summary.behind * GitWorkspaceSort.weight + summary.ahead;
    if (this.column === GitWorkspaceColumn.Changes)
      return summary.conflicts * GitWorkspaceSort.weight + summary.files;
    return Object.isNull(summary.fetchedAt) ? null : Date.parse(summary.fetchedAt);
  }

  private static compareText(left: string, right: string): number {
    return GitWorkspaceSort.collator.compare(left, right);
  }
}
