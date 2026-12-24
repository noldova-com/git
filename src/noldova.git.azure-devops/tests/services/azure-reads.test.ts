/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { JsonReader } from "@noldova/context.json";
import { FailureCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";
import { BranchPullRequest, BranchQuery, CheckState, CommitQuery, FileChangeKind, HostBuild, HostChanges, HostCheck, HostComment, HostCommitComments, HostItem,
  type HostItemList, HostPerson, HostPolicy, HostPullRequest, HostPullRequestCommit, HostPullRequestCommits, HostPullRequestConflicts, HostPullRequestFile,
  HostPullRequestFiles, HostPullRequestHead, HostPullRequestHeads, HostPullRequestList, HostPullRequestRow, HostPullRequestUpdate, HostPullRequestUpdates, HostReference,
  HostReferenceList, HostReviewer, HostReviewRequest, HostReviewRequestList, HostThread, HostWorkItem, HostWorkItemDetail, HostWorkItemLink, HostWorkItemList, HostWorkItemType,
  PolicyState, PullRequestHeadsQuery, ReferenceKind, ReferenceState, RepositoryQuery, ReviewDecision, ThreadStatus, WorkItemCategory, WorkItemQuery, WorkItemScope,
  WorkItemsQuery } from "@noldova/git.hosting.protocol";
import { describe, it, vi } from "vitest";

import { AzureCredential } from "../../src/models/azure-credential.ts";
import { FoundPerson } from "../../src/models/found-person.ts";
import { PeopleQuery } from "../../src/models/people-query.ts";
import { RepositoryAddress } from "../../src/models/repository-address.ts";
import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { AzureApi } from "../../src/services/azure-api.ts";
import { AzureReads } from "../../src/services/azure-reads.ts";
import { ApiOutcome } from "../fixtures/api-outcome.fixture.ts";
import { FakeAzure, FakeToken, SeveralAccounts } from "../fixtures/fake-azure.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const repositoryId: string = "3411ebc1-d5aa-464f-9615-0b527bc66719";
const projectId: string = "6ce954b1-ce1f-45d1-b94d-e6bf2464ba2c";
const commit: string = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
const reference: HostReference = new HostReference("git-azure-devops", "fabrikam", repositoryId, 12);
const page: string = "https://dev.azure.com/fabrikam/Web%20Site/_git/site/pullrequest/12";
const pullUrl: string = `https://dev.azure.com/fabrikam/_apis/git/repositories/${repositoryId}/pullrequests/12?api-version=7.1`;
const policiesUrl: string = `https://dev.azure.com/fabrikam/${projectId}/_apis/policy/evaluations?artifactId=`
  + `vstfs%3A%2F%2F%2FCodeReview%2FCodeReviewId%2F${projectId}%2F12&api-version=7.1-preview.1`;
const buildsUrl: string = `https://dev.azure.com/fabrikam/${projectId}/_apis/build/builds?branchName=refs%2Fpull%2F12%2Fmerge`
  + `&repositoryId=${repositoryId}&repositoryType=TfsGit&maxBuildsPerDefinition=1&queryOrder=queueTimeDescending&api-version=7.1`;
const commitsUrl: string = `https://dev.azure.com/fabrikam/_apis/git/repositories/${repositoryId}/pullRequests/12/commits?$top=100&api-version=7.1`;
const pullCommitsUrl: string = `https://dev.azure.com/fabrikam/_apis/git/repositories/${repositoryId}/pullRequests/12/commits?$top=251&api-version=7.1`;
const pullUpdatesUrl: string = `https://dev.azure.com/fabrikam/_apis/git/repositories/${repositoryId}/pullRequests/12/iterations?api-version=7.1`;
const pullConflictsUrl: string = `https://dev.azure.com/fabrikam/_apis/git/repositories/${repositoryId}/pullRequests/12/conflicts?$top=101&api-version=7.1`;
const linksUrl: string = `https://dev.azure.com/fabrikam/_apis/git/repositories/${repositoryId}/pullRequests/12/workitems?api-version=7.1`;
const listUrl: string = "https://dev.azure.com/fabrikam/web/_apis/git/repositories/site/pullrequests?searchCriteria.sourceRefName=refs%2Fheads%2Ffeature%2Fsign-in"
  + "&searchCriteria.status=all&$top=1&api-version=7.1";
const queryUrl: string = "https://dev.azure.com/fabrikam/web/_apis/git/repositories/site/pullrequestquery?api-version=7.1";
const commitQuery: CommitQuery = new CommitQuery("dev.azure.com", "fabrikam/web/_git/site", commit);
const otherCommit: string = "7638417db6d59f3c431d3e1f261cc637155684cd";
const pullIterationsUrl: string = `https://dev.azure.com/fabrikam/_apis/git/repositories/${repositoryId}/pullRequests/12/iterations?api-version=7.1`;
const fileDiffsUrl: string = `https://dev.azure.com/fabrikam/${projectId}/_apis/git/repositories/${repositoryId}/FileDiffs?api-version=7.1-preview.1`;

const personId: string = "d6245f20-2af8-44f4-9451-8107cb2767db";
const connectionUrl: string = "https://dev.azure.com/fabrikam/_apis/connectionData";
const reviewRequestsUrl: string = "https://dev.azure.com/fabrikam/web/_apis/git/repositories/site/pullrequests"
  + `?searchCriteria.reviewerId=${personId}&searchCriteria.status=active&$top=101&api-version=7.1`;

const item: HostItem = new HostItem(reference, ReferenceKind.PullRequest, ReferenceState.Open, "Add the sign-in page", page,
  new HostPerson("monalisa@fabrikam.test", null, null, undefined, "Mona Lisa"), Date.parse("2027-01-15T09:30:00Z"), null, 0,
  HostChanges.uncounted("feature/sign-in", "main", commit));

const workItemQuery: WorkItemQuery = new WorkItemQuery("git-azure-devops", "fabrikam", 42);
const workItemUrl: string = "https://dev.azure.com/fabrikam/_apis/wit/workitems/42?api-version=7.1";
const typeUrl: string = "https://dev.azure.com/fabrikam/Web%20Site/_apis/wit/workitemtypes/User%20Story?api-version=7.1";
const storyIcon: string = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="#009CCC" d="M2 2h12v12H2z"/></svg>';
const story: HostWorkItemType = new HostWorkItemType("User Story", "009CCC", "icon_book", storyIcon);
const iconUrl: string = "https://dev.azure.com/fabrikam/_apis/wit/workitemicons/icon_book?color=009CCC&v=2&api-version=7.1";

const storyItem: HostWorkItem = new HostWorkItem("git-azure-devops", "fabrikam", "Web Site", 42, story, "Sign in with a token", "Active",
  WorkItemCategory.InProgress, "https://dev.azure.com/fabrikam/Web%20Site/_workitems/edit/42", new HostPerson("monalisa@fabrikam.test", null, null, undefined, "Mona Lisa"),
  "Web Site\\Sprint 3", "Web Site\\Accounts", 40, Date.parse("2027-01-15T09:30:00Z"));

const threadsUrl: string = `https://dev.azure.com/fabrikam/_apis/git/repositories/${repositoryId}/pullRequests/12/threads?api-version=7.1`;
const monalisa: HostPerson = new HostPerson("monalisa@fabrikam.test", null, null, undefined, "Mona Lisa");

const monalisaToken: AzureCredential = AzureCredential.ofToken("monalisa-token");
const octocatToken: AzureCredential = AzureCredential.ofToken("octocat-token");
const octocatId: string = "a1b2c3d4-0000-0000-0000-000000000001";
const octocatRequestsUrl: string = "https://dev.azure.com/fabrikam/web/_apis/git/repositories/site/pullrequests"
  + `?searchCriteria.reviewerId=${octocatId}&searchCriteria.status=active&$top=101&api-version=7.1`;
const twoInFabrikam: readonly SignedInAccount[] = [new SignedInAccount(1, "monalisa", "fabrikam", monalisaToken),
  new SignedInAccount(2, "octocat", "Fabrikam", octocatToken)];

class Octocat {
  public static connection(): Response {
    return FakeAzure.json({ authenticatedUser: { id: octocatId, providerDisplayName: "The Octocat" } });
  }
}

class Urls {
  public static pullChangesUrl(iteration: number, skip: number = 0): string {
    return `https://dev.azure.com/fabrikam/_apis/git/repositories/${repositoryId}/pullRequests/12/`
      + `iterations/${String(iteration)}/changes?$top=1000${skip > 0 ? `&$skip=${String(skip)}` : ""}&$compareTo=0&api-version=7.1`;
  }

  public static projectPullUrl(number: number): string {
    return `https://dev.azure.com/fabrikam/web/_apis/git/pullrequests/${String(number)}?api-version=7.1`;
  }

  public static countedChangesUrl(skip: number): string {
    return Urls.pullChangesUrl(2, skip);
  }

  public static childUrl(id: number | string): string {
    return `https://dev.azure.com/fabrikam/_apis/wit/workItems/${id}`;
  }
}

class Answers {
  public static noPush(): Response {
    return new Response(null, { status: 404 });
  }

  public static pulledBy(): Response {
    return FakeAzure.json({ results: [{ [commit]: [{ pullRequestId: 12 }] }, {}] });
  }

  public static iterated(): Response {
    return FakeAzure.json({ value: [{ id: 1, sourceRefCommit: { commitId: otherCommit } }, { id: 2, sourceRefCommit: { commitId: commit } },
      { id: 3, sourceRefCommit: { commitId: commit } }] });
  }

  public static connection(): Response {
    return FakeAzure.json({ authenticatedUser: { id: personId, providerDisplayName: "Mona Lisa" } });
  }

  public static icon(body: string = storyIcon, type: string = "image/svg+xml; charset=utf-8"): Response {
    return new Response(body, { headers: { "Content-Type": type } });
  }

  public static types(): Response {
    return FakeAzure.json({ count: 2, value: [Payloads.workItemType(), { ...Payloads.workItemType("Bug"), states: [
      { name: "New", category: "Proposed" }, { name: "Closed", category: "Completed" }, { name: "Removed", category: "Removed" }] }] });
  }

  public static found(...items: readonly unknown[]): Response {
    return FakeAzure.json({ count: items.length, value: items });
  }

  public static listed(...ids: readonly number[]): Response {
    return FakeAzure.json({ queryType: "flat", workItems: ids.map(t => ({ id: t, url: Urls.childUrl(t) })) });
  }
}

class Payloads {
  public static said(count: number, changes: Readonly<Record<string, unknown>> = {}): Record<string, unknown>[] {
    return Array.from({ length: count }, (_t, i) => ({ id: i + 1, commentType: "text", content: `Comment ${i + 1}`, ...changes }));
  }

  public static threadOn(iteration: number, comments: readonly Readonly<Record<string, unknown>>[]): Record<string, unknown> {
    return { id: iteration * 10, pullRequestThreadContext: { iterationContext: { firstComparingIteration: 1, secondComparingIteration: iteration } }, comments };
  }

  public static pull(changes: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
    return {
      pullRequestId: 12, status: "active", isDraft: false, title: "Add the sign-in page", creationDate: "2027-01-15T09:30:00Z",
      createdBy: { displayName: "Mona Lisa", uniqueName: "monalisa@fabrikam.test" }, sourceRefName: "refs/heads/feature/sign-in", targetRefName: "refs/heads/main",
      lastMergeSourceCommit: { commitId: commit },
      reviewers: [{ displayName: "Octo Cat", uniqueName: "octocat@fabrikam.test", vote: 5, isRequired: true }, { displayName: "[Web Site]\\Web Team",
        uniqueName: "vstfs:///Classification/TeamProject/7f3c2a10-0000-0000-0000-000000000003\\Web Team", isContainer: true, vote: 0 }],
      repository: { id: repositoryId, name: "site", project: { id: projectId, name: "Web Site" } },
      ...changes
    };
  }

  public static forked(changes: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
    return Payloads.pull({ forkSource: { name: "refs/heads/feature/sign-in", repository: { id: "0d3c5b7a-0000-0000-0000-000000000001", name: "site",
      project: { id: "0d3c5b7a-0000-0000-0000-000000000002", name: "Forks" } } }, ...changes });
  }

  public static evaluation(status: string, name: string, isBlocking: boolean, type: string = "fa4e907d-c16b-4a4c-9dfa-4906e5d171dd"): Record<string, unknown> {
    return { status, configuration: { isBlocking, type: { id: type, displayName: name } } };
  }

  public static build(status: string, result: string | null, finished: boolean = !Object.isNull(result), started: boolean = true): Record<string, unknown> {
    return {
      status, ...Object.isNull(result) ? {} : { result }, definition: { name: "site-ci" }, _links: { web: { href: "https://dev.azure.com/fabrikam/web/_build/results?buildId=7" } },
      ...started ? { startTime: "2027-01-15T09:31:00Z" } : {}, ...finished ? { finishTime: "2027-01-15T09:41:00Z" } : {}
    };
  }

  public static asking(vote: number, changes: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
    return Payloads.pull({ reviewers: [{ id: "a1b2c3d4-0000-0000-0000-000000000001", uniqueName: "octocat@fabrikam.test", vote: 0 }, { uniqueName: "[web]\\Web Team", vote: 0 },
      { id: personId, uniqueName: "monalisa@fabrikam.test", vote }], ...changes });
  }

  public static workItem(fields: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
    return {
      id: 42,
      fields: {
        "System.TeamProject": "Web Site", "System.WorkItemType": "User Story", "System.Title": "Sign in with a token", "System.State": "Active",
        "System.AssignedTo": { displayName: "Mona Lisa", uniqueName: "monalisa@fabrikam.test" }, "System.IterationPath": "Web Site\\Sprint 3",
        "System.AreaPath": "Web Site\\Accounts", "System.Parent": 40, "System.ChangedDate": "2027-01-15T09:30:00Z", ...fields
      }
    };
  }

  public static workItemType(name: string = "User Story"): Record<string, unknown> {
    return {
      name, color: "009CCC", icon: { id: "icon_book", url: "https://fabrikam.visualstudio.com/_apis/wit/workItemIcons/icon_book" },
      states: [{ name: "New", color: "b2b2b2", category: "Proposed" }, { name: "Active", color: "007acc", category: "InProgress" },
        { name: "Closed", color: "339933", category: "Completed" }]
    };
  }

  public static comment(id: number, parent: number, content: string, changes: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
    return {
      id, parentCommentId: parent, author: { displayName: "Mona Lisa", uniqueName: "monalisa@fabrikam.test" }, content, publishedDate: "2027-01-15T10:00:00Z",
      lastUpdatedDate: "2027-01-15T10:00:00Z", commentType: "text", ...changes
    };
  }

  public static thread(id: number, status: string | undefined, threadContext: Readonly<Record<string, unknown>> | null | undefined,
    comments: readonly Record<string, unknown>[]): Record<string, unknown> {
    return { id, status, threadContext, comments, publishedDate: "2027-01-15T10:00:00Z", isDeleted: false, properties: {} };
  }

  public static batched(id: number, fields: Readonly<Record<string, unknown>> = {}, relations?: readonly Record<string, unknown>[]): Record<string, unknown> {
    return { ...Payloads.workItem(fields), id, ...Object.isUndefined(relations) ? {} : { relations } };
  }

  public static relation(rel: string, url: string): Record<string, unknown> {
    return { rel, url, attributes: { name: rel === "ArtifactLink" ? "Branch" : "Child" } };
  }

  public static subject(index: number, name: string = `Mona ${index}`): Record<string, unknown> {
    return { subjectKind: "user", descriptor: `aad.${index}`, displayName: name, principalName: `mona${index}@fabrikam.test`, mailAddress: null };
  }
}

class Expected {
  public static note(id: number, parent: number | null, body: string): HostComment {
    return new HostComment(id, parent, monalisa, Date.parse("2027-01-15T10:00:00Z"), body);
  }

  public static itemOf(id: number, title: string, parent: number | null): HostWorkItem {
    return new HostWorkItem("git-azure-devops", "fabrikam", "Web Site", id, story, title, "Active", WorkItemCategory.InProgress,
      `https://dev.azure.com/fabrikam/Web%20Site/_workitems/edit/${id}`, new HostPerson("monalisa@fabrikam.test", null, null, undefined, "Mona Lisa"), "Web Site\\Sprint 3",
      "Web Site\\Accounts", parent, Date.parse("2027-01-15T09:30:00Z"));
  }

  public static bare(item: HostWorkItem): HostWorkItemDetail {
    return new HostWorkItemDetail(item, null, null, null, null, null, [], [], 0, []);
  }
}

class Several {
  public static referenceOf(number: number, organization: string = "fabrikam"): HostReference {
    return new HostReference("git-azure-devops", organization, repositoryId, number);
  }
}

class OrganizationAccounts extends SeveralAccounts {
  public constructor() {
    super([new SignedInAccount(1, "monalisa", "fabrikam", monalisaToken), new SignedInAccount(2, "octocat", "contoso", octocatToken)]);
  }

  public override tokenFor(organization: string = ""): AzureCredential | null {
    return this.signedIn.find(t => t.organization === organization)?.token ?? null;
  }
}

class Failures {
  public static codeOf(error: unknown): string | null {
    return error instanceof MethodFailureException ? error.failure.code : null;
  }
}

describe("AzureReads", () => {
  it("reads a pull request as an item, with its project's page, its author's name and its branches, and no counts for one Azure DevOps finds no push of", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.pull()), Answers.noPush());
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostItem | null = await reads.readReferenceAsync(reference, signal);

    assert.deepEqual([read, azure.urls()], [item, [pullUrl, pullIterationsUrl]]);
  });

  it("counts the lines a pull request adds and removes and the files it changes at its latest push, asking for 100 files' line blocks at a time between its "
    + "common and head commits, a renamed file by both paths, an added one by its path and a deleted one by its original path alone", async () => {
    const azure = new FakeAzure();
    const pushes: Response = FakeAzure.json({ value: [{ id: 1, createdDate: "2027-01-15T09:30:00Z", sourceRefCommit: { commitId: otherCommit } },
      { id: 2, createdDate: "2027-01-15T10:30:00Z", sourceRefCommit: { commitId: commit }, commonRefCommit: { commitId: otherCommit } }] });
    const entries = [{ item: { path: "/docs", gitObjectType: "tree" }, changeType: "add" }, { item: { path: "/docs/guide.md" }, changeType: "edit, rename",
      originalPath: "/guide.md" }, { item: { path: "/src/new.ts" }, changeType: "add" }, { item: { path: "/old.md" }, changeType: "delete" },
    ...Array.from({ length: 98 }, (_, i) => ({ item: { path: `/src/f${String(i)}.ts` }, changeType: "edit" }))];
    const block = (changeType: string, originalLinesCount: number, modifiedLinesCount: number): object => ({ changeType, originalLineNumberStart: 1, originalLinesCount,
      modifiedLineNumberStart: 1, modifiedLinesCount });
    azure.answer(FakeAzure.json(Payloads.pull()), pushes, FakeAzure.json({ changeEntries: entries }),
      FakeAzure.json({ count: 4, value: [{ path: "/docs/guide.md", originalPath: "/guide.md", lineDiffBlocks: [block("none", 4, 4), block("add", 0, 3),
        block("Edit", 2, 5)] }, { path: "/src/new.ts", lineDiffBlocks: [block("add", 0, 10)] }, { originalPath: "/old.md", lineDiffBlocks: [block("delete", 4, 0)] },
      { path: "/src/f0.ts" }] }),
      FakeAzure.json({ count: 1, value: [{ path: "/src/f97.ts", lineDiffBlocks: [block("delete", 7, 0)] }] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostItem | null = await reads.readReferenceAsync(reference, signal);

    const posts = azure.requests.slice(3);
    assert.deepEqual([read?.changes?.additions, read?.changes?.deletions, read?.changes?.changedFiles], [18, 13, 101]);
    assert.deepEqual([azure.urls(), posts.map(t => t.init.method)], [[pullUrl, pullIterationsUrl, Urls.countedChangesUrl(0), fileDiffsUrl, fileDiffsUrl], ["POST", "POST"]]);
    assert.deepEqual(posts.map(t => t.body), [
      { baseVersionCommit: otherCommit, targetVersionCommit: commit, fileDiffParams: [{ path: "/docs/guide.md", originalPath: "/guide.md" }, { path: "/src/new.ts" },
        { originalPath: "/old.md" }, ...Array.from({ length: 97 }, (_, i) => ({ path: `/src/f${String(i)}.ts`, originalPath: `/src/f${String(i)}.ts` }))] },
      { baseVersionCommit: otherCommit, targetVersionCommit: commit, fileDiffParams: [{ path: "/src/f97.ts", originalPath: "/src/f97.ts" }] }]);
  });

  it("counts the files of a push past 1000, reading its changes 1000 at a time while a page comes back full", async () => {
    const azure = new FakeAzure();
    const pushed: Response = FakeAzure.json({ value: [{ id: 2, createdDate: "2027-01-15T10:30:00Z", sourceRefCommit: { commitId: commit },
      commonRefCommit: { commitId: otherCommit } }] });
    const page = (from: number, count: number): Response => FakeAzure.json({ changeEntries: Array.from({ length: count }, (_, i) => ({
      item: { path: `/f${String(from + i)}.ts` }, changeType: "edit" })) });
    azure.answer(FakeAzure.json(Payloads.pull()), pushed, page(0, 1000), page(1000, 500), ...Array.from({ length: 15 }, () => FakeAzure.json({ value: [] })));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostItem | null = await reads.readReferenceAsync(reference, signal);

    assert.deepEqual([read?.changes?.additions, read?.changes?.deletions, read?.changes?.changedFiles], [0, 0, 1500]);
    assert.deepEqual(azure.urls(), [pullUrl, pullIterationsUrl, Urls.countedChangesUrl(0), Urls.countedChangesUrl(1000), ...Array.from({ length: 15 }, () => fileDiffsUrl)]);
  });

  it("asks for a batch of line blocks Azure DevOps refuses again in halves, so a batch it refuses for its size still counts", async () => {
    const azure = new FakeAzure();
    const pushed: Response = FakeAzure.json({ value: [{ id: 2, createdDate: "2027-01-15T10:30:00Z", sourceRefCommit: { commitId: commit },
      commonRefCommit: { commitId: otherCommit } }] });
    const lines = (path: string, added: number): object => ({ path, lineDiffBlocks: [{ changeType: "add", originalLinesCount: 0, modifiedLinesCount: added }] });
    azure.answer(FakeAzure.json(Payloads.pull()), pushed, FakeAzure.json({ changeEntries: ["/a.ts", "/b.ts", "/c.ts"].map(path => ({ item: { path }, changeType: "edit" })) }),
      new Response(null, { status: 400 }), FakeAzure.json({ value: [lines("/a.ts", 2), lines("/b.ts", 3)] }), FakeAzure.json({ value: [lines("/c.ts", 4)] }));
    const log = new FakeModuleLog();
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), log);

    const read: HostItem | null = await reads.readReferenceAsync(reference, signal);

    assert.deepEqual([read?.changes?.additions, read?.changes?.deletions, read?.changes?.changedFiles, FakeAzure.linesOf(log)], [9, 0, 3, []]);
    assert.deepEqual(azure.requests.slice(3).map(t => JsonReader.fromValue(t.body).readObjectArray("fileDiffParams").map(f => f.readString("path"))),
      [["/a.ts", "/b.ts", "/c.ts"], ["/a.ts", "/b.ts"], ["/c.ts"]]);
  });

  it("leaves the counts unknown past 5000 files, reading no page after the one that passes them, without a common commit, or when Azure DevOps finds or can't answer a file's line blocks in time, logging why, and still fails a sign-out",
    async () => {
      const azure = new FakeAzure();
      const pushed = (common: boolean): Response => FakeAzure.json({ value: [{ id: 2, createdDate: "2027-01-15T10:30:00Z", sourceRefCommit: { commitId: commit },
        ...common ? { commonRefCommit: { commitId: otherCommit } } : {} }] });
      const changed = (count: number): Response => FakeAzure.json({ changeEntries: Array.from({ length: count }, (_, i) => ({ item: { path: `/f${String(i)}.ts` },
        changeType: "edit" })) });
      azure.answer(FakeAzure.json(Payloads.pull()), pushed(true), ...Array.from({ length: 6 }, () => changed(1000)),
        FakeAzure.json(Payloads.pull()), pushed(false), changed(1),
        FakeAzure.json(Payloads.pull()), pushed(true), new Response(null, { status: 404 }),
        FakeAzure.json(Payloads.pull()), pushed(true), changed(1), new Response(null, { status: 404 }),
        FakeAzure.json(Payloads.pull()), pushed(true), changed(1), new Response(null, { status: 500 }),
        FakeAzure.json(Payloads.pull()), pushed(true), changed(1), FakeAzure.json({ value: [{ path: "/f0.ts", lineDiffBlocks: [{ changeType: 1 }] }] }),
        FakeAzure.json(Payloads.pull()), pushed(true), changed(1));
      azure.fail(new DOMException("The request timed out.", "TimeoutError"));
      azure.answer(FakeAzure.json(Payloads.pull()), pushed(true), changed(1), new Response(null, { status: 401 }));
      const token = new FakeToken();
      const log = new FakeModuleLog();
      const reads = new AzureReads(new AzureApi(azure.fetch), token, log);

      const read: (HostItem | null)[] = [];
      for (let index = 0; index < 7; index++)
        read.push(await reads.readReferenceAsync(reference, signal));
      const refused: unknown = await reads.readReferenceAsync(reference, signal).then(() => null, (t: unknown) => t);

      assert.deepEqual(read, read.map(() => item));
      assert.deepEqual([Failures.codeOf(refused), token.refused, azure.requests.length], [FailureCode.Unauthorized, ["azure-token"], 34]);
      assert.deepEqual(FakeAzure.linesOf(log), ["Azure DevOps found no line blocks for the pull request's files.", "Azure DevOps refused the request (500).",
        "Azure DevOps' answer couldn't be read at $.value.0.lineDiffBlocks.0.changeType.", "Azure DevOps couldn't be reached."]
        .map(t => `Azure DevOps pull request !12 shows no line and file counts: ${t}`));
    });

  it("reads a draft, a completed pull request as merged and an abandoned one as closed, dated when it closed, and one with no creator", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.pull({ isDraft: true })), Answers.noPush(), FakeAzure.json(Payloads.pull({ status: "completed", closedDate: "2027-01-16T10:00:00Z" })), Answers.noPush(),
      FakeAzure.json(Payloads.pull({ status: "abandoned", closedDate: "2027-01-17T10:00:00Z", sourceRefName: "feature/raw" })), Answers.noPush(),
      FakeAzure.json({ ...Payloads.pull(), createdBy: undefined }), Answers.noPush());
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: (HostItem | null)[] = [];
    for (let index = 0; index < 4; index++)
      read.push(await reads.readReferenceAsync(reference, signal));

    assert.deepEqual(read.map(t => [t?.state, t?.closedAt, t?.changes?.headBranch, t?.author?.login ?? null]), [
      [ReferenceState.Draft, null, "feature/sign-in", "monalisa@fabrikam.test"],
      [ReferenceState.Merged, Date.parse("2027-01-16T10:00:00Z"), "feature/sign-in", "monalisa@fabrikam.test"],
      [ReferenceState.Closed, Date.parse("2027-01-17T10:00:00Z"), "feature/raw", "monalisa@fabrikam.test"],
      [ReferenceState.Open, null, "feature/sign-in", null]
    ]);
  });

  it("reads nothing when signed out, for another host, an organization or repository id it can't name, or a pull request Azure DevOps can't show", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 404 }), new Response(null, { status: 404 }));
    const signedIn = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const signedOut = new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog());

    const read: unknown[] = [
      await signedOut.readReferenceAsync(reference, signal), await signedOut.readPullRequestAsync(reference, signal),
      await signedIn.readReferenceAsync(new HostReference("git-github", "octocat", "hello-world", 12), signal),
      await signedIn.readReferenceAsync(new HostReference("git-azure-devops", "fab_rikam", repositoryId, 12), signal),
      await signedIn.readPullRequestAsync(new HostReference("git-azure-devops", "fabrikam", "site", 12), signal),
      await signedIn.readReferenceAsync(reference, signal), await signedIn.readPullRequestAsync(reference, signal)
    ];

    assert.deepEqual([read, azure.requests.length], [[null, null, null, null, null, null, null], 2]);
  });

  it("reads several pull requests with one request for each, four at a time, uncounted and in the list's order, leaving out one Azure DevOps doesn't show, one it "
    + "can't read, another host's and one of an organization with no account", async () => {
    const azure = new FakeAzure();
    const release: (response: Response) => void = azure.hold();
    azure.answer(new Response(null, { status: 404 }), FakeAzure.json({ status: "active" }), FakeAzure.json(Payloads.pull({ pullRequestId: 4 })),
      FakeAzure.json(Payloads.pull({ pullRequestId: 5, status: "completed", closedDate: "2027-01-16T10:00:00Z" })));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const reading: Promise<HostItemList> = reads.readReferencesAsync(new HostReferenceList([Several.referenceOf(1), new HostReference("git-github", "octocat", "hello-world", 7),
      Several.referenceOf(2), Several.referenceOf(3), new HostReference("git-azure-devops", "contoso", repositoryId, 8), Several.referenceOf(4), Several.referenceOf(5)]), signal);
    await azure.askedAsync(4);
    const together: number = azure.requests.length;
    release(FakeAzure.json(Payloads.pull({ pullRequestId: 1 })));
    const list: HostItemList = await reading;

    assert.deepEqual([together, azure.urls()], [4, [1, 2, 3, 4, 5].map(t => pullUrl.replace("/12?", `/${String(t)}?`))]);
    assert.deepEqual(list.items.map(t => [t.reference.number, t.state, t.changes]), [[1, ReferenceState.Open, item.changes], [4, ReferenceState.Open, item.changes],
      [5, ReferenceState.Merged, item.changes]]);
  });

  it("reads several pull requests with each account of their organizations, keeping what one read when the other fails, and failing when both did", async () => {
    const reads = (azure: FakeAzure): AzureReads => new AzureReads(new AzureApi(azure.fetch), new OrganizationAccounts(), new FakeModuleLog());
    const both = new HostReferenceList([Several.referenceOf(1), Several.referenceOf(2, "contoso")]);
    const half = new FakeAzure();
    half.answer(FakeAzure.json(Payloads.pull({ pullRequestId: 1 })), new Response(null, { status: 500 }));
    const none = new FakeAzure();
    none.answer(new Response(null, { status: 500 }), new Response(null, { status: 503 }));

    const read: HostItemList = await reads(half).readReferencesAsync(both, signal);
    const failed: unknown = await reads(none).readReferencesAsync(both, signal).then(() => null, (t: unknown) => t);

    assert.deepEqual([read.items.map(t => t.reference.number), half.requests.map(t => t.header("authorization")), Failures.codeOf(failed)],
      [[1], [monalisaToken.authorization, octocatToken.authorization], FailureCode.Unavailable]);
  });

  it("asks an account for no more pull requests once four at a time failed or Azure DevOps told it to wait, keeping what it read before", async () => {
    const list = new HostReferenceList([1, 2, 3, 4, 5].map(t => Several.referenceOf(t)));
    const failing = new FakeAzure();
    failing.answer(...[500, 500, 500, 500].map(status => new Response(null, { status })));
    const limited = new FakeAzure();
    limited.answer(...[1, 2, 3, 4].map(t => FakeAzure.json(Payloads.pull({ pullRequestId: t }), 200, { "Retry-After": "60" })));

    const failed: unknown = await new AzureReads(new AzureApi(failing.fetch), new FakeToken(), new FakeModuleLog()).readReferencesAsync(list, signal)
      .then(() => null, (t: unknown) => t);
    const kept: HostItemList = await new AzureReads(new AzureApi(limited.fetch), new FakeToken(), new FakeModuleLog()).readReferencesAsync(list, signal);

    assert.deepEqual([Failures.codeOf(failed), failing.requests.length, kept.items.map(t => t.reference.number), limited.requests.length],
      [FailureCode.Unavailable, 4, [1, 2, 3, 4], 4]);
  });

  it("signs an account out when Azure DevOps refuses its token for several pull requests, answers nothing of an account signed out meanwhile, "
    + "and fails with an unexpected error or the caller's stop", async () => {
    const list = new HostReferenceList([Several.referenceOf(1), Several.referenceOf(2)]);
    const refusing = new FakeAzure();
    refusing.answer(FakeAzure.json(Payloads.pull({ pullRequestId: 1 })), new Response(null, { status: 401 }));
    const refused = new FakeToken();
    refused.answer("refusedAsync", () => {
      refused.answer("token", null);
      return Promise.resolve();
    });
    const leaving = new FakeAzure();
    const release: (response: Response) => void = leaving.hold();
    leaving.answer(FakeAzure.json(Payloads.pull({ pullRequestId: 2 })));
    const left = new FakeToken();
    const broken = new FakeAzure();
    broken.fail(new RangeError("Unexpected."));
    broken.answer(FakeAzure.json(Payloads.pull({ pullRequestId: 2 })));
    const held = new FakeAzure();
    held.hold();
    held.hold();
    const stop = new AbortController();
    const readsOf = (azure: FakeAzure, token: FakeToken): AzureReads => new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const failure: unknown = await readsOf(refusing, refused).readReferencesAsync(list, signal).then(() => null, (t: unknown) => t);
    const reading: Promise<HostItemList> = readsOf(leaving, left).readReferencesAsync(list, signal);
    await leaving.askedAsync(2);
    left.answer("token", null);
    release(FakeAzure.json(Payloads.pull({ pullRequestId: 1 })));
    const nothing: HostItemList = await reading;
    const unexpected: unknown = await readsOf(broken, new FakeToken()).readReferencesAsync(list, signal).then(() => null, (t: unknown) => t);
    const stopping: Promise<unknown> = readsOf(held, new FakeToken()).readReferencesAsync(list, stop.signal).then(() => null, (t: unknown) => t);
    await held.askedAsync(2);
    stop.abort(new RangeError("Stopped."));

    assert.deepEqual([Failures.codeOf(failure), refused.refused, nothing.items], [FailureCode.Unauthorized, ["azure-token"], []]);
    assert.deepEqual([String(unexpected), String(await stopping)], ["RangeError: Unexpected.", "RangeError: Stopped."]);
  });

  it("reads a pull request with its reviewers' votes, its policies, its builds, its work items' state categories, a state its type doesn't list as proposed, and"
    + " whether it completes by itself", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.pull({ autoCompleteSetBy: { uniqueName: "monalisa@fabrikam.test" }, completionOptions: { mergeStrategy: "squash" },
      description: "Readers see **due dates**." })),
      FakeAzure.json({ value: [Payloads.evaluation("approved", "Minimum number of reviewers", true), Payloads.evaluation("running", "Build", false, "0609b952-1397-4640-95ec-e00a01b2c241")] }),
      FakeAzure.json({ value: [Payloads.build("completed", "succeeded"), Payloads.build("inProgress", null)] }), FakeAzure.json({ count: 5, value: Array.from({ length: 5 }, () => ({})) }),
      FakeAzure.json({ value: [{ id: "7521" }, { id: "7499" }] }),
      FakeAzure.json({ value: [Payloads.workItem({ "System.Title": "Export notes as Markdown files" }), { ...Payloads.workItem({ "System.WorkItemType": "Bug", "System.State": "Triaged" }), id: 7499 }] }),
      FakeAzure.json(Payloads.workItemType()), Answers.icon(), FakeAzure.json({ ...Payloads.workItemType("Bug"), color: "CC293D", icon: { id: "icon_insect" } }), FakeAzure.json({}, 404));
    const log = new FakeModuleLog();
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), log);

    const read: HostPullRequest | null = await reads.readPullRequestAsync(reference, signal);

    assert.deepEqual(FakeAzure.linesOf(log), ["Azure DevOps' icon_insect icon isn't shown: Azure DevOps answered 404."]);

    assert.deepEqual(read, new HostPullRequest(item, [
      new HostReviewer(new HostPerson("octocat@fabrikam.test", null, null, undefined, "Octo Cat"), 0.5, "Approved with suggestions", true),
      new HostReviewer(new HostPerson("[Web Site]\\Web Team", null, null), 0, "No vote", false)
    ], [
      new HostPolicy("Minimum number of reviewers", PolicyState.Approved, true, null), new HostPolicy("Build", PolicyState.Running, false, null)
    ], [
      new HostBuild("site-ci", CheckState.Succeeded, "https://dev.azure.com/fabrikam/web/_build/results?buildId=7", Date.parse("2027-01-15T09:31:00Z"),
        Date.parse("2027-01-15T09:41:00Z")),
      new HostBuild("site-ci", CheckState.Running, "https://dev.azure.com/fabrikam/web/_build/results?buildId=7", Date.parse("2027-01-15T09:31:00Z"), null)
    ], true, "Readers see **due dates**.", 5, [
      new HostWorkItemLink(42, "Export notes as Markdown files", story, "Active", WorkItemCategory.InProgress,
        "https://dev.azure.com/fabrikam/Web%20Site/_workitems/edit/42"),
      new HostWorkItemLink(7499, "Sign in with a token", new HostWorkItemType("Bug", "CC293D", "icon_insect"), "Triaged", WorkItemCategory.Proposed,
        "https://dev.azure.com/fabrikam/Web%20Site/_workitems/edit/7499")
    ], "squash"));
    assert.deepEqual(azure.urls(), [pullUrl, policiesUrl, buildsUrl, commitsUrl, linksUrl,
      "https://dev.azure.com/fabrikam/_apis/wit/workitemsbatch?api-version=7.1",
      typeUrl, iconUrl, "https://dev.azure.com/fabrikam/Web%20Site/_apis/wit/workitemtypes/Bug?api-version=7.1", "https://dev.azure.com/fabrikam/_apis/wit/workitemicons/icon_insect?color=CC293D&v=2&api-version=7.1"]);
  });

  it("names no auto-complete merge type without auto-complete, without completion options or when the options name none", async () => {
    const azure = new FakeAzure();
    const setBy = { uniqueName: "monalisa@fabrikam.test" };
    for (const changes of [{ completionOptions: { mergeStrategy: "squash" } }, { autoCompleteSetBy: setBy }, { autoCompleteSetBy: setBy, completionOptions: {
      deleteSourceBranch: true } }])
      azure.answer(FakeAzure.json(Payloads.pull(changes)), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: readonly (HostPullRequest | null)[] = [await reads.readPullRequestAsync(reference, signal), await reads.readPullRequestAsync(reference, signal),
      await reads.readPullRequestAsync(reference, signal)];

    assert.deepEqual(read.map(t => [t?.isAutoComplete, t?.autoCompleteMergeType]), [[false, null], [true, null], [true, null]]);
  });

  it("names a group reviewer by its display name, not the descriptor Azure DevOps gives as its unique name, which stays only for a blank display name or a person", async () => {
    const azure = new FakeAzure();
    const descriptor: string = "vstfs:///Framework/IdentityDomain/5d2f0c11-0000-0000-0000-000000000004\\sample_qa";
    azure.answer(FakeAzure.json(Payloads.pull({ reviewers: [{ displayName: "[Sample]\\sample_qa", uniqueName: descriptor, isContainer: true, vote: 0 },
      { displayName: " ", uniqueName: descriptor, isContainer: true, vote: 0 }, { displayName: "Octo Cat", uniqueName: "octocat@fabrikam.test", isContainer: false, vote: 0 }] })),
      FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostPullRequest | null = await reads.readPullRequestAsync(reference, signal);

    assert.deepEqual(read?.reviewers.map(t => t.person.login), ["[Sample]\\sample_qa", descriptor, "octocat@fabrikam.test"]);
  });

  it("reads each build's number and, for a build policy, the number of the build its evaluation ran, none for a build it didn't read or a policy that ran none",
    async () => {
      const azure = new FakeAzure();
      const buildType: string = "0609b952-1397-4640-95ec-e00a01b2c241";
      azure.answer(FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [
        { ...Payloads.evaluation("approved", "Build", true, buildType), context: { buildId: 71, buildDefinitionId: 3 } },
        { ...Payloads.evaluation("running", "Build", false, buildType), context: { buildId: 72 } },
        { ...Payloads.evaluation("queued", "Build", false, buildType), context: { buildId: 99 } },
        { ...Payloads.evaluation("queued", "Build", false, buildType), context: null },
        Payloads.evaluation("approved", "Minimum number of reviewers", true)
      ] }), FakeAzure.json({ value: [{ ...Payloads.build("completed", "succeeded"), id: 71, buildNumber: "20261121.4" }, { ...Payloads.build("inProgress", null), id: 72, buildNumber: "20261121.5" },
        Payloads.build("inProgress", null)] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }));
      const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

      const read: HostPullRequest | null = await reads.readPullRequestAsync(reference, signal);

      assert.deepEqual([read?.policies.map(t => t.buildNumber), read?.builds.map(t => t.number)],
        [["20261121.4", "20261121.5", null, null, null], ["20261121.4", "20261121.5", null]]);
    });

  it("names each vote, policy state and build state Azure DevOps answers, and one it doesn't know", async () => {
    const azure = new FakeAzure();
    const votes: readonly number[] = [10, 5, 0, -5, -10, 3];
    azure.answer(FakeAzure.json(Payloads.pull({ reviewers: votes.map(t => ({ uniqueName: "octocat@fabrikam.test", vote: t })) })),
      FakeAzure.json({ value: ["queued", "running", "approved", "rejected", "notApplicable", "broken"].map(t => Payloads.evaluation(t, "Policy", true)) }),
      FakeAzure.json({ value: [Payloads.build("notStarted", null, false, false), Payloads.build("inProgress", null), Payloads.build("cancelling", null), Payloads.build("completed", "succeeded"),
        Payloads.build("completed", "partiallySucceeded"), Payloads.build("completed", "canceled", true, false), Payloads.build("completed", "failed"), Payloads.build("completed", "unknown")] }),
      FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostPullRequest | null = await reads.readPullRequestAsync(reference, signal);

    assert.deepEqual(read?.reviewers.map(t => [t.vote, t.voteLabel]), [[1, "Approved"], [0.5, "Approved with suggestions"], [0, "No vote"],
      [-0.5, "Waiting for the author"], [-1, "Rejected"], [0.3, "Voted 3"]]);
    assert.deepEqual(read?.policies.map(t => t.state), [PolicyState.Queued, PolicyState.Running, PolicyState.Approved, PolicyState.Rejected,
      PolicyState.NotApplicable, PolicyState.Rejected]);
    assert.deepEqual(read?.builds.map(t => [t.state, Object.isNull(t.startedAt), Object.isNull(t.finishedAt)]), [[CheckState.Queued, true, true],
      [CheckState.Running, false, true], [CheckState.Running, false, true], [CheckState.Succeeded, false, false], [CheckState.Neutral, false, false],
      [CheckState.Neutral, true, false], [CheckState.Failed, false, false], [CheckState.Failed, false, false]]);
    assert.deepEqual([read?.isAutoComplete, read?.description, read?.commitCount, read?.workItems], [false, "", 0, []]);
  });

  it("reads a pull request with no policies, builds, commit count or work items when Azure DevOps can't show them", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.pull()), new Response(null, { status: 404 }), new Response(null, { status: 404 }), new Response(null, { status: 404 }),
      new Response(null, { status: 404 }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostPullRequest | null = await reads.readPullRequestAsync(reference, signal);

    assert.deepEqual([read?.policies, read?.builds, read?.commitCount, read?.workItems], [[], [], null, []]);
  });

  it("counts no commits past a page of 100, reads each work item type once, and reads none when the linked items are gone", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: Array.from({ length: 100 }, () => ({})) }),
      FakeAzure.json({ value: [{ id: "42" }, { id: "43" }] }), FakeAzure.json({ value: [Payloads.workItem(), { ...Payloads.workItem(), id: 43 }] }), FakeAzure.json(Payloads.workItemType()), Answers.icon());
    azure.answer(FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }),
      FakeAzure.json({ value: [{ id: "44" }] }), new Response(null, { status: 404 }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read = [await reads.readPullRequestAsync(reference, signal), await reads.readPullRequestAsync(reference, signal)];

    assert.deepEqual(read.map(t => [t?.commitCount, t?.workItems.map(w => w.id)]), [[null, [42, 43]], [0, []]]);
    assert.equal(azure.urls().filter(t => t === typeUrl).length, 1);
  });

  it("reads the linked work items it can, leaving out one Azure DevOps omits as deleted or unreadable", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }),
      FakeAzure.json({ value: [{ id: "42" }, { id: "43" }] }), FakeAzure.json({ value: [Payloads.workItem(), null] }), FakeAzure.json(Payloads.workItemType()), Answers.icon());
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostPullRequest | null = await reads.readPullRequestAsync(reference, signal);

    assert.deepEqual([read?.workItems.map(t => t.id), azure.requests[5]?.init.method, azure.requests[5]?.body], [[42], "POST",
      { ids: [42, 43], $expand: "Relations", errorPolicy: "Omit" }]);
  });

  it("reads over 200 linked work items in batches of 200", async () => {
    const azure = new FakeAzure();
    const ids: readonly number[] = Array.from({ length: 201 }, (_t, i) => i + 1);
    azure.answer(FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }),
      FakeAzure.json({ value: ids.map(t => ({ id: String(t) })) }), FakeAzure.json({ value: [Payloads.workItem()] }),
      FakeAzure.json({ value: [{ ...Payloads.workItem(), id: 201 }] }), FakeAzure.json(Payloads.workItemType()), Answers.icon());
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostPullRequest | null = await reads.readPullRequestAsync(reference, signal);

    assert.deepEqual([read?.workItems.map(t => t.id), azure.requests.filter(t => t.url.includes("workitemsbatch")).map(t => JsonReader.fromValue(t.body)
      .readNumberArray("ids").length)], [[42, 201], [200, 1]]);
  });

  it("fails as Unavailable for a linked work item whose id isn't a number", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }),
      FakeAzure.json({ value: [{ id: "7521a" }] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    assert.equal(Failures.codeOf(await reads.readPullRequestAsync(reference, signal).then(() => null, (t: unknown) => t)), FailureCode.Unavailable);
  });

  it("reads a pull request's threads with each one's state, file and line, keeping only people's text comments that aren't deleted", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ value: [
      Payloads.thread(1, "active", { filePath: "/src/sign in.ts", rightFileStart: { line: 14, offset: 1 }, rightFileEnd: { line: 16, offset: 1 } },
        [Payloads.comment(1, 0, "Should this **respect** local times?"), Payloads.comment(2, 1, "Yes, fixed.", { publishedDate: "2027-01-15T10:05:00Z" }),
          Payloads.comment(3, 1, "Never mind.", { isDeleted: true })]),
      Payloads.thread(2, "fixed", { filePath: "/README.md", rightFileStart: null, leftFileStart: { line: 3, offset: 1 } }, [Payloads.comment(1, 0, "Typo here.")]),
      Payloads.thread(3, undefined, null, [Payloads.comment(1, 0, "Ready once CI passes.")]),
      Payloads.thread(4, "wontFix", { filePath: "/site.css" }, [{ ...Payloads.comment(1, 0, "Rename this file."), parentCommentId: undefined }]),
      Payloads.thread(5, "byDesign", undefined, [Payloads.comment(1, 0, "Keep it.")]), Payloads.thread(6, "pending", undefined, [Payloads.comment(1, 0, "Waiting on design.")]),
      Payloads.thread(7, "closed", undefined, [Payloads.comment(1, 0, "Out of scope.")]), Payloads.thread(8, "unknown", undefined, [Payloads.comment(1, 0, "Noted.")]),
      Payloads.thread(9, "active", null, [Payloads.comment(1, 0, "Mona Lisa voted 10", { commentType: "system" })]),
      { ...Payloads.thread(10, "active", null, [Payloads.comment(1, 0, "Gone.")]), isDeleted: true },
      Payloads.thread(11, "active", null, [Payloads.comment(1, 0, "  "), Payloads.comment(2, 0, "Edited away.", { content: undefined })])
    ] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const threads: readonly HostThread[] = await reads.readPullRequestThreadsAsync(reference, signal);

    assert.deepEqual(threads, [
      new HostThread(1, ThreadStatus.Active, "/src/sign in.ts", 14, [Expected.note(1, null, "Should this **respect** local times?"),
        new HostComment(2, 1, monalisa, Date.parse("2027-01-15T10:05:00Z"), "Yes, fixed.")]),
      new HostThread(2, ThreadStatus.Resolved, "/README.md", 3, [Expected.note(1, null, "Typo here.")]),
      new HostThread(3, ThreadStatus.None, null, null, [Expected.note(1, null, "Ready once CI passes.")]),
      new HostThread(4, ThreadStatus.WontFix, "/site.css", null, [Expected.note(1, null, "Rename this file.")]),
      new HostThread(5, ThreadStatus.ByDesign, null, null, [Expected.note(1, null, "Keep it.")]),
      new HostThread(6, ThreadStatus.Pending, null, null, [Expected.note(1, null, "Waiting on design.")]),
      new HostThread(7, ThreadStatus.Closed, null, null, [Expected.note(1, null, "Out of scope.")]),
      new HostThread(8, ThreadStatus.None, null, null, [Expected.note(1, null, "Noted.")])
    ]);
    assert.deepEqual(azure.urls(), [threadsUrl]);
  });

  it("answers no threads signed out, for another host, organization or repository id, or a pull request Azure DevOps can't show", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 404 }));
    const signedIn = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: (readonly HostThread[])[] = [
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readPullRequestThreadsAsync(reference, signal),
      await signedIn.readPullRequestThreadsAsync(new HostReference("git-github", "octocat", "hello-world", 12), signal),
      await signedIn.readPullRequestThreadsAsync(new HostReference("git-azure-devops", "contoso", repositoryId, 12), signal),
      await signedIn.readPullRequestThreadsAsync(new HostReference("git-azure-devops", "fabrikam", "site", 12), signal),
      await signedIn.readPullRequestThreadsAsync(reference, signal)
    ];

    assert.deepEqual([read, azure.urls()], [[[], [], [], [], []], [threadsUrl]]);
  });

  it("signs out the token refused for the threads and fails as Unauthorized, and fails an unreadable thread as Unavailable", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 401 }), FakeAzure.json({ value: "none" }),
      FakeAzure.json({ value: [Payloads.thread(1, "active", null, [{ ...Payloads.comment(1, 0, "Fix"), author: undefined }])] }),
      FakeAzure.json({ value: [Payloads.thread(1, "active", { filePath: "/a.ts", rightFileStart: { line: 0, offset: 1 } }, [Payloads.comment(1, 0, "Fix")])] }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const failures: (string | null)[] = [];
    for (let i = 0; i < 4; i++)
      failures.push(Failures.codeOf(await reads.readPullRequestThreadsAsync(reference, signal).then(() => null, (t: unknown) => t)));

    assert.deepEqual([failures, token.refused], [[FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable],
      ["azure-token"]]);
  });

  it("drops the threads read for a token that changed while they were read", async () => {
    const azure = new FakeAzure();
    const token = new FakeToken();
    const release = azure.hold();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const reading = reads.readPullRequestThreadsAsync(reference, signal);
    await azure.askedAsync(1);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(FakeAzure.json({ value: [Payloads.thread(1, "active", null, [Payloads.comment(1, 0, "Fix")])] }));

    assert.deepEqual(await reading, []);
  });

  it("reads the commits a pull request brings, newest first, as their ids, first lines, authors and times, keeping 250 of more", async () => {
    const azure = new FakeAzure();
    const at: string = "2027-01-15T09:30:00Z";
    azure.answer(FakeAzure.json({ value: [{ commitId: commit, comment: "Fix the sign-in\r\n\r\nLonger text", author: { name: "Mona Lisa", date: at } },
      { commitId: otherCommit, author: { name: "Hubot", date: at } }] }),
    FakeAzure.json({ value: Array.from({ length: 251 }, () => ({ commitId: commit, comment: "Step", author: { name: "Mona Lisa", date: at } })) }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostPullRequestCommits[] = [await reads.readPullRequestCommitsAsync(reference, signal), await reads.readPullRequestCommitsAsync(reference, signal)];

    assert.deepEqual(read[0], new HostPullRequestCommits([new HostPullRequestCommit(commit, "Fix the sign-in", "Mona Lisa", Date.parse(at)),
      new HostPullRequestCommit(otherCommit, "", "Hubot", Date.parse(at))], false));
    assert.deepEqual([read[1]?.commits.length, read[1]?.hasMore], [250, true]);
    assert.deepEqual(azure.urls(), [pullCommitsUrl, pullCommitsUrl]);
  });

  it("answers no commits signed out, for another host, organization or repository id, or a pull request Azure DevOps can't show", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 404 }));
    const signedIn = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const none = new HostPullRequestCommits([], false);

    const read: HostPullRequestCommits[] = [
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readPullRequestCommitsAsync(reference, signal),
      await signedIn.readPullRequestCommitsAsync(new HostReference("git-github", "octocat", "hello-world", 12), signal),
      await signedIn.readPullRequestCommitsAsync(new HostReference("git-azure-devops", "contoso", repositoryId, 12), signal),
      await signedIn.readPullRequestCommitsAsync(new HostReference("git-azure-devops", "fabrikam", "site", 12), signal),
      await signedIn.readPullRequestCommitsAsync(reference, signal)
    ];

    assert.deepEqual([read, azure.urls()], [[none, none, none, none, none], [pullCommitsUrl]]);
  });

  it("signs out the token refused for the commits and fails as Unauthorized, and fails an unreadable commit as Unavailable", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 401 }), FakeAzure.json({ value: "none" }),
      FakeAzure.json({ value: [{ commitId: commit, comment: "Fix", author: { name: " ", date: "2027-01-15T09:30:00Z" } }] }),
      FakeAzure.json({ value: [{ commitId: commit, comment: "Fix", author: { name: "Mona Lisa", date: "never" } }] }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const failures: (string | null)[] = [];
    for (let i = 0; i < 4; i++)
      failures.push(Failures.codeOf(await reads.readPullRequestCommitsAsync(reference, signal).then(() => null, (t: unknown) => t)));

    assert.deepEqual([failures, token.refused], [[FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable],
      ["azure-token"]]);
  });

  it("drops the commits read for a token that changed while they were read", async () => {
    const azure = new FakeAzure();
    const token = new FakeToken();
    const release = azure.hold();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const reading = reads.readPullRequestCommitsAsync(reference, signal);
    await azure.askedAsync(1);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(FakeAzure.json({ value: [{ commitId: commit, comment: "Fix", author: { name: "Mona Lisa", date: "2027-01-15T09:30:00Z" } }] }));

    assert.deepEqual(await reading, new HostPullRequestCommits([], false));
  });

  it("reads a pull request's pushes newest first, with who pushed, when, and the head and common commits, keeping the newest 100 of more", async () => {
    const azure = new FakeAzure();
    const at: string = "2027-01-15T09:30:00Z";
    azure.answer(FakeAzure.json({ value: [
      { id: 1, author: { uniqueName: "monalisa@fabrikam.test" }, createdDate: at, sourceRefCommit: { commitId: otherCommit }, commonRefCommit: { commitId: commit } },
      { id: 2, createdDate: at, sourceRefCommit: { commitId: commit } }] }),
    FakeAzure.json({ value: Array.from({ length: 101 }, (_, i) => ({ id: i + 1, createdDate: at, sourceRefCommit: { commitId: commit } })) }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostPullRequestUpdates[] = [await reads.readPullRequestUpdatesAsync(reference, signal), await reads.readPullRequestUpdatesAsync(reference, signal)];

    assert.deepEqual(read[0], new HostPullRequestUpdates([new HostPullRequestUpdate(2, null, Date.parse(at), commit, null),
      new HostPullRequestUpdate(1, new HostPerson("monalisa@fabrikam.test", null, null), Date.parse(at), otherCommit, commit)], false));
    assert.deepEqual([read[1]?.updates.length, read[1]?.updates[0]?.number, read[1]?.updates[99]?.number, read[1]?.hasMore], [100, 101, 2, true]);
    assert.deepEqual(azure.urls(), [pullUpdatesUrl, pullUpdatesUrl]);
  });

  it("answers no pushes signed out, for another host, organization or repository id, or a pull request Azure DevOps can't show", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 404 }));
    const signedIn = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const none = new HostPullRequestUpdates([], false);

    const read: HostPullRequestUpdates[] = [
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readPullRequestUpdatesAsync(reference, signal),
      await signedIn.readPullRequestUpdatesAsync(new HostReference("git-github", "octocat", "hello-world", 12), signal),
      await signedIn.readPullRequestUpdatesAsync(new HostReference("git-azure-devops", "contoso", repositoryId, 12), signal),
      await signedIn.readPullRequestUpdatesAsync(new HostReference("git-azure-devops", "fabrikam", "site", 12), signal),
      await signedIn.readPullRequestUpdatesAsync(reference, signal)
    ];

    assert.deepEqual([read, azure.urls()], [[none, none, none, none, none], [pullUpdatesUrl]]);
  });

  it("signs out the token refused for the pushes and fails as Unauthorized, and fails an unreadable push as Unavailable", async () => {
    const azure = new FakeAzure();
    const at: string = "2027-01-15T09:30:00Z";
    azure.answer(new Response(null, { status: 401 }), FakeAzure.json({ value: "none" }),
      FakeAzure.json({ value: [{ id: 1, createdDate: at }] }),
      FakeAzure.json({ value: [{ id: 0, createdDate: at, sourceRefCommit: { commitId: commit } }] }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const failures: (string | null)[] = [];
    for (let i = 0; i < 4; i++)
      failures.push(Failures.codeOf(await reads.readPullRequestUpdatesAsync(reference, signal).then(() => null, (t: unknown) => t)));

    assert.deepEqual([failures, token.refused], [[FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable],
      ["azure-token"]]);
  });

  it("drops the pushes read for a token that changed while they were read", async () => {
    const azure = new FakeAzure();
    const token = new FakeToken();
    const release = azure.hold();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const reading = reads.readPullRequestUpdatesAsync(reference, signal);
    await azure.askedAsync(1);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(FakeAzure.json({ value: [{ id: 1, createdDate: "2027-01-15T09:30:00Z", sourceRefCommit: { commitId: commit } }] }));

    assert.deepEqual(await reading, new HostPullRequestUpdates([], false));
  });

  it("reads the files the latest push changes against the target branch, paths and kinds only, leaving out folders, with its commits, 1000 changes a page "
    + "while a page comes back full, keeping 5000 of more",
    async () => {
      const azure = new FakeAzure();
      const at: string = "2027-01-15T09:30:00Z";
      const pushes = (): Response => FakeAzure.json({ value: [{ id: 1, createdDate: at, sourceRefCommit: { commitId: otherCommit } },
        { id: 2, createdDate: at, sourceRefCommit: { commitId: commit }, commonRefCommit: { commitId: otherCommit } }] });
      azure.answer(pushes(), FakeAzure.json({ changeEntries: [
        { item: { path: "/src", gitObjectType: "tree" }, changeType: "add" },
        { item: { path: "/src/new.ts", gitObjectType: "blob" }, changeType: "add" },
        { item: { path: "/src/app.ts" }, changeType: "edit" },
        { item: { path: "/old.md" }, changeType: "delete" },
        { item: { path: "/docs/guide.md" }, changeType: "edit, rename", originalPath: "/guide.md" },
        { item: { path: "/docs/notes.md" }, changeType: "rename" }] }),
      pushes(), ...[0, 1, 2, 3, 4, 5].map(page => FakeAzure.json({ changeEntries: Array.from({ length: page < 5 ? 1000 : 1 },
        (_, i) => ({ item: { path: `/f${String(page * 1000 + i)}.ts` }, changeType: "edit" })) })),
      pushes(), FakeAzure.json({ changeEntries: Array.from({ length: 1000 }, (_, i) => ({ item: { path: `/d${String(i)}`, gitObjectType: i < 40 ? "tree" : "blob" },
        changeType: "add" })) }), FakeAzure.json({ changeEntries: [{ item: { path: "/last.ts" }, changeType: "add" }] }));
      const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

      const read: HostPullRequestFiles[] = [await reads.readPullRequestChangesAsync(reference, signal), await reads.readPullRequestChangesAsync(reference, signal),
        await reads.readPullRequestChangesAsync(reference, signal)];

      assert.deepEqual(read[0], new HostPullRequestFiles(commit, otherCommit, [new HostPullRequestFile("src/new.ts", FileChangeKind.Added, null),
        new HostPullRequestFile("src/app.ts", FileChangeKind.Modified, null), new HostPullRequestFile("old.md", FileChangeKind.Deleted, null),
        new HostPullRequestFile("docs/guide.md", FileChangeKind.Renamed, "guide.md"), new HostPullRequestFile("docs/notes.md", FileChangeKind.Modified, null)], false));
      assert.deepEqual([read[1]?.files.length, read[1]?.files[4999]?.path, read[1]?.hasMore], [5000, "f4999.ts", true]);
      assert.deepEqual([read[2]?.files.length, read[2]?.files[0]?.path, read[2]?.files.at(-1)?.path, read[2]?.hasMore], [961, "d40", "last.ts", false]);
      assert.deepEqual(azure.urls(), [pullUpdatesUrl, Urls.pullChangesUrl(2), pullUpdatesUrl, ...[0, 1, 2, 3, 4, 5].map(t => Urls.pullChangesUrl(2, t * 1000)), pullUpdatesUrl,
        Urls.pullChangesUrl(2), Urls.pullChangesUrl(2, 1000)]);
    });

  it("reads a deleted file by its old path when its entry's item names none or sends it as null, and leaves out an entry that names no path", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ value: [{ id: 2, createdDate: "2027-01-15T09:30:00Z", sourceRefCommit: { commitId: commit } }] }),
      FakeAzure.json({ changeEntries: [
        { item: { path: "/src/app.ts" }, changeType: "edit" },
        { item: { objectId: otherCommit }, changeType: "delete", originalPath: "/src/old.ts" },
        { item: { objectId: otherCommit, path: null }, changeType: "delete", originalPath: "/src/gone.ts" },
        { item: { objectId: otherCommit }, changeType: "rename", originalPath: "/docs/moved.md" },
        { item: { objectId: otherCommit }, changeType: "edit" }] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostPullRequestFiles = await reads.readPullRequestChangesAsync(reference, signal);

    assert.deepEqual(read, new HostPullRequestFiles(commit, null, [new HostPullRequestFile("src/app.ts", FileChangeKind.Modified, null),
      new HostPullRequestFile("src/old.ts", FileChangeKind.Deleted, null), new HostPullRequestFile("src/gone.ts", FileChangeKind.Deleted, null),
      new HostPullRequestFile("docs/moved.md", FileChangeKind.Modified, null)], false));
  });

  it("answers no files signed out, for another host, organization or repository id, a pull request Azure DevOps can't show, or one with no pushes", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 404 }), FakeAzure.json({ value: [] }),
      FakeAzure.json({ value: [{ id: 3, createdDate: "2027-01-15T09:30:00Z", sourceRefCommit: { commitId: commit } }] }), new Response(null, { status: 404 }));
    const signedIn = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const none = new HostPullRequestFiles(null, null, [], false);

    const read: HostPullRequestFiles[] = [
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readPullRequestChangesAsync(reference, signal),
      await signedIn.readPullRequestChangesAsync(new HostReference("git-github", "octocat", "hello-world", 12), signal),
      await signedIn.readPullRequestChangesAsync(new HostReference("git-azure-devops", "contoso", repositoryId, 12), signal),
      await signedIn.readPullRequestChangesAsync(new HostReference("git-azure-devops", "fabrikam", "site", 12), signal),
      await signedIn.readPullRequestChangesAsync(reference, signal),
      await signedIn.readPullRequestChangesAsync(reference, signal),
      await signedIn.readPullRequestChangesAsync(reference, signal)
    ];

    assert.deepEqual([read, azure.urls()], [[none, none, none, none, none, none, none], [pullUpdatesUrl, pullUpdatesUrl, pullUpdatesUrl, Urls.pullChangesUrl(3)]]);
  });

  it("signs out the token refused for the files and fails as Unauthorized, and fails an unreadable push or change as Unavailable", async () => {
    const azure = new FakeAzure();
    const pushes = (): Response => FakeAzure.json({ value: [{ id: 1, createdDate: "2027-01-15T09:30:00Z", sourceRefCommit: { commitId: commit } }] });
    azure.answer(new Response(null, { status: 401 }), FakeAzure.json({ value: [{ id: 1 }] }),
      pushes(), FakeAzure.json({ changeEntries: [{ changeType: "edit" }] }),
      pushes(), FakeAzure.json({ changeEntries: [{ item: { path: "/" }, changeType: "edit" }] }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const failures: (string | null)[] = [];
    for (let i = 0; i < 4; i++)
      failures.push(Failures.codeOf(await reads.readPullRequestChangesAsync(reference, signal).then(() => null, (t: unknown) => t)));

    assert.deepEqual([failures, token.refused], [[FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable],
      ["azure-token"]]);
  });

  it("drops the files read for a token that changed while they were read", async () => {
    const azure = new FakeAzure();
    const token = new FakeToken();
    const release = azure.hold();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const reading = reads.readPullRequestChangesAsync(reference, signal);
    await azure.askedAsync(1);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(FakeAzure.json({ value: [] }));

    assert.deepEqual(await reading, new HostPullRequestFiles(null, null, [], false));
  });

  it("reads the paths of a pull request's conflicts, keeping 100 of more", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ value: [{ conflictId: 1, conflictPath: "/src/app.ts", conflictType: "editEdit" }, { conflictId: 2, conflictPath: "/README.md" }] }),
      FakeAzure.json({ value: Array.from({ length: 101 }, (_, i) => ({ conflictId: i, conflictPath: `/f${String(i)}.ts` })) }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostPullRequestConflicts[] = [await reads.readPullRequestConflictsAsync(reference, signal),
      await reads.readPullRequestConflictsAsync(reference, signal)];

    assert.deepEqual(read[0], new HostPullRequestConflicts(["src/app.ts", "README.md"], false));
    assert.deepEqual([read[1]?.paths.length, read[1]?.paths[99], read[1]?.hasMore], [100, "f99.ts", true]);
    assert.deepEqual(azure.urls(), [pullConflictsUrl, pullConflictsUrl]);
  });

  it("answers no conflicts signed out, for another host, organization or repository id, or a pull request Azure DevOps can't show", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 404 }));
    const signedIn = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const none = new HostPullRequestConflicts([], false);

    const read: HostPullRequestConflicts[] = [
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readPullRequestConflictsAsync(reference, signal),
      await signedIn.readPullRequestConflictsAsync(new HostReference("git-github", "octocat", "hello-world", 12), signal),
      await signedIn.readPullRequestConflictsAsync(new HostReference("git-azure-devops", "contoso", repositoryId, 12), signal),
      await signedIn.readPullRequestConflictsAsync(new HostReference("git-azure-devops", "fabrikam", "site", 12), signal),
      await signedIn.readPullRequestConflictsAsync(reference, signal)
    ];

    assert.deepEqual([read, azure.urls()], [[none, none, none, none, none], [pullConflictsUrl]]);
  });

  it("signs out the token refused for the conflicts and fails as Unauthorized, fails an unreadable conflict as Unavailable, and drops a read for a changed token",
    async () => {
      const azure = new FakeAzure();
      azure.answer(new Response(null, { status: 401 }), FakeAzure.json({ value: [{ conflictId: 1 }] }));
      const token = new FakeToken();
      const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

      const failures: (string | null)[] = [];
      for (let i = 0; i < 2; i++)
        failures.push(Failures.codeOf(await reads.readPullRequestConflictsAsync(reference, signal).then(() => null, (t: unknown) => t)));
      const release = azure.hold();
      const reading = reads.readPullRequestConflictsAsync(reference, signal);
      await azure.askedAsync(3);
      token.answer("token", AzureCredential.ofToken("other-token"));
      release(FakeAzure.json({ value: [{ conflictPath: "/a.ts" }] }));

      assert.deepEqual([failures, token.refused, await reading], [[FailureCode.Unauthorized, FailureCode.Unavailable], ["azure-token"],
        new HostPullRequestConflicts([], false)]);
    });

  it("reads a branch's newest pull request with its builds and its policies other than builds as checks, its votes as the decision and those above zero as approvals", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ value: [Payloads.pull()] }),
      FakeAzure.json({ value: [Payloads.evaluation("rejected", "Comment requirements", true), Payloads.evaluation("running", "Build", true, "0609b952-1397-4640-95ec-e00a01b2c241")] }),
      FakeAzure.json({ value: [Payloads.build("inProgress", null)] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: BranchPullRequest = await reads.readBranchPullRequestAsync(new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/sign-in", null), signal);

    assert.deepEqual(read, new BranchPullRequest(item, [new HostCheck("site-ci", CheckState.Running, "https://dev.azure.com/fabrikam/web/_build/results?buildId=7"),
      new HostCheck("Comment requirements", CheckState.Failed, null)], ReviewDecision.Approved, 1));
    assert.deepEqual(azure.urls(), [listUrl, policiesUrl, buildsUrl]);
  });

  it("takes a branch's newest pull request from the repository itself, past newer ones from a fork, and none when only forks have one", async () => {
    const azure = new FakeAzure();
    const forks = [Payloads.forked({ pullRequestId: 15 }), Payloads.forked({ pullRequestId: 14 })];
    azure.answer(FakeAzure.json({ value: forks.slice(0, 1) }), FakeAzure.json({ value: [...forks, Payloads.pull({ forkSource: null }), Payloads.pull({ pullRequestId: 11 })] }),
      FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: forks.slice(0, 1) }), FakeAzure.json({ value: forks }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const query = new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/sign-in", null);

    const read = [await reads.readBranchPullRequestAsync(query, signal), await reads.readBranchPullRequestAsync(query, signal)];

    assert.deepEqual(read.map(t => t.pullRequest?.reference.number ?? null), [12, null]);
    const lists = [listUrl, listUrl.replace("$top=1&", () => "$top=100&")];
    assert.deepEqual(azure.urls(), [...lists, policiesUrl, buildsUrl, ...lists]);
  });

  it("names a fork's branch in the heads and the list's rows with the fork's project and repository, so it never matches the repository's own branch", async () => {
    const azure = new FakeAzure();
    const pulls = { value: [Payloads.forked({ pullRequestId: 15 }), Payloads.pull({ pullRequestId: 14, forkSource: {} }), Payloads.pull()] };
    azure.answer(FakeAzure.json(pulls), FakeAzure.json(pulls), ...Array.from({ length: 6 }, () => FakeAzure.json({ value: [] })));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const heads = await reads.readPullRequestHeadsAsync(new PullRequestHeadsQuery("dev.azure.com", "fabrikam/web/_git/site"), signal);
    const list = await reads.readPullRequestsAsync(new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site"), signal);

    const names = ["Forks/site:feature/sign-in", "ghost:feature/sign-in", "feature/sign-in"];
    assert.deepEqual([heads.rows.map(t => t.headBranch), list.rows.map(t => t.headBranch)], [names, names]);
  });

  it("keeps a pull request whose fork Azure DevOps doesn't name, missing or null, in the heads as a fork's, and never takes it for the branch's own", async () => {
    const unnamed: readonly Readonly<Record<string, unknown>>[] = [{}, { repository: null }, { repository: { name: "site" } }, { repository: { name: "site", project: null } },
      { repository: { name: "site", project: {} } }, { repository: { name: null, project: { name: "Forks" } } }];
    const forks = unnamed.map((forkSource, index) => Payloads.pull({ pullRequestId: index + 20, forkSource }));
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ value: [...forks, Payloads.pull()] }), FakeAzure.json({ value: forks.slice(0, 1) }), FakeAzure.json({ value: [...forks, Payloads.pull()] }),
      FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const heads = await reads.readPullRequestHeadsAsync(new PullRequestHeadsQuery("dev.azure.com", "fabrikam/web/_git/site"), signal);
    const own = await reads.readBranchPullRequestAsync(new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/sign-in", null), signal);

    assert.deepEqual(heads.rows.map(t => [t.reference.number, t.headBranch]), [...forks.map((_t, index) => [index + 20, "ghost:feature/sign-in"]), [12, "feature/sign-in"]]);
    assert.equal(own.pullRequest?.reference.number, 12);
  });

  it("notes the repository a pull request was read from, for a branch's, a commit's and a review request's, so its reference goes as that repository's account", async () => {
    const azure = new FakeAzure();
    const checks = (): Response[] => [FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] })];
    azure.answer(FakeAzure.json({ value: [Payloads.pull()] }), ...checks(), FakeAzure.json({ queries: [], results: [{ [commit]: [{ pullRequestId: 12 }] }, {}] }),
      FakeAzure.json(Payloads.pull()), ...checks(), Answers.connection(), FakeAzure.json({ value: [Payloads.asking(0)] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const noted: unknown[] = [reads.repositoryOf(reference)];

    await reads.readBranchPullRequestAsync(new BranchQuery("dev.azure.com", "fabrikam/web/_git/branch", "feature/sign-in", null), signal);
    noted.push(reads.repositoryOf(reference));
    await reads.readCommitPullRequestAsync(new CommitQuery("dev.azure.com", "fabrikam/web/_git/commit", commit), signal);
    noted.push(reads.repositoryOf(reference));
    await reads.readReviewRequestsAsync(new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/review"), signal);
    noted.push(reads.repositoryOf(reference));

    assert.deepEqual(noted, [null, new RepositoryAddress("dev.azure.com", "fabrikam/web/_git/branch"), new RepositoryAddress("dev.azure.com", "fabrikam/web/_git/commit"),
      new RepositoryAddress("dev.azure.com", "fabrikam/web/_git/review")]);
  });

  it("asks for the token of the repository's account by its address for a repository's read, and by its organization alone for a reference's", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ value: [] }), new Response(null, { status: 404 }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    await reads.readBranchPullRequestAsync(new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/sign-in", null), signal);
    await reads.readPullRequestAsync(new HostReference("git-azure-devops", "Fabrikam", "3411ebc1-d5aa-464f-9615-0b527bc66719", 12), signal);

    assert.deepEqual(token.asked, [["fabrikam", "dev.azure.com", "fabrikam/web/_git/site"], ["Fabrikam", null, null]]);
  });

  it("refuses a fresh read of a branch's pull request, without asking, while Azure DevOps holds the account, and still asks for one that isn't fresh", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 });
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ value: [] }, 200, { "Retry-After": "30" }), FakeAzure.json({ value: [] }, 200, { "Retry-After": "30" }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const query = new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/sign-in", null);
    const fresh = new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/sign-in", null, true);

    const read: unknown[] = [await reads.readBranchPullRequestAsync(fresh, signal), await reads.readBranchPullRequestAsync(query, signal),
      await reads.readBranchPullRequestAsync(fresh, signal).then(() => null, (error: unknown) => ApiOutcome.detailsOf(error))];
    vi.useRealTimers();

    assert.deepEqual([read, azure.requests.length], [[new BranchPullRequest(null, []), new BranchPullRequest(null, []), { rateLimitedUntil: 1_800_000_030_000 }], 2]);
  });

  it("reads a branch's completed pull request as merged and its abandoned one as closed, each at its closing time", async () => {
    const azure = new FakeAzure();
    for (const status of ["completed", "abandoned"])
      azure.answer(FakeAzure.json({ value: [Payloads.pull({ status, closedDate: "2027-01-16T10:00:00Z" })] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const query = new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/sign-in", null);

    const read: BranchPullRequest[] = [await reads.readBranchPullRequestAsync(query, signal), await reads.readBranchPullRequestAsync(query, signal)];

    assert.deepEqual(read.map(t => [t.pullRequest?.state, t.pullRequest?.closedAt]), [[ReferenceState.Merged, Date.parse("2027-01-16T10:00:00Z")],
      [ReferenceState.Closed, Date.parse("2027-01-16T10:00:00Z")]]);
  });

  it("reads the pull request holding a commit with one pull request query, before the one whose merge made it, and that one's checks, votes and approvals", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ queries: [], results: [{ [commit]: [{ pullRequestId: 12 }] }, { [commit]: [{ pullRequestId: 15 }] }] }), FakeAzure.json(Payloads.pull()),
      FakeAzure.json({ value: [Payloads.evaluation("approved", "Work items", false)] }), FakeAzure.json({ value: [] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: BranchPullRequest = await reads.readCommitPullRequestAsync(commitQuery, signal);

    assert.deepEqual(read, new BranchPullRequest(item, [new HostCheck("Work items", CheckState.Succeeded, null)], ReviewDecision.Approved, 1));
    assert.deepEqual([azure.urls(), azure.requests[0]?.init.method, azure.requests[0]?.body], [[queryUrl, Urls.projectPullUrl(12), policiesUrl, buildsUrl], "POST",
      { queries: [{ type: "commit", items: [commit] }, { type: "lastMergeCommit", items: [commit] }] }]);
  });

  it("counts the approvals of people only, since Azure DevOps copies a person's vote onto each group they voted for, and takes the decision from them", async () => {
    const group = (name: string, vote: number): Record<string, unknown> => ({ displayName: `[Web Site]\\${name}`, isContainer: true, vote,
      uniqueName: `vstfs:///Classification/TeamProject/7f3c2a10-0000-0000-0000-000000000003\\${name}` });
    const reviewers = [{ displayName: "Octo Cat", uniqueName: "octocat@fabrikam.test", vote: 10 }, { displayName: "Mona Lisa", uniqueName: "monalisa@fabrikam.test",
      vote: 5 }, group("Web Team", 10), group("Leads", 10), group("Reviewers", 5), group("Admins", -10)];
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ queries: [], results: [{ [commit]: [{ pullRequestId: 12 }] }] }), FakeAzure.json(Payloads.pull({ reviewers })),
      FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: BranchPullRequest = await reads.readCommitPullRequestAsync(commitQuery, signal);

    assert.deepEqual([read.approvals, read.reviewDecision], [2, ReviewDecision.Approved]);
  });

  it("shows a completed or abandoned pull request's policies still queued or running, and its builds that never started, as not run, keeping a build still running",
    async () => {
      const azure = new FakeAzure();
      for (const status of ["completed", "abandoned"])
        azure.answer(FakeAzure.json({ queries: [], results: [{ [commit]: [{ pullRequestId: 12 }] }] }),
          FakeAzure.json(Payloads.pull({ status, closedDate: "2027-01-16T10:00:00Z" })),
          FakeAzure.json({ value: [Payloads.evaluation("queued", "Status", false), Payloads.evaluation("running", "Comment requirements", true), Payloads.evaluation("approved", "Work items", false)] }),
          FakeAzure.json({ value: [Payloads.build("notStarted", null, false, false), Payloads.build("inProgress", null)] }));
      const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

      const read: BranchPullRequest[] = [await reads.readCommitPullRequestAsync(commitQuery, signal), await reads.readCommitPullRequestAsync(commitQuery, signal)];

      assert.deepEqual(read.map(t => t.checks.map(c => c.state)), [0, 1].map(() => [CheckState.Neutral, CheckState.Running, CheckState.Neutral, CheckState.Neutral,
        CheckState.Succeeded]));
    });

  it("reads the pull request whose merge made a commit when none holds it", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ results: [{ [commit]: [] }, { [commit]: [{ pullRequestId: 15 }] }] }), new Response(null, { status: 404 }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: BranchPullRequest = await reads.readCommitPullRequestAsync(commitQuery, signal);

    assert.deepEqual([read, azure.urls()], [new BranchPullRequest(null, []), [queryUrl, Urls.projectPullUrl(15)]]);
  });

  it("answers no pull request for a commit when signed out, for a remote that isn't Azure DevOps', when none brought it in or the repository is gone", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ results: [{}, {}] }), new Response(null, { status: 404 }));
    const none = new BranchPullRequest(null, []);

    const read: BranchPullRequest[] = [
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readCommitPullRequestAsync(commitQuery, signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readCommitPullRequestAsync(new CommitQuery("github.com", "octocat/hello-world", commit), signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken("azure-token", "contoso"), new FakeModuleLog()).readCommitPullRequestAsync(commitQuery, signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readCommitPullRequestAsync(commitQuery, signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readCommitPullRequestAsync(commitQuery, signal)
    ];

    assert.deepEqual([read, azure.urls()], [[none, none, none, none, none], [queryUrl, queryUrl]]);
  });

  it("signs out the token refused for a commit's pull request, fails an unreadable query answer as Unavailable, and drops the answer for a token that changed", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 401 }), FakeAzure.json({ results: [{ [commit]: [{ pullRequestId: "12" }] }] }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const failures: (string | null)[] = [];
    for (let i = 0; i < 2; i++)
      failures.push(Failures.codeOf(await reads.readCommitPullRequestAsync(commitQuery, signal).then(() => null, (t: unknown) => t)));
    const release = azure.hold();
    const reading = reads.readCommitPullRequestAsync(commitQuery, signal);
    await azure.askedAsync(3);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(FakeAzure.json({ results: [{}, {}] }));

    assert.deepEqual([failures, token.refused, await reading], [[FailureCode.Unauthorized, FailureCode.Unavailable], ["azure-token"], new BranchPullRequest(null, [])]);
  });

  it("counts the people's comments in the threads made on the commit's iterations of the pull request that brought it in, opening its files there",
    async () => {
      const azure = new FakeAzure();
      azure.answer(Answers.pulledBy(), FakeAzure.json(Payloads.pull()), Answers.iterated(), FakeAzure.json({ value: [
        Payloads.threadOn(2, [...Payloads.said(2), { id: 9, commentType: "system", content: "Policy changed" }]), Payloads.threadOn(3, [...Payloads.said(1), ...Payloads.said(1, { isDeleted: true })]),
        Payloads.threadOn(1, Payloads.said(4)), { id: 5, comments: Payloads.said(1) }, { id: 6, pullRequestThreadContext: null, comments: Payloads.said(1) },
        { id: 7, pullRequestThreadContext: {}, comments: Payloads.said(1) }, { id: 8, pullRequestThreadContext: { iterationContext: null }, comments: Payloads.said(1) },
        { ...Payloads.threadOn(2, Payloads.said(3)), isDeleted: true }] }));
      const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

      const read: HostCommitComments = await reads.readCommitCommentsAsync(commitQuery, signal);

      assert.deepEqual([read, azure.urls()], [new HostCommitComments(3, false, `${page}?_a=files&iteration=3`), [queryUrl, Urls.projectPullUrl(12), pullIterationsUrl,
        threadsUrl]]);
    });

  it("caps the count past 100 comments, and answers none with no comment on the commit, no pull request, or a pull request that's gone", async () => {
    const azure = new FakeAzure();
    azure.answer(Answers.pulledBy(), FakeAzure.json(Payloads.pull()), Answers.iterated(), FakeAzure.json({ value: [Payloads.threadOn(2, Payloads.said(101))] }), Answers.pulledBy(), FakeAzure.json(Payloads.pull()), Answers.iterated(),
      FakeAzure.json({ value: [Payloads.threadOn(1, Payloads.said(2))] }), FakeAzure.json({ results: [{}, {}] }), Answers.pulledBy(), FakeAzure.json(Payloads.pull()), new Response(null, { status: 404 }),
      FakeAzure.json({ value: [] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostCommitComments[] = [];
    for (let i = 0; i < 4; i++)
      read.push(await reads.readCommitCommentsAsync(commitQuery, signal));

    assert.deepEqual(read.map(t => [t.count, t.isCapped, t.url]), [[100, true, `${page}?_a=files&iteration=3`], [0, false, null], [0, false, null], [0, false, null]]);
  });

  it("answers no comments without asking Azure DevOps when signed out or for another organization or host, and none for a token that changed", async () => {
    const azure = new FakeAzure();
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());
    const release = azure.hold();

    const read: HostCommitComments[] = [await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readCommitCommentsAsync(commitQuery, signal),
      await reads.readCommitCommentsAsync(new CommitQuery("github.com", "octocat/hello-world", commit), signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken("azure-token", "contoso"), new FakeModuleLog()).readCommitCommentsAsync(commitQuery, signal)];
    const reading = reads.readCommitCommentsAsync(commitQuery, signal);
    await azure.askedAsync(1);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(FakeAzure.json({ results: [{}, {}] }));
    read.push(await reading);

    assert.deepEqual([read, azure.urls()], [Array.from({ length: 4 }, () => HostCommitComments.none()), [queryUrl]]);
  });

  it("signs out the token refused for a commit's comments, and fails an iteration it can't read as Unavailable", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 401 }), Answers.pulledBy(), FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [{ id: 2 }] }), FakeAzure.json({ value: [] }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const failures: (string | null)[] = [];
    for (let i = 0; i < 2; i++)
      failures.push(Failures.codeOf(await reads.readCommitCommentsAsync(commitQuery, signal).then(() => null, (t: unknown) => t)));

    assert.deepEqual([failures, token.refused], [[FailureCode.Unauthorized, FailureCode.Unavailable], ["azure-token"]]);
  });

  it("decides changes are asked for when any vote is below zero, approved when one is above and none below, and waiting otherwise", async () => {
    const azure = new FakeAzure();
    const query = new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/sign-in", null);
    for (const votes of [[10, -5], [0, 0]]) {
      azure.answer(FakeAzure.json({ value: [Payloads.pull({ reviewers: votes.map(t => ({ uniqueName: "octocat@fabrikam.test", vote: t })) })] }),
        FakeAzure.json({ value: [Payloads.evaluation("queued", "Status", false), Payloads.evaluation("approved", "Work items", false), Payloads.evaluation("notApplicable", "Merge strategy", false)] }),
        FakeAzure.json({ value: [] }));
    }
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: BranchPullRequest[] = [await reads.readBranchPullRequestAsync(query, signal), await reads.readBranchPullRequestAsync(query, signal)];

    assert.deepEqual(read.map(t => t.reviewDecision), [ReviewDecision.ChangesRequested, ReviewDecision.Waiting]);
    assert.deepEqual(read[0]?.checks.map(t => t.state), [CheckState.Queued, CheckState.Succeeded, CheckState.Neutral]);
  });

  it("answers no pull request when signed out, for a remote that isn't Azure DevOps', or when the branch has none or the repository is gone", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ value: [] }), new Response(null, { status: 404 }));
    const query = new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/sign-in", null);
    const none = new BranchPullRequest(null, []);

    const read: BranchPullRequest[] = [
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readBranchPullRequestAsync(query, signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readBranchPullRequestAsync(new BranchQuery("github.com", "octocat/hello-world", "main", null), signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readBranchPullRequestAsync(query, signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readBranchPullRequestAsync(query, signal)
    ];

    assert.deepEqual([read, azure.requests.length], [[none, none, none, none], 2]);
  });

  it("signs out the token Azure DevOps refuses and fails as Unauthorized, and fails an unreadable answer as Unavailable", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 401 }), FakeAzure.json(Payloads.pull({ title: " " })), FakeAzure.json({ value: "none" }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const failures: (string | null)[] = [
      Failures.codeOf(await reads.readReferenceAsync(reference, signal).then(() => null, (t: unknown) => t)),
      Failures.codeOf(await reads.readPullRequestAsync(reference, signal).then(() => null, (t: unknown) => t)),
      Failures.codeOf(await reads.readBranchPullRequestAsync(new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "main", null), signal)
        .then(() => null, (t: unknown) => t))
    ];

    assert.deepEqual([failures, token.refused], [[FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable], ["azure-token"]]);
  });

  it("reads the active pull requests with each one's approving votes, its builds and its policies other than builds counted as checks, and its source and target branches", async () => {
    const azure = new FakeAzure();
    const draft = Payloads.pull({ pullRequestId: 13, isDraft: true, title: "Try the new layout", reviewers: [{ uniqueName: "octocat@fabrikam.test", vote: -10 }],
      sourceRefName: "refs/heads/layout/grid", targetRefName: "refs/heads/feature/sign-in" });
    azure.answer(FakeAzure.json({ value: [Payloads.pull(), draft] }),
      FakeAzure.json({ value: [Payloads.evaluation("rejected", "Comment requirements", true), Payloads.evaluation("running", "Build", true, "0609b952-1397-4640-95ec-e00a01b2c241")] }),
      FakeAzure.json({ value: [Payloads.build("completed", "succeeded")] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const list: HostPullRequestList = await reads.readPullRequestsAsync(new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site"), signal);

    assert.deepEqual(list, new HostPullRequestList([new HostPullRequestRow(reference, "Add the sign-in page", page, false, 1, 1, 1, 0, "feature/sign-in", "main"),
      new HostPullRequestRow(new HostReference("git-azure-devops", "fabrikam", repositoryId, 13), "Try the new layout",
        "https://dev.azure.com/fabrikam/Web%20Site/_git/site/pullrequest/13", true, 0, 0, 0, 0, "layout/grid", "feature/sign-in")], false));
    assert.deepEqual(azure.urls().slice(0, 3), [
      "https://dev.azure.com/fabrikam/web/_apis/git/repositories/site/pullrequests?searchCriteria.status=active&$top=21&api-version=7.1", policiesUrl, buildsUrl]);
  });

  it("reads the active pull requests' heads and bases from the list read alone, with the head commit only after a test merge that succeeded, at most 100", async () => {
    const azure = new FakeAzure();
    const draft = Payloads.pull({ pullRequestId: 13, isDraft: true, title: "Try the new layout", sourceRefName: "refs/heads/layout/grid", targetRefName: "refs/heads/feature/sign-in" });
    const pullsOf = (count: number): Response => FakeAzure.json({ value: Array.from({ length: count }, (_t, index) => Payloads.pull({ pullRequestId: index + 1 })) });
    const merged = { mergeStatus: "succeeded" };
    const waiting = Payloads.pull({ pullRequestId: 14, mergeStatus: "queued" });
    const unsaid = Payloads.pull({ pullRequestId: 15 });
    azure.answer(FakeAzure.json({ value: [Payloads.pull(merged), { ...draft, ...merged }, waiting, unsaid] }), pullsOf(101), pullsOf(100));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const query = new PullRequestHeadsQuery("dev.azure.com", "fabrikam/web/_git/site");

    const lists = [await reads.readPullRequestHeadsAsync(query, signal), await reads.readPullRequestHeadsAsync(query, signal),
      await reads.readPullRequestHeadsAsync(query, signal)];

    assert.deepEqual(lists[0], new HostPullRequestHeads([new HostPullRequestHead(reference, "Add the sign-in page", page, "feature/sign-in", "main",
      undefined, commit),
      new HostPullRequestHead(new HostReference("git-azure-devops", "fabrikam", repositoryId, 13), "Try the new layout",
        "https://dev.azure.com/fabrikam/Web%20Site/_git/site/pullrequest/13", "layout/grid", "feature/sign-in", undefined, commit),
      ...[14, 15].map(t => new HostPullRequestHead(new HostReference("git-azure-devops", "fabrikam", repositoryId, t), "Add the sign-in page",
        `https://dev.azure.com/fabrikam/Web%20Site/_git/site/pullrequest/${t}`, "feature/sign-in", "main"))], false));
    assert.deepEqual([lists[1]?.rows.length, lists[1]?.hasMore, lists[1]?.rows.at(-1)?.reference.number, lists[2]?.rows.length, lists[2]?.hasMore, azure.urls()],
      [100, true, 100, 100, false, Array.from({ length: 3 }, () =>
        "https://dev.azure.com/fabrikam/web/_apis/git/repositories/site/pullrequests?searchCriteria.status=active&$top=101&api-version=7.1")]);
  });

  it("reads the active pull requests of a later page, after those of the pages before it", async () => {
    const azure = new FakeAzure();
    const pullsOf = (count: number): Response => FakeAzure.json({ value: Array.from({ length: count }, (_t, index) => Payloads.pull({ pullRequestId: index + 1 })) });
    azure.answer(pullsOf(101), pullsOf(1));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const lists = [await reads.readPullRequestHeadsAsync(new PullRequestHeadsQuery("dev.azure.com", "fabrikam/web/_git/site", 2), signal),
      await reads.readPullRequestHeadsAsync(new PullRequestHeadsQuery("dev.azure.com", "fabrikam/web/_git/site", 3), signal)];

    assert.deepEqual(lists.map(t => [t.rows.length, t.hasMore]), [[100, true], [1, false]]);
    assert.deepEqual(azure.urls(), [100, 200].map(t =>
      `https://dev.azure.com/fabrikam/web/_apis/git/repositories/site/pullrequests?searchCriteria.status=active&$top=101&$skip=${t}&api-version=7.1`));
  });

  it("answers signed out or none for the heads as for the list, signed out once the token changed, and says when a repository isn't shown", async () => {
    const azure = new FakeAzure();
    const token = new FakeToken();
    const release = azure.hold();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());
    const query = new PullRequestHeadsQuery("dev.azure.com", "fabrikam/web/_git/site");

    const reading = reads.readPullRequestHeadsAsync(query, signal);
    await azure.askedAsync(1);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(FakeAzure.json({ value: [Payloads.pull()] }));
    const changed = await reading;
    azure.answer(new Response(null, { status: 404 }));
    const lists = [await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readPullRequestHeadsAsync(query, signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readPullRequestHeadsAsync(new PullRequestHeadsQuery("github.com", "octocat/hello-world"), signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readPullRequestHeadsAsync(new PullRequestHeadsQuery("dev.azure.com", "contoso/web/_git/site"), signal),
      changed, await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readPullRequestHeadsAsync(new PullRequestHeadsQuery("dev.azure.com", "fabrikam/web/_git/gone"), signal)];

    assert.deepEqual([lists, azure.requests.length], [[HostPullRequestHeads.signedOut(), new HostPullRequestHeads([], false), HostPullRequestHeads.unseen(),
      HostPullRequestHeads.signedOut(), HostPullRequestHeads.unseen()], 2]);
  });

  it("signs out the token Azure DevOps refuses for the heads and fails as Unauthorized, and fails a head it can't read as Unavailable", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 401 }), FakeAzure.json({ value: [Payloads.pull({ title: " " })] }), FakeAzure.json({ value: [Payloads.pull({ sourceRefName: "refs/heads/" })] }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());
    const query = new PullRequestHeadsQuery("dev.azure.com", "fabrikam/web/_git/site");

    const failures = [Failures.codeOf(await reads.readPullRequestHeadsAsync(query, signal).then(() => null, (t: unknown) => t)),
      Failures.codeOf(await reads.readPullRequestHeadsAsync(query, signal).then(() => null, (t: unknown) => t)),
      Failures.codeOf(await reads.readPullRequestHeadsAsync(query, signal).then(() => null, (t: unknown) => t))];

    assert.deepEqual([failures, token.refused], [[FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable], ["azure-token"]]);
  });

  it("reads 20 pull requests and tells there are more past them, and none for a repository that is gone", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ value: Array.from({ length: 21 }, (_t, index) => Payloads.pull({ pullRequestId: index + 1 })) }),
      ...Array.from({ length: 40 }, () => FakeAzure.json({ value: [] })), new Response(null, { status: 404 }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const query = new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site");

    const lists = [await reads.readPullRequestsAsync(query, signal), await reads.readPullRequestsAsync(new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/gone"), signal)];

    assert.deepEqual(lists.map(t => [t.rows.length, t.rows.at(-1)?.reference.number, t.hasMore, t.isSignedIn]), [[20, 20, true, true], [0, undefined, false, true]]);
    assert.deepEqual(azure.requests.length, 42);
  });

  it("answers signed out when signed out or once the token changed, and none for another host or organization, without asking Azure DevOps", async () => {
    const azure = new FakeAzure();
    const token = new FakeToken();
    const release = azure.hold();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const reading = reads.readPullRequestsAsync(new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site"), signal);
    await azure.askedAsync(1);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(FakeAzure.json({ value: [] }));
    const lists = [await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readPullRequestsAsync(new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site"), signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readPullRequestsAsync(new RepositoryQuery("github.com", "octocat/hello-world"), signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readPullRequestsAsync(new RepositoryQuery("dev.azure.com", "contoso/web/_git/site"), signal),
      await reading];

    assert.deepEqual([lists, azure.requests.length], [[HostPullRequestList.signedOut(), new HostPullRequestList([], false), new HostPullRequestList([], false),
      HostPullRequestList.signedOut()], 1]);
  });

  it("signs out the token Azure DevOps refuses for the pull requests and fails as Unauthorized, and fails a row it can't read as Unavailable", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 401 }), FakeAzure.json({ value: [Payloads.pull({ title: " " })] }), FakeAzure.json({ value: [] }), FakeAzure.json({ value: [] }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());
    const query = new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site");

    const failures = [Failures.codeOf(await reads.readPullRequestsAsync(query, signal).then(() => null, (t: unknown) => t)),
      Failures.codeOf(await reads.readPullRequestsAsync(query, signal).then(() => null, (t: unknown) => t))];

    assert.deepEqual([failures, token.refused], [[FailureCode.Unauthorized, FailureCode.Unavailable], ["azure-token"]]);
  });

  it("reads the person's id once, then the active pull requests that list them as a reviewer who hasn't voted, the newest first", async () => {
    const azure = new FakeAzure();
    azure.answer(Answers.connection(), FakeAzure.json({ value: [Payloads.asking(0), Payloads.asking(10, { pullRequestId: 13 }), Payloads.asking(0, { pullRequestId: 14, isDraft: true,
      title: "Try the new layout", creationDate: "2027-01-16T08:00:00Z" }), Payloads.pull({ pullRequestId: 15 })] }), FakeAzure.json({ value: [] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const query = new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site");

    const lists = [await reads.readReviewRequestsAsync(query, signal), await reads.readReviewRequestsAsync(query, signal)];

    assert.deepEqual(lists, [new HostReviewRequestList([new HostReviewRequest(new HostReference("git-azure-devops", "fabrikam", repositoryId, 14), "Try the new layout",
      "https://dev.azure.com/fabrikam/Web%20Site/_git/site/pullrequest/14", true, Date.parse("2027-01-16T08:00:00Z"), "monalisa"),
    new HostReviewRequest(reference, "Add the sign-in page", page, false, Date.parse("2027-01-15T09:30:00Z"), "monalisa")], false), new HostReviewRequestList([], false)]);
    assert.deepEqual(azure.urls(), [connectionUrl, reviewRequestsUrl, reviewRequestsUrl]);
  });

  it("reads 100 review requests and tells there are more past them, none for a repository that is gone, and the id again for a new token", async () => {
    const azure = new FakeAzure();
    azure.answer(Answers.connection(), FakeAzure.json({ value: Array.from({ length: 101 }, (_t, index) => Payloads.asking(0, { pullRequestId: index + 1 })) }),
      new Response(null, { status: 404 }), Answers.connection(), FakeAzure.json({ value: [] }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());
    const query = new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site");

    const lists = [await reads.readReviewRequestsAsync(query, signal), await reads.readReviewRequestsAsync(new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/gone"),
      signal)];
    token.answer("token", AzureCredential.ofToken("other-token"));
    lists.push(await reads.readReviewRequestsAsync(query, signal));

    assert.deepEqual(lists.map(t => [t.rows.length, t.hasMore, t.isSignedIn]), [[100, true, true], [0, false, true], [0, false, true]]);
    assert.deepEqual(azure.urls().filter(t => t === connectionUrl).length, 2);
  });

  it("answers signed out when signed out or once the token changed, and none for another host or organization, without asking Azure DevOps", async () => {
    const azure = new FakeAzure();
    const token = new FakeToken();
    const release = azure.hold();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const reading = reads.readReviewRequestsAsync(new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site"), signal);
    await azure.askedAsync(1);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(Answers.connection());
    azure.answer(FakeAzure.json({ value: [Payloads.asking(0)] }));
    const lists = [await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readReviewRequestsAsync(new RepositoryQuery("dev.azure.com",
      "fabrikam/web/_git/site"), signal),
    await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readReviewRequestsAsync(new RepositoryQuery("github.com", "octocat/hello-world"), signal),
    await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).readReviewRequestsAsync(new RepositoryQuery("dev.azure.com", "contoso/web/_git/site"), signal),
    await reading];

    assert.deepEqual([lists, azure.requests.length], [[HostReviewRequestList.signedOut(), new HostReviewRequestList([], false), new HostReviewRequestList([], false),
      HostReviewRequestList.signedOut()], 2]);
  });

  it("signs out the token Azure DevOps refuses for the review requests, and fails as Unavailable when it can't read the person's id", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 401 }), FakeAzure.json({ authenticatedUser: { id: " " } }), new Response(null, { status: 404 }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());
    const query = new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site");

    const failures = [Failures.codeOf(await reads.readReviewRequestsAsync(query, signal).then(() => null, (t: unknown) => t)),
      Failures.codeOf(await reads.readReviewRequestsAsync(query, signal).then(() => null, (t: unknown) => t)),
      Failures.codeOf(await reads.readReviewRequestsAsync(query, signal).then(() => null, (t: unknown) => t))];

    assert.deepEqual([failures, token.refused], [[FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable], ["azure-token"]]);
  });

  it("merges the review requests of every account signed in to the organization, each naming its account, and drops one that signs out while the other stays", async () => {
    const azure = new FakeAzure();
    const octocats = (): Response => FakeAzure.json({ value: [Payloads.asking(10, { pullRequestId: 13, creationDate: "2027-01-16T08:00:00Z" })] });
    azure.answer(Answers.connection(), FakeAzure.json({ value: [Payloads.asking(0)] }), Octocat.connection(), octocats(), FakeAzure.json({ value: [Payloads.asking(0)] }));
    const release = azure.hold();
    const tokens = new SeveralAccounts(twoInFabrikam);
    const reads = new AzureReads(new AzureApi(azure.fetch), tokens, new FakeModuleLog());
    const query = new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site");
    const thirteen = new HostReviewRequest(new HostReference("git-azure-devops", "fabrikam", repositoryId, 13), "Add the sign-in page",
      "https://dev.azure.com/fabrikam/Web%20Site/_git/site/pullrequest/13", false, Date.parse("2027-01-16T08:00:00Z"), "octocat");

    const merged = await reads.readReviewRequestsAsync(query, signal);
    const reading = reads.readReviewRequestsAsync(query, signal);
    await azure.askedAsync(6);
    tokens.held = [monalisaToken];
    release(octocats());
    const duringSignOut = await reading;
    azure.answer(FakeAzure.json({ value: [Payloads.asking(0)] }));
    const oneLeft = await reads.readReviewRequestsAsync(query, signal);

    assert.deepEqual(merged, new HostReviewRequestList([thirteen,
      new HostReviewRequest(reference, "Add the sign-in page", page, false, Date.parse("2027-01-15T09:30:00Z"), "monalisa")], false));
    assert.deepEqual([duringSignOut.rows.map(t => [t.reference.number, t.account]), duringSignOut.hasMore, oneLeft.rows.map(t => [t.reference.number, t.account])],
      [[[12, "monalisa"]], false, [[12, "monalisa"]]]);
    assert.deepEqual(azure.urls(), [connectionUrl, reviewRequestsUrl, connectionUrl, octocatRequestsUrl, reviewRequestsUrl, octocatRequestsUrl, reviewRequestsUrl]);
    assert.deepEqual(azure.requests.map(t => t.header("Authorization")), [monalisaToken, monalisaToken, octocatToken, octocatToken, monalisaToken, octocatToken,
      monalisaToken].map(t => t.authorization));
  });

  it("answers the other accounts' review requests with more past them when one account's read fails, fails when every read does, and reads no other organization's account", async () => {
    const azure = new FakeAzure();
    azure.answer(Answers.connection(), FakeAzure.json({ value: [Payloads.asking(0)] }), new Response(null, { status: 404 }),
      new Response(null, { status: 500 }), new Response(null, { status: 404 }),
      Answers.connection(), FakeAzure.json({ value: [Payloads.asking(0)] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new SeveralAccounts(twoInFabrikam), new FakeModuleLog());
    const query = new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site");

    const partly = await reads.readReviewRequestsAsync(query, signal);
    const failure = Failures.codeOf(await reads.readReviewRequestsAsync(query, signal).then(() => null, (t: unknown) => t));
    const elsewhere = await new AzureReads(new AzureApi(azure.fetch), new SeveralAccounts([new SignedInAccount(1, "monalisa", "fabrikam", monalisaToken),
      new SignedInAccount(2, "kim", "contoso", octocatToken)]), new FakeModuleLog()).readReviewRequestsAsync(query, signal);

    assert.deepEqual([partly.rows.map(t => [t.reference.number, t.account]), partly.hasMore, failure, elsewhere.rows.map(t => [t.reference.number, t.account]),
      elsewhere.hasMore], [[[12, "monalisa"]], true, FailureCode.Unavailable, [[12, "monalisa"]], false]);
    assert.deepEqual(azure.urls(), [connectionUrl, reviewRequestsUrl, connectionUrl, reviewRequestsUrl, connectionUrl, connectionUrl, reviewRequestsUrl]);
  });

  it("passes on a review request read that fails in a way it doesn't know, even when another account's read answers", async () => {
    const azure = new FakeAzure();
    azure.fail(new RangeError("Unexpected."));
    azure.answer(Octocat.connection(), FakeAzure.json({ value: [] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new SeveralAccounts(twoInFabrikam), new FakeModuleLog());

    const failure: unknown = await reads.readReviewRequestsAsync(new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site"), signal).then(() => null, (t: unknown) => t);

    assert.deepEqual([failure instanceof RangeError, azure.urls()], [true, [connectionUrl, connectionUrl, octocatRequestsUrl]]);
  });

  it("reads the merge types every merge-type policy allows, in Azure DevOps's order, a policy with no allow settings by its legacy useSquashMerge, or all four without one or when the policies can't be shown", async () => {
    const azure = new FakeAzure();
    const limit = (settings: Readonly<Record<string, boolean>>): Record<string, unknown> => ({ status: "approved",
      configuration: { isBlocking: true, type: { id: "fa4e907d-c16b-4a4c-9dfa-4916e5d171ab", displayName: "Limit merge types" }, settings } });
    azure.answer(FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [limit({ allowRebaseMerge: true, allowSquash: true, allowRebase: false }),
      limit({ allowSquash: true, allowRebaseMerge: true, allowNoFastForward: true }), Payloads.evaluation("approved", "Build", true, "0609b952-1397-4640-95ec-e00a01b2c241")] }),
    FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [limit({ useSquashMerge: true })] }),
    FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [limit({}), limit({ allowNoFastForward: true, allowSquash: true })] }),
    FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [limit({ useSquashMerge: false })] }),
    FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [limit({ useSquashMerge: false, allowSquash: true })] }),
    FakeAzure.json(Payloads.pull()), FakeAzure.json({ value: [Payloads.evaluation("approved", "Minimum number of reviewers", true)] }),
    FakeAzure.json(Payloads.pull()), new Response(null, { status: 404 }), new Response(null, { status: 404 }), FakeAzure.json(Payloads.pull({ repository: {} })));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const types: unknown[] = [];
    for (let attempt = 0; attempt < 8; attempt++)
      types.push(await reads.readMergeTypesAsync(reference, signal));
    const failure: unknown = await reads.readMergeTypesAsync(reference, signal).then(() => null, (t: unknown) => t);

    const all = ["noFastForward", "squash", "rebase", "rebaseMerge"];
    assert.deepEqual([types, failure instanceof MethodFailureException ? failure.failure.code : failure], [[["squash", "rebaseMerge"], ["squash"], ["noFastForward"], ["noFastForward"], ["squash"], all, all, null],
      FailureCode.Unavailable]);
    assert.deepEqual(azure.urls(), [...Array(7).fill([pullUrl, policiesUrl]).flat(), pullUrl, pullUrl]);
  });

  it("reads no merge types when signed out, for another host or organization, or once the token changed while it read", async () => {
    const azure = new FakeAzure();
    const token = new FakeToken();
    const release = azure.hold();
    azure.answer(FakeAzure.json({ value: [] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const reading = reads.readMergeTypesAsync(reference, signal);
    await azure.askedAsync(1);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(FakeAzure.json(Payloads.pull()));
    const read = [await reading, await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readMergeTypesAsync(reference, signal),
      await reads.readMergeTypesAsync(new HostReference("git-github", "octocat", "hello-world", 12), signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken("azure-token", "contoso"), new FakeModuleLog()).readMergeTypesAsync(reference, signal)];

    assert.deepEqual([read, azure.requests.length], [[null, null, null, null], 2]);
  });

  it("drops an answer for a token that was signed out or changed while it was read", async () => {
    const azure = new FakeAzure();
    const token = new FakeToken();
    const release = azure.hold();
    const releaseFull = azure.hold();
    const releaseBranch = azure.hold();
    azure.answer(Answers.noPush());
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const reading = reads.readReferenceAsync(reference, signal);
    const readingFull = reads.readPullRequestAsync(reference, signal);
    const readingBranch = reads.readBranchPullRequestAsync(new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "main", null), signal);
    await azure.askedAsync(3);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(FakeAzure.json(Payloads.pull()));
    releaseFull(new Response(null, { status: 404 }));
    releaseBranch(FakeAzure.json({ value: [] }));

    assert.deepEqual([await reading, await readingFull, await readingBranch], [null, null, new BranchPullRequest(null, [])]);
  });

  it("reads a work item with its type's name, colour and icon, its state's category, its page, assignee, iteration, area and parent", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.workItem()), FakeAzure.json(Payloads.workItemType()), Answers.icon());
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostWorkItem | null = await reads.readWorkItemAsync(workItemQuery, signal);

    assert.deepEqual([read, azure.urls()], [storyItem, [workItemUrl, typeUrl, iconUrl]]);
  });

  it("reads a work item with no assignee, iteration, area, parent or change time, and one whose state its type doesn't list as proposed", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.workItem({ "System.AssignedTo": undefined, "System.IterationPath": undefined, "System.AreaPath": undefined,
      "System.Parent": undefined, "System.ChangedDate": undefined, "System.State": "Triaged" })), FakeAzure.json(Payloads.workItemType()), Answers.icon());
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostWorkItem | null = await reads.readWorkItemAsync(workItemQuery, signal);

    assert.deepEqual(read, new HostWorkItem("git-azure-devops", "fabrikam", "Web Site", 42, story, "Sign in with a token", "Triaged",
      WorkItemCategory.Proposed, "https://dev.azure.com/fabrikam/Web%20Site/_workitems/edit/42", null, null, null, null));
  });

  it("reads each type of a project once for an account, in any letter case, and again for another account", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.workItem()), FakeAzure.json(Payloads.workItemType()), Answers.icon(), FakeAzure.json(Payloads.workItem({ "System.WorkItemType": "user story" })),
      FakeAzure.json(Payloads.workItem()), FakeAzure.json(Payloads.workItemType()), Answers.icon());
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const first = await reads.readWorkItemAsync(workItemQuery, signal);
    const again = await reads.readWorkItemAsync(workItemQuery, signal);
    token.answer("token", AzureCredential.ofToken("other-token"));
    const other = await reads.readWorkItemAsync(workItemQuery, signal);

    assert.deepEqual([first, again, other], [storyItem, storyItem, storyItem]);
    assert.deepEqual(azure.urls(), [workItemUrl, typeUrl, iconUrl, workItemUrl, workItemUrl, typeUrl, iconUrl]);
  });

  it("answers null signed out, for another host's or organization's query and for a work item Azure DevOps doesn't show", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 404 }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: (HostWorkItem | null)[] = [
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readWorkItemAsync(workItemQuery, signal),
      await reads.readWorkItemAsync(new WorkItemQuery("git-github", "fabrikam", 42), signal),
      await reads.readWorkItemAsync(new WorkItemQuery("git-azure-devops", "fab_rikam", 42), signal),
      await reads.readWorkItemAsync(workItemQuery, signal)
    ];

    assert.deepEqual([read, azure.urls()], [[null, null, null, null], [workItemUrl]]);
  });

  it("signs out the token refused for a work item, and fails as Unavailable on a type it can't find or an unreadable item or type", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 401 }), FakeAzure.json(Payloads.workItem()), new Response(null, { status: 404 }),
      FakeAzure.json(Payloads.workItem({ "System.Title": " " })), FakeAzure.json(Payloads.workItemType()), Answers.icon(), FakeAzure.json({ id: 42 }),
      FakeAzure.json(Payloads.workItem({ "System.WorkItemType": "Bug" })), FakeAzure.json({ ...Payloads.workItemType("Bug"), color: "blue" }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const failures: (string | null)[] = [];
    for (let attempt = 0; attempt < 5; attempt++)
      failures.push(Failures.codeOf(await reads.readWorkItemAsync(workItemQuery, signal).then(() => null, (t: unknown) => t)));

    assert.deepEqual([failures, token.refused, azure.requests.length], [[FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable,
      FailureCode.Unavailable, FailureCode.Unavailable], ["azure-token"], 9]);
  });

  it("drops a work item read for a token that changed while it was read, and keeps no type read for the old token", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.workItem()));
    const releaseType = azure.hold();
    azure.answer(FakeAzure.json(Payloads.workItem()), FakeAzure.json(Payloads.workItemType()), Answers.icon(), Answers.icon(), FakeAzure.json(Payloads.workItem()));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const reading = reads.readWorkItemAsync(workItemQuery, signal);
    await azure.askedAsync(2);
    token.answer("token", AzureCredential.ofToken("other-token"));
    const other = await reads.readWorkItemAsync(workItemQuery, signal);
    releaseType(FakeAzure.json(Payloads.workItemType()));
    const dropped = await reading;
    const again = await reads.readWorkItemAsync(workItemQuery, signal);

    assert.deepEqual([dropped, other, again], [null, storyItem, storyItem]);
    assert.deepEqual(azure.urls(), [workItemUrl, typeUrl, workItemUrl, typeUrl, iconUrl, iconUrl, workItemUrl]);
  });

  it("shows a type without its icon, logging why, when the icon read can't reach Azure DevOps or isn't answered in time", async () => {
    const unreachable = new FakeAzure();
    unreachable.answer(FakeAzure.json(Payloads.workItem()), FakeAzure.json(Payloads.workItemType()));
    unreachable.fail(new TypeError("fetch failed"));
    const late = new FakeAzure();
    late.answer(FakeAzure.json(Payloads.workItem()), FakeAzure.json(Payloads.workItemType()));
    late.fail(new DOMException("The operation timed out.", "TimeoutError"));
    const log = new FakeModuleLog();

    const read: readonly (HostWorkItem | null)[] = [await new AzureReads(new AzureApi(unreachable.fetch), new FakeToken(), log).readWorkItemAsync(workItemQuery, signal),
      await new AzureReads(new AzureApi(late.fetch), new FakeToken(), log).readWorkItemAsync(workItemQuery, signal)];

    assert.deepEqual(read.map(t => [t?.id, t?.type.name, t?.type.image]), [[42, "User Story", null], [42, "User Story", null]]);
    assert.deepEqual(FakeAzure.linesOf(log), ["Azure DevOps' icon_book icon isn't shown: Azure DevOps couldn't be reached.",
      "Azure DevOps' icon_book icon isn't shown: Azure DevOps couldn't be reached."]);
  });

  it("passes on an icon read that fails in a way it doesn't know, and asks for the type again after a read that failed", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.workItem()), FakeAzure.json(Payloads.workItemType()));
    azure.fail(new RangeError("Unexpected."));
    azure.answer(FakeAzure.json(Payloads.workItem()), FakeAzure.json(Payloads.workItemType()), Answers.icon());
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const failed: unknown = await reads.readWorkItemAsync(workItemQuery, signal).then(() => null, (t: unknown) => t);
    const again = await reads.readWorkItemAsync(workItemQuery, signal);

    assert.ok(failed instanceof RangeError);
    assert.deepEqual([again, azure.urls()], [storyItem, [workItemUrl, typeUrl, iconUrl, workItemUrl, typeUrl, iconUrl]]);
  });

  it("reads a type once for reads of it that run together, and runs that read to its end for the others when one caller stops", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.workItem()), FakeAzure.json(Payloads.workItem()));
    const releaseType = azure.hold();
    azure.answer(Answers.icon());
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());
    const stopping = new AbortController();

    const stopped = reads.readWorkItemAsync(workItemQuery, stopping.signal).then(() => null, (t: unknown) => t);
    const reading = reads.readWorkItemAsync(workItemQuery, signal);
    await azure.askedAsync(3);
    stopping.abort(new Error("Stopped."));
    releaseType(FakeAzure.json(Payloads.workItemType()));

    assert.deepEqual([await stopped, await reading, azure.urls()], [new Error("Stopped."), storyItem, [workItemUrl, workItemUrl, typeUrl, iconUrl]]);
  });

  it("drops a type read that fails after the token changed, keeping the type read for the new token", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.workItem()));
    const releaseType = azure.hold();
    azure.answer(FakeAzure.json(Payloads.workItem()), FakeAzure.json(Payloads.workItemType()), Answers.icon(), FakeAzure.json(Payloads.workItem()));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const reading = reads.readWorkItemAsync(workItemQuery, signal).then(() => null, (t: unknown) => t);
    await azure.askedAsync(2);
    token.answer("token", AzureCredential.ofToken("other-token"));
    const other = await reads.readWorkItemAsync(workItemQuery, signal);
    releaseType(new Response(null, { status: 404 }));
    const failed: unknown = await reading;
    const again = await reads.readWorkItemAsync(workItemQuery, signal);

    assert.deepEqual([Failures.codeOf(failed), other, again], [FailureCode.Unavailable, storyItem, storyItem]);
    assert.deepEqual(azure.urls(), [workItemUrl, typeUrl, workItemUrl, typeUrl, iconUrl, workItemUrl]);
  });

  it("asks nothing for another organization than the token's, so its refusal never signs the token out, and reads its own in any letter case", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json(Payloads.pull()), Answers.noPush());
    const token = new FakeToken("azure-token", "Fabrikam");
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());
    const other: HostReference = new HostReference("git-azure-devops", "contoso", repositoryId, 12);

    const read = [await reads.readReferenceAsync(other, signal), await reads.readPullRequestAsync(other, signal),
      await reads.readBranchPullRequestAsync(new BranchQuery("dev.azure.com", "contoso/web/_git/site", "feature/sign-in", null), signal),
      await reads.readWorkItemAsync(new WorkItemQuery("git-azure-devops", "contoso", 42), signal),
      await reads.readReferenceAsync(reference, signal)];

    assert.deepEqual([read, azure.urls(), token.refused], [[null, null, new BranchPullRequest(null, []), null, item], [pullUrl, pullIterationsUrl], []]);
  });
});

const wiqlUrl: string = "https://dev.azure.com/fabrikam/Web%20Site/_apis/wit/wiql?$top=200&api-version=7.1";
const batchUrl: string = "https://dev.azure.com/fabrikam/_apis/wit/workitemsbatch?api-version=7.1";
const typesUrl: string = "https://dev.azure.com/fabrikam/Web%20Site/_apis/wit/workitemtypes?api-version=7.1";
const mine: WorkItemsQuery = new WorkItemsQuery("git-azure-devops", "fabrikam", "Web Site", WorkItemScope.Mine, []);
const commitLink: string = `vstfs:///Git/Commit/${projectId}%2F${repositoryId}%2F${commit}`;

describe("AzureReads, work items", () => {
  it("reads the person's work items that aren't closed with their ancestors, parents first, each with its plan, criteria and links", async () => {
    const azure = new FakeAzure();
    const linked: readonly Record<string, unknown>[] = [Payloads.relation("System.LinkTypes.Hierarchy-Forward", Urls.childUrl(43)),
      Payloads.relation("System.LinkTypes.Hierarchy-Forward", Urls.childUrl(43)), Payloads.relation("System.LinkTypes.Hierarchy-Reverse", Urls.childUrl(40)),
      Payloads.relation("ArtifactLink", `vstfs:///Git/PullRequestId/${projectId}%2F${repositoryId.toUpperCase()}%2F752`),
      Payloads.relation("ArtifactLink", `vstfs:///Git/Ref/${projectId}%2F${repositoryId}%2FGBusers%2Fkim%2F42-sign-in`),
      Payloads.relation("ArtifactLink", `vstfs:///Git/Ref/${projectId}%2F${repositoryId}%2FGTv1.0`), Payloads.relation("ArtifactLink", commitLink),
      Payloads.relation("ArtifactLink", commitLink), Payloads.relation("ArtifactLink", "vstfs:///Build/Build/7"), Payloads.relation("Hyperlink", "https://example.com/42")];
    azure.answer(Answers.types(), Answers.listed(43, 42), Answers.found(
      Payloads.batched(43, { "System.Title": "Export the note", "System.Parent": 42, "Microsoft.VSTS.Scheduling.Effort": 3,
        "Microsoft.VSTS.Scheduling.RemainingWork": 4, "Microsoft.VSTS.Scheduling.CompletedWork": 2.5, "Microsoft.VSTS.Common.BacklogPriority": 20 }),
      Payloads.batched(42, { "Microsoft.VSTS.Scheduling.StoryPoints": 5, "Microsoft.VSTS.Scheduling.Size": 8, "Microsoft.VSTS.Common.StackRank": 1000.5,
        "Microsoft.VSTS.Common.AcceptanceCriteria": "<div>Readers see a due date &amp; a note.</div><div><br></div><ul><li>48 h</li><li>2&nbsp;h</li></ul>" },
      linked)), Answers.found(Payloads.batched(40, { "System.Title": "Export all notes", "System.Parent": undefined,
      "Microsoft.VSTS.Common.AcceptanceCriteria": "<p> </p>" }, [])), FakeAzure.json(Payloads.workItemType()), Answers.icon());
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: readonly HostWorkItemDetail[] = await reads.readWorkItemsAsync(mine, signal).then(t => t.items);

    assert.deepEqual(read, [Expected.bare(Expected.itemOf(40, "Export all notes", null)),
      new HostWorkItemDetail(storyItem, 5, null, null, 1000.5, "Readers see a due date & a note.\n\n48 h\n2 h", [43],
        [new HostReference("git-azure-devops", "fabrikam", repositoryId, 752)], 2, ["users/kim/42-sign-in"]),
      new HostWorkItemDetail(Expected.itemOf(43, "Export the note", 42), 3, 4, 2.5, 20, null, [], [], 0, [])]);
    assert.deepEqual(azure.urls(), [typesUrl, wiqlUrl, batchUrl, batchUrl, typeUrl, iconUrl]);
    assert.deepEqual([azure.requests[1]?.init.method, azure.requests[1]?.header("Content-Type"), azure.requests[1]?.body, azure.requests[2]?.body,
      azure.requests[3]?.body], ["POST", "application/json", { query: "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND "
      + "[System.AssignedTo] = @Me AND [System.State] NOT IN ('Closed', 'Removed') ORDER BY [System.ChangedDate] DESC" },
    { ids: [43, 42], $expand: "Relations", errorPolicy: "Omit" }, { ids: [40], $expand: "Relations", errorPolicy: "Omit" }]);
  });

  it("merges the work items of every account signed in to the organization, each naming its account, an item both list once, and names none once one stays", async () => {
    const azure = new FakeAzure();
    const loose = (id: number, title: string): Record<string, unknown> => Payloads.batched(id, { "System.Title": title, "System.Parent": undefined }, []);
    azure.answer(Answers.types(), Answers.listed(42), Answers.found(loose(42, "Sign in with a token")), FakeAzure.json(Payloads.workItemType()), Answers.icon(),
      Answers.types(), Answers.listed(44, 42), Answers.found(loose(44, "Export the note"), loose(42, "Sign in with a token")), FakeAzure.json(Payloads.workItemType()), Answers.icon(),
      Answers.types(), Answers.listed(42), Answers.found(loose(42, "Sign in with a token")));
    const tokens = new SeveralAccounts(twoInFabrikam);
    const reads = new AzureReads(new AzureApi(azure.fetch), tokens, new FakeModuleLog());
    const named = (id: number, title: string, account: string | null): HostWorkItemDetail =>
      new HostWorkItemDetail(Expected.itemOf(id, title, null), null, null, null, null, null, [], [], 0, [], null, account);

    const merged = await reads.readWorkItemsAsync(mine, signal);
    tokens.held = [monalisaToken];
    const oneLeft = await reads.readWorkItemsAsync(mine, signal);

    assert.deepEqual([merged, oneLeft], [new HostWorkItemList([named(42, "Sign in with a token", "monalisa"), named(44, "Export the note", "octocat")], false),
      new HostWorkItemList([named(42, "Sign in with a token", null)], false)]);
    assert.deepEqual(azure.requests.filter(t => t.url === wiqlUrl).map(t => t.header("Authorization")), [monalisaToken.authorization, octocatToken.authorization, monalisaToken.authorization]);
  });

  it("reads each work item type and its icon once for each of two accounts in one organization, however often the merged list is read", async () => {
    const azure = new FakeAzure();
    const loose = (id: number): Record<string, unknown> => Payloads.batched(id, { "System.Title": "Sign in with a token", "System.Parent": undefined }, []);
    azure.answer(Answers.types(), Answers.listed(42), Answers.found(loose(42)), FakeAzure.json(Payloads.workItemType()), Answers.icon(), Answers.types(), Answers.listed(42), Answers.found(loose(42)), FakeAzure.json(Payloads.workItemType()),
      Answers.icon(), Answers.types(), Answers.listed(42), Answers.found(loose(42)), Answers.types(), Answers.listed(42), Answers.found(loose(42)));
    const reads = new AzureReads(new AzureApi(azure.fetch), new SeveralAccounts(twoInFabrikam), new FakeModuleLog());

    await reads.readWorkItemsAsync(mine, signal);
    await reads.readWorkItemsAsync(mine, signal);

    assert.deepEqual([typeUrl, iconUrl].map(url => azure.requests.filter(t => t.url === url).map(t => t.header("Authorization"))),
      [[monalisaToken.authorization, octocatToken.authorization], [monalisaToken.authorization, octocatToken.authorization]]);
  });

  it("reads work items by their ids with the organization's account, none signed out, and drops them once its token changed while they were read", async () => {
    const azure = new FakeAzure();
    const ids = new WorkItemsQuery("git-azure-devops", "fabrikam", "Web Site", WorkItemScope.Ids, [42]);
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());
    const release = azure.hold();

    const signedOut = await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readWorkItemsAsync(ids, signal);
    const reading = reads.readWorkItemsAsync(ids, signal);
    await azure.askedAsync(1);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(Answers.found());

    assert.deepEqual([signedOut, await reading, azure.urls()], [new HostWorkItemList([], false), new HostWorkItemList([], false), [batchUrl]]);
  });

  it("reads work items by their ids in batches of 200 without a query, and answers none for ids Azure DevOps doesn't show", async () => {
    const azure = new FakeAzure();
    const ids: readonly number[] = Array.from({ length: 201 }, (_, index) => index + 1);
    azure.answer(Answers.found(), new Response(null, { status: 404 }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read = await reads.readWorkItemsAsync(new WorkItemsQuery("git-azure-devops", "fabrikam", "Web Site", WorkItemScope.Ids, ids), signal);

    assert.deepEqual([read, azure.urls(), azure.requests.map(t => t.body)], [new HostWorkItemList([], false), [batchUrl, batchUrl], [{ ids: ids.slice(0, 200),
      $expand: "Relations", errorPolicy: "Omit" }, { ids: [201], $expand: "Relations", errorPolicy: "Omit" }]]);
  });

  it("says the search stopped at its limit when the query answers its 200 work items, and not when it answers fewer", async () => {
    const azure = new FakeAzure();
    azure.answer(Answers.types(), Answers.listed(...Array.from({ length: 200 }, (_, index) => index + 1)), Answers.found(), Answers.types(), Answers.listed(...Array.from({ length: 199 }, (_, index) => index + 1)),
      Answers.found());
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: readonly HostWorkItemList[] = [await reads.readWorkItemsAsync(mine, signal), await reads.readWorkItemsAsync(mine, signal)];

    assert.deepEqual(read, [new HostWorkItemList([], true), new HostWorkItemList([], false)]);
  });

  it("asks for every state of the person's work items when Azure DevOps doesn't show the project's types", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 404 }), Answers.listed());
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: HostWorkItemList = await reads.readWorkItemsAsync(mine, signal);

    assert.deepEqual([read, azure.urls(), azure.requests[1]?.body], [new HostWorkItemList([], false), [typesUrl, wiqlUrl],
      { query: "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] = @Me ORDER BY [System.ChangedDate] DESC" }]);
  });

  it("answers no work items signed out, for another host's or organization's query, a query Azure DevOps doesn't show, or none found", async () => {
    const azure = new FakeAzure();
    azure.answer(Answers.types(), new Response(null, { status: 404 }), Answers.types(), Answers.listed());
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const read: readonly (readonly HostWorkItemDetail[])[] = [
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).readWorkItemsAsync(mine, signal).then(t => t.items),
      await reads.readWorkItemsAsync(new WorkItemsQuery("git-github", "fabrikam", "Web Site", WorkItemScope.Mine, []), signal).then(t => t.items),
      await reads.readWorkItemsAsync(new WorkItemsQuery("git-azure-devops", "fab_rikam", "Web Site", WorkItemScope.Mine, []), signal).then(t => t.items),
      await reads.readWorkItemsAsync(new WorkItemsQuery("git-azure-devops", "contoso", "Web Site", WorkItemScope.Mine, []), signal).then(t => t.items),
      await reads.readWorkItemsAsync(mine, signal).then(t => t.items), await reads.readWorkItemsAsync(mine, signal).then(t => t.items)
    ];

    assert.deepEqual([read, azure.urls()], [[[], [], [], [], [], []], [typesUrl, wiqlUrl, typesUrl, wiqlUrl]]);
  });

  it("signs out the token refused for work items, and fails as Unavailable on an answer it can't read", async () => {
    const azure = new FakeAzure();
    const lone: Readonly<Record<string, unknown>> = { "System.Parent": undefined };
    azure.answer(new Response(null, { status: 401 }),
      FakeAzure.json({ value: [{ ...Payloads.workItemType(), states: [{ name: "Gone", category: "Gone" }] }] }),
      Answers.types(), FakeAzure.json({ workItems: [{ id: "42" }] }),
      Answers.types(), Answers.listed(42), FakeAzure.json({ value: "42" }),
      Answers.types(), Answers.listed(42), Answers.found({ fields: {} }),
      Answers.types(), Answers.listed(42), Answers.found({ ...Payloads.batched(42), fields: { "System.TeamProject": " " } }),
      Answers.types(), Answers.listed(42), Answers.found({ ...Payloads.batched(42), fields: { "System.TeamProject": "Web Site" } }),
      Answers.types(), Answers.listed(42), Answers.found(Payloads.batched(42, lone, [Payloads.relation("System.LinkTypes.Hierarchy-Forward", Urls.childUrl("4x"))])), FakeAzure.json(Payloads.workItemType()), Answers.icon(),
      Answers.types(), Answers.listed(42), Answers.found(Payloads.batched(42, { ...lone, "Microsoft.VSTS.Scheduling.StoryPoints": -1 })));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const failures: (string | null)[] = [];
    for (let i = 0; i < 9; i++)
      failures.push(Failures.codeOf(await reads.readWorkItemsAsync(mine, signal).then(t => t.items).then(() => null, (t: unknown) => t)));

    assert.deepEqual([failures, token.refused], [[FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable,
      FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable], ["azure-token"]]);
  });

  it("drops work items read for a token that changed while they were read", async () => {
    const azure = new FakeAzure();
    const release = azure.hold();
    azure.answer(Answers.listed(42), Answers.found(Payloads.batched(42, { "System.Parent": undefined }, [])), FakeAzure.json(Payloads.workItemType()), Answers.icon());
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const reading = reads.readWorkItemsAsync(mine, signal).then(t => t.items);
    await azure.askedAsync(1);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(Answers.types());

    assert.deepEqual(await reading, []);
  });

  it("fails a work items query or batch Azure DevOps forbids as a refusal, keeping the sign-in", async () => {
    const forbidden = (): Response => FakeAzure.json({ message: "Access denied." }, 403);
    const queried = new FakeAzure();
    queried.answer(Answers.types(), forbidden());
    const batched = new FakeAzure();
    batched.answer(Answers.types(), Answers.listed(42), forbidden());
    const token = new FakeToken();

    const failures: unknown[] = [];
    for (const azure of [queried, batched])
      failures.push(await new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog()).readWorkItemsAsync(mine, signal).then(t => t.items).then(() => null,
        (t: unknown) => t instanceof MethodFailureException ? [t.failure.code, t.failure.message] : t));

    const refused = [FailureCode.Unavailable, "Azure DevOps refused the request (403)."];
    assert.deepEqual([failures, token.refused, queried.urls(), batched.urls()], [[refused, refused], [], [typesUrl, wiqlUrl], [typesUrl, wiqlUrl, batchUrl]]);
  });
});

const peopleQuery: PeopleQuery = new PeopleQuery(reference, "mona");
const subjectQueryUrl: string = "https://vssps.dev.azure.com/fabrikam/_apis/graph/subjectquery?api-version=7.1-preview.1";

describe("AzureReads, people", () => {
  it("finds up to 10 people and groups of the organization through Graph, each with its descriptor, name, login and whether it's a group", async () => {
    const azure = new FakeAzure();
    azure.answer(FakeAzure.json({ value: [{ subjectKind: "Group", descriptor: "vssgp.R3JvdXA", displayName: "Web Team",
      principalName: "[Web Site]\\Web Team" },
      ...Array.from({ length: 11 }, (_, i) => Payloads.subject(i))] }));
    const reads = new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog());

    const found: readonly FoundPerson[] = await reads.searchPeopleAsync(peopleQuery, signal);

    assert.deepEqual(found, [new FoundPerson("vssgp.R3JvdXA", "Web Team", "[Web Site]\\Web Team", true),
      ...Array.from({ length: 9 }, (_, i) => new FoundPerson(`aad.${i}`, `Mona ${i}`, `mona${i}@fabrikam.test`, false))]);
    assert.deepEqual([azure.urls(), azure.requests[0]?.init.method, azure.requests[0]?.body], [[subjectQueryUrl], "POST",
      { query: "mona", subjectKind: ["User", "Group"] }]);
  });

  it("finds no one, asking nothing, signed out or for another organization than the token's, and no one where Graph shows none", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 404 }));

    const found = [await new AzureReads(new AzureApi(azure.fetch), new FakeToken(null), new FakeModuleLog()).searchPeopleAsync(peopleQuery, signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken("azure-token", "contoso"), new FakeModuleLog()).searchPeopleAsync(peopleQuery, signal),
      await new AzureReads(new AzureApi(azure.fetch), new FakeToken(), new FakeModuleLog()).searchPeopleAsync(peopleQuery, signal)];

    assert.deepEqual([found, azure.urls()], [[[], [], []], [subjectQueryUrl]]);
  });

  it("signs out the token refused for the search, fails a person with a blank name or kind as Unavailable, and drops the people found for a token that changed", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 401 }), FakeAzure.json({ value: [Payloads.subject(1, " ")] }), FakeAzure.json({ value: [{ ...Payloads.subject(1), subjectKind: " " }] }));
    const token = new FakeToken();
    const reads = new AzureReads(new AzureApi(azure.fetch), token, new FakeModuleLog());

    const failures: (string | null)[] = [];
    for (let i = 0; i < 3; i++)
      failures.push(Failures.codeOf(await reads.searchPeopleAsync(peopleQuery, signal).then(() => null, (t: unknown) => t)));
    const release = azure.hold();
    const searching = reads.searchPeopleAsync(peopleQuery, signal);
    await azure.askedAsync(4);
    token.answer("token", AzureCredential.ofToken("other-token"));
    release(FakeAzure.json({ value: [Payloads.subject(1)] }));

    assert.deepEqual([failures, token.refused, await searching], [[FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable], ["azure-token"], []]);
  });

  it("says the token can't read people when Graph refuses the search but the sign-in keeps it, and passes on the sign-out when it doesn't", async () => {
    const azure = new FakeAzure();
    azure.answer(new Response(null, { status: 401 }), new Response(null, { status: 401 }));
    const scoped = new FakeToken();
    const revoked = new FakeToken();
    revoked.answer("refusedAsync", async () => {
      revoked.answer("token", null);
    });

    const messageOf = (error: unknown): readonly string[] | null => error instanceof MethodFailureException ? [error.failure.code, error.failure.message] : null;
    const cannotRead = messageOf(await new AzureReads(new AzureApi(azure.fetch), scoped, new FakeModuleLog()).searchPeopleAsync(peopleQuery, signal).then(() => null, (t: unknown) => t));
    const signedOut = messageOf(await new AzureReads(new AzureApi(azure.fetch), revoked, new FakeModuleLog()).searchPeopleAsync(peopleQuery, signal).then(() => null, (t: unknown) => t));

    assert.deepEqual([cannotRead, signedOut, scoped.refused, revoked.refused], [[FailureCode.Unauthorized, "The Azure DevOps token can't read the organization's people; it needs the Graph (Read) scope."],
      [FailureCode.Unauthorized, "Sign in to Azure DevOps first."], ["azure-token"], ["azure-token"]]);
  });
});
