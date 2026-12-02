/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal } from "@angular/core";
import "@noldova/context.core";
import { ConflictKind, FileState, type StatusEntry, StatusUpstream } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitPullRequestState } from "../../../src/app/enums/git-pull-request-state.ts";
import { GitWorkspaceColumn } from "../../../src/app/enums/git-workspace-column.ts";
import { GitBranchPullRequest } from "../../../src/app/models/git-branch-pull-request.ts";
import { GitPullRequestList } from "../../../src/app/models/git-pull-request-list.ts";
import { GitPullRequestRow } from "../../../src/app/models/git-pull-request-row.ts";
import { GitRepositorySummary } from "../../../src/app/models/git-repository-summary.ts";
import { GitWorkspaceRow } from "../../../src/app/models/git-workspace-row.ts";
import { GitWorkspaceSort } from "../../../src/app/models/git-workspace-sort.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";

class RowValues {
  public readonly branch: string = "main";
  public readonly ahead: number = 0;
  public readonly behind: number = 0;
  public readonly hasUpstream: boolean = true;
  public readonly files: number = 0;
  public readonly conflicts: number = 0;
  public readonly fetchedAt: string | null = null;
  public readonly pullRequest: number | null = null;
  public readonly failing: number | null = null;
  public readonly open: number | null = null;

  public constructor(values: Partial<RowValues> = {}) {
    Object.assign(this, values);
  }

  // The branch's own pull request, or with none, only its checks, or nothing the host listed.
  public static shownOf(values: RowValues, pullOf: (n: number, failing: number) => GitPullRequestRow): GitBranchPullRequest | undefined {
    if (!Object.isNull(values.pullRequest))
      return GitBranchPullRequest.of(pullOf(values.pullRequest, 0), GitPullRequestState.Open, false);
    return Object.isNull(values.failing) ? undefined : GitBranchPullRequest.none(1, values.failing, 0);
  }
}

describe("GitWorkspaceSort", () => {
  const pullOf = (n: number, failing: number): GitPullRequestRow =>
    new GitPullRequestRow(`${n}`, `#${n}`, `Change ${n}`, `https://github.com/example-owner/site/pull/${n}`, false, 0, 0, failing, 0, `change-${n}`);
  const entries = (values: RowValues): readonly StatusEntry[] => [
    ...Array.from({ length: values.files }, (_, i) => GitFixtures.entry(`f${i}.ts`, FileState.Modified, FileState.Unmodified)),
    ...Array.from({ length: values.conflicts }, (_, i) => GitFixtures.entry(`c${i}.ts`, FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified))
  ];
  const rowOf = (folder: string, values: RowValues | null): GitWorkspaceRow => {
    const summary: GitRepositorySummary | null = Object.isNull(values) ? null : new GitRepositorySummary(folder, GitFixtures.status(entries(values),
      values.hasUpstream ? new StatusUpstream("origin/main", values.ahead, values.behind, false) : null, { branch: values.branch, fetchedAt: values.fetchedAt }), false, null);
    const shown: GitBranchPullRequest | undefined = Object.isNull(values) ? undefined : RowValues.shownOf(values, pullOf);
    const opened: GitPullRequestList | undefined = Object.isNull(values) || Object.isNull(values.open) ? undefined
      : GitPullRequestList.ready(Array.from({ length: values.open }, (_, i) => pullOf(i + 1, 0)));
    return new GitWorkspaceRow(folder, signal(summary), signal(shown), signal(false), signal(undefined), signal(opened));
  };
  const namesOf = (rows: readonly GitWorkspaceRow[]): readonly string[] => rows.map(t => t.name);
  const both = (column: GitWorkspaceColumn, rows: readonly GitWorkspaceRow[]): readonly (readonly string[])[] =>
    [namesOf(new GitWorkspaceSort(column, false).apply(rows)), namesOf(new GitWorkspaceSort(column, true).apply(rows))];

  it("sorts by the repository's name, ignoring case and reading numbers whole, either way", () => {
    const rows: readonly GitWorkspaceRow[] = ["/w/b", "/w/A", "/w/a10", "/w/a9"].map(t => rowOf(t, new RowValues()));

    expect(both(GitWorkspaceColumn.Repository, rows)).toEqual([["A", "a9", "a10", "b"], ["b", "a10", "a9", "A"]]);
  });

  it.each([
    [GitWorkspaceColumn.Branch, [new RowValues({ branch: "release" }), new RowValues({ branch: "feature/a" }), new RowValues({ branch: "main" })]],
    [GitWorkspaceColumn.Sync, [new RowValues({ behind: 2 }), new RowValues({ ahead: 5 }), new RowValues({ behind: 1, ahead: 1 })]],
    [GitWorkspaceColumn.Changes, [new RowValues({ conflicts: 1 }), new RowValues({ files: 1 }), new RowValues({ files: 3 })]],
    [GitWorkspaceColumn.PullRequest, [new RowValues({ pullRequest: 12 }), new RowValues({ pullRequest: 3 }), new RowValues({ pullRequest: 9 })]],
    [GitWorkspaceColumn.Checks, [new RowValues({ failing: 3 }), new RowValues({ failing: 0 }), new RowValues({ failing: 1 })]],
    [GitWorkspaceColumn.Open, [new RowValues({ open: 12 }), new RowValues({ open: 2 }), new RowValues({ open: 3 })]],
    [GitWorkspaceColumn.Fetched, [new RowValues({ fetchedAt: "2026-12-01T10:00:00Z" }), new RowValues({ fetchedAt: "2026-11-30T10:00:00Z" }),
      new RowValues({ fetchedAt: "2026-12-01T09:00:00Z" })]]
  ])("sorts by %s either way, a row with nothing in it last both ways", (column, values) => {
    const rows: readonly GitWorkspaceRow[] = [rowOf("/w/none", null), ...values.map((t, i) => rowOf(`/w/${["c", "a", "b"][i]}`, t))];

    expect(both(column, rows)).toEqual([["a", "b", "c", "none"], ["c", "b", "a", "none"]]);
  });

  it("sorts Pull request and Open by value, so None, Sign in and Unavailable go last both ways, and a full page of open pull requests after its count", () => {
    const summary: GitRepositorySummary = new GitRepositorySummary("/w", GitFixtures.status(), false, null);
    const rowWith = (folder: string, shown: GitBranchPullRequest | undefined, opened: GitPullRequestList | undefined): GitWorkspaceRow =>
      new GitWorkspaceRow(folder, signal(summary), signal(shown), signal(false), signal(undefined), signal(opened));
    const pulls: readonly GitWorkspaceRow[] = [rowWith("/w/none", GitBranchPullRequest.none(0, 0, 0), undefined), rowWith("/w/out", GitBranchPullRequest.signedOut(), undefined),
      rowWith("/w/gone", GitBranchPullRequest.failed("The host didn't answer."), undefined), rowWith("/w/b", GitBranchPullRequest.of(pullOf(12, 0), GitPullRequestState.Open, false), undefined),
      rowWith("/w/a", GitBranchPullRequest.of(pullOf(3, 0), GitPullRequestState.Open, false), undefined)];
    const twelve: readonly GitPullRequestRow[] = Array.from({ length: 12 }, (_, i) => pullOf(i + 1, 0));
    const open: readonly GitWorkspaceRow[] = [rowWith("/w/out", undefined, GitPullRequestList.signedOut()), rowWith("/w/gone", undefined, GitPullRequestList.failed("No answer.")),
      rowWith("/w/zero", undefined, GitPullRequestList.ready([])), rowWith("/w/more", undefined, GitPullRequestList.ready(twelve, true)),
      rowWith("/w/twelve", undefined, GitPullRequestList.ready(twelve))];

    expect([pulls.slice(0, 3).map(t => t.pullRequestText()), open.map(t => t.open())]).toEqual([["None", "Sign in", "Unavailable"], ["", "", "None", "12+", "12"]]);
    expect([both(GitWorkspaceColumn.PullRequest, pulls), both(GitWorkspaceColumn.Open, open)]).toEqual([
      [["a", "b", "gone", "none", "out"], ["b", "a", "gone", "none", "out"]],
      [["zero", "twelve", "more", "gone", "out"], ["more", "twelve", "zero", "gone", "out"]]
    ]);
  });

  it("leaves Sync empty without an upstream, and Fetched before any fetch", () => {
    const rows: readonly GitWorkspaceRow[] = [rowOf("/w/b", new RowValues({ hasUpstream: false })), rowOf("/w/a", new RowValues({ behind: 1 }))];

    expect([both(GitWorkspaceColumn.Sync, rows), both(GitWorkspaceColumn.Fetched, rows)]).toEqual([[["a", "b"], ["a", "b"]], [["a", "b"], ["a", "b"]]]);
  });

  it("keeps rows a column holds alike in the repositories' order, by name, then by parent folder, whichever way it sorts", () => {
    const rows: readonly GitWorkspaceRow[] = [rowOf("/y/site", new RowValues()), rowOf("/x/site", new RowValues()), rowOf("/x/app", new RowValues())];
    const parents = (sort: GitWorkspaceSort): readonly string[] => sort.apply(rows).map(t => t.folder);

    expect([parents(new GitWorkspaceSort(GitWorkspaceColumn.Branch, false)), parents(new GitWorkspaceSort(GitWorkspaceColumn.Branch, true))])
      .toEqual([["/x/app", "/x/site", "/y/site"], ["/x/app", "/x/site", "/y/site"]]);
  });

  it("sorts by a clicked column ascending, and reverses the column it's already sorted by", () => {
    const sort: GitWorkspaceSort = GitWorkspaceSort.byName;

    expect([sort.next(GitWorkspaceColumn.Repository), sort.next(GitWorkspaceColumn.Repository).next(GitWorkspaceColumn.Repository),
      sort.next(GitWorkspaceColumn.Branch), new GitWorkspaceSort(GitWorkspaceColumn.Sync, true).next(GitWorkspaceColumn.Branch)])
      .toEqual([new GitWorkspaceSort(GitWorkspaceColumn.Repository, true), new GitWorkspaceSort(GitWorkspaceColumn.Repository, false),
        new GitWorkspaceSort(GitWorkspaceColumn.Branch, false), new GitWorkspaceSort(GitWorkspaceColumn.Branch, false)]);
  });
});
