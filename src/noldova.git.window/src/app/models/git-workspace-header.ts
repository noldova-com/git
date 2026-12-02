/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../../resources.ts";
import { GitWorkspaceColumn } from "../enums/git-workspace-column.ts";

// A sortable column's header on a workspace page: its column, title, and the class the narrow layouts hide it by.
export class GitWorkspaceHeader {
  public static readonly all: readonly GitWorkspaceHeader[] = [
    new GitWorkspaceHeader(GitWorkspaceColumn.Repository, Resources.repositoryColumn, ""),
    new GitWorkspaceHeader(GitWorkspaceColumn.Branch, Resources.branchColumn, ""),
    new GitWorkspaceHeader(GitWorkspaceColumn.Sync, Resources.syncColumn, "sync-head"),
    new GitWorkspaceHeader(GitWorkspaceColumn.Changes, Resources.changesColumn, "changes-head"),
    new GitWorkspaceHeader(GitWorkspaceColumn.PullRequest, Resources.pullRequestColumn, "pull-request-head"),
    new GitWorkspaceHeader(GitWorkspaceColumn.Checks, Resources.checksColumn, ""),
    new GitWorkspaceHeader(GitWorkspaceColumn.Open, Resources.openColumn, "open-head"),
    new GitWorkspaceHeader(GitWorkspaceColumn.Fetched, Resources.fetchedColumn, "fetched-head")
  ];

  public readonly column: GitWorkspaceColumn;
  public readonly title: string;
  public readonly className: string;

  public constructor(column: GitWorkspaceColumn, title: string, className: string) {
    this.column = column;
    this.title = title;
    this.className = className;
  }
}
