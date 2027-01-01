/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { BranchPullRequest, HostChanges, type HostCheck, HostItem, HostPerson, HostPullRequestBatchEntry, HostReference, PullRequestMergeState,
  type PullRequestReadFailure, ReferenceKind, ReferenceState, RepositoryBranch } from "@noldova/git.hosting.protocol";

import { FakeGitHub } from "./fake-github.fixture.ts";

export type Fields = Readonly<Record<string, unknown>>;

export class Graph {
  public static readonly head: string = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
  public static readonly created: string = "2026-11-01T10:00:00Z";
  public static readonly ended: string = "2026-11-02T09:30:00Z";
  public static readonly octocat: Fields = { __typename: "User", login: "octocat", url: "https://github.com/octocat" };

  public static reference(number: number, repository: string = "hello-world", place: string | null = null): HostReference {
    return new HostReference("git-github", "octocat", repository, number, undefined, place);
  }

  public static branch(name: string, path: string = "octocat/hello-world", host: string = "github.com"): RepositoryBranch {
    return new RepositoryBranch(host, path, name);
  }

  public static run(name: string, status: string, conclusion: string | null, permalink: string | null = null): Fields {
    return { __typename: "CheckRun", name, status, conclusion, permalink };
  }

  public static rollup(nodes: readonly Fields[], cursor: string | null = null): Fields {
    return { statusCheckRollup: { contexts: { pageInfo: { hasNextPage: cursor !== null, endCursor: cursor }, nodes } } };
  }

  public static review(state: string, authorAssociation: string = "MEMBER", author: Fields | null = { login: "hubot" }): Fields {
    return { state, authorAssociation, author };
  }

  public static pull(number: number, extra: Fields = {}, commit: Fields = { statusCheckRollup: null }, repository: Fields = {}): Fields {
    return { isArchived: false, viewerPermission: "WRITE", ...repository, pullRequest: { number, title: `Pull request ${String(number)}`, url: `https://github.com/octocat/hello-world/pull/${String(number)}`,
      state: "OPEN",
      isDraft: false, createdAt: Graph.created, closedAt: null, mergedAt: null, additions: 10, deletions: 3, changedFiles: 2, baseRefName: "main",
      headRefName: "fix-bug", headRefOid: Graph.head, author: Graph.octocat, comments: { totalCount: 1 }, latestOpinionatedReviews: { nodes: [] },
      mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", isMergeQueueEnabled: false, reviewRequests: { totalCount: 0 },
      commits: { nodes: [{ commit }] }, ...extra } };
  }

  public static item(number: number, state: ReferenceState = ReferenceState.Open, closedAt: string | null = null, author: string | null = "octocat"): HostItem {
    return new HostItem(Graph.reference(number), ReferenceKind.PullRequest, state, `Pull request ${String(number)}`,
      `https://github.com/octocat/hello-world/pull/${String(number)}`, author === null ? null : new HostPerson(author, null, "https://github.com/octocat"),
      Date.parse(Graph.created), closedAt === null ? null : Date.parse(closedAt), 1, new HostChanges(10, 3, 2, "fix-bug", "main", Graph.head));
  }

  public static answered(number: number, checks: readonly HostCheck[] = []): HostPullRequestBatchEntry {
    return HostPullRequestBatchEntry.answered(new BranchPullRequest(Graph.item(number), checks, undefined, null, undefined, PullRequestMergeState.Ready, 0));
  }

  public static failed(failure: PullRequestReadFailure, until: number | null = null): HostPullRequestBatchEntry {
    return HostPullRequestBatchEntry.failed(failure, until);
  }

  public static from(number: number, repository: string | null): Fields {
    return { number, headRepository: repository === null ? null : { nameWithOwner: repository } };
  }

  public static numbers(...nodes: readonly Fields[]): Fields {
    return Graph.page(null, ...nodes);
  }

  public static page(cursor: string | null, ...nodes: readonly Fields[]): Fields {
    return { nameWithOwner: "octocat/hello-world", pullRequests: { pageInfo: { hasNextPage: cursor !== null, endCursor: cursor }, nodes } };
  }

  public static answer(...places: readonly (Fields | null)[]): Response {
    return FakeGitHub.json({ data: Object.fromEntries(places.map((place, index) => [`e${String(index)}`, place])) });
  }
}
