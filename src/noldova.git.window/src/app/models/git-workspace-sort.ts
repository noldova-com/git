/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { GitWorkspaceColumn } from "../enums/git-workspace-column.ts";
import type { GitRepositorySummary } from "./git-repository-summary.ts";
import type { GitWorkspaceRow } from "./git-workspace-row.ts";

// A page's order: a column and its direction, as a file manager's panel sorts. A row with nothing in the column, such
// as one not read yet, goes last in either direction, and rows the column holds alike keep the repositories' order, by
// name, then by parent folder.
export class GitWorkspaceSort {
  public static readonly byName: GitWorkspaceSort = new GitWorkspaceSort(GitWorkspaceColumn.Repository, false);

  private static readonly collator: Intl.Collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
  private static readonly weight: number = 1_000_000;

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
    return [...rows].sort((a, b) => this.compareKeys(this.keyOf(a), this.keyOf(b)) || GitWorkspaceSort.compareText(a.name, b.name)
      || GitWorkspaceSort.compareText(a.parent, b.parent));
  }

  private compareKeys(left: string | number | null, right: string | number | null): number {
    if (Object.isNull(left) || Object.isNull(right))
      return Number(Object.isNull(left)) - Number(Object.isNull(right));
    const order: number = typeof left === "number" ? left - Number(right) : GitWorkspaceSort.compareText(left, String(right));
    return this.isDescending ? -order : order;
  }

  private keyOf(row: GitWorkspaceRow): string | number | null {
    switch (this.column) {
      case GitWorkspaceColumn.Repository:
        return row.name;
      case GitWorkspaceColumn.Branch:
        return GitWorkspaceSort.textOrNull(row.branch());
      case GitWorkspaceColumn.PullRequest:
        return GitWorkspaceSort.textOrNull(row.pullRequestText());
      case GitWorkspaceColumn.Checks:
        return row.checks().length === 0 ? null : row.failing();
      case GitWorkspaceColumn.Open:
        return GitWorkspaceSort.textOrNull(row.open());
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

  private static textOrNull(text: string): string | null {
    return text.length === 0 ? null : text;
  }

  private static compareText(left: string, right: string): number {
    return GitWorkspaceSort.collator.compare(left, right);
  }
}
