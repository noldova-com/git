/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import * as api from "../../src/api/index.ts";

describe("The hosting protocol package's API", () => {
  it("exports its values, and each enum valued by its names", () => {
    assert.deepEqual(Object.keys(api).toSorted(), [
      "AccountPick",
      "AccountQuery",
      "ActorsCheckState",
      "AuthorQuery",
      "BranchPullRequest",
      "BranchQuery",
      "CheckState",
      "CommitQuery",
      "DeviceCode",
      "FileChangeKind",
      "FolderQuery",
      "HostAccount",
      "HostAccountEntry",
      "HostAccountList",
      "HostActivityReference",
      "HostActorsCheck",
      "HostAvatar",
      "HostBranch",
      "HostBuild",
      "HostCapabilities",
      "HostCapability",
      "HostChanges",
      "HostCheck",
      "HostComment",
      "HostCommit",
      "HostCommitComments",
      "HostItem",
      "HostItemList",
      "HostPerson",
      "HostPolicy",
      "HostPullRequest",
      "HostPullRequestBatch",
      "HostPullRequestBatchEntry",
      "HostPullRequestCommit",
      "HostPullRequestCommitIds",
      "HostPullRequestCommits",
      "HostPullRequestConflicts",
      "HostPullRequestFile",
      "HostPullRequestFiles",
      "HostPullRequestHead",
      "HostPullRequestHeads",
      "HostPullRequestList",
      "HostPullRequestRow",
      "HostPullRequestThreads",
      "HostPullRequestUpdate",
      "HostPullRequestUpdates",
      "HostReference",
      "HostReferenceList",
      "HostRepository",
      "HostRepositoryEvent",
      "HostRepositoryEvents",
      "HostRepositoryList",
      "HostRepositoryOrigin",
      "HostReviewRequest",
      "HostReviewRequestList",
      "HostReviewer",
      "HostRun",
      "HostRunDetail",
      "HostRunJob",
      "HostRunStep",
      "HostSignIn",
      "HostStepLog",
      "HostThread",
      "HostWorkItem",
      "HostWorkItemDetail",
      "HostWorkItemLink",
      "HostWorkItemList",
      "HostWorkItemType",
      "HostingArgumentException",
      "HostingFieldException",
      "HostingNames",
      "HostingProtocolException",
      "MergeMethod",
      "MergeRule",
      "MergeRuleKind",
      "PersonQuery",
      "PolicyState",
      "PullRequestAction",
      "PullRequestActionAnswer",
      "PullRequestActionOutcome",
      "PullRequestActionRequest",
      "PullRequestActions",
      "PullRequestBatchQuery",
      "PullRequestBlock",
      "PullRequestDraft",
      "PullRequestFollow",
      "PullRequestHeadsQuery",
      "PullRequestMergeState",
      "PullRequestReadFailure",
      "PullRequestStatus",
      "ReferenceKind",
      "ReferenceState",
      "RepositoryAccount",
      "RepositoryBranch",
      "RepositoryEventKind",
      "RepositoryEventsRestart",
      "RepositoryListQuery",
      "RepositoryQuery",
      "RepositorySearch",
      "ReviewDecision",
      "RunAction",
      "RunActionAnswer",
      "RunActionOutcome",
      "RunActionRequest",
      "SignInFailure",
      "SignInState",
      "StepLogOutcome",
      "StepLogQuery",
      "ThreadStatus",
      "WorkItemCategory",
      "WorkItemQuery",
      "WorkItemScope",
      "WorkItemUpdate",
      "WorkItemsQuery"
    ]);
    assert.equal("ArgumentException" in api, false);
    assert.deepEqual(api.SignInState, { SignedOut: "SignedOut", Restoring: "Restoring", Waiting: "Waiting", SignedIn: "SignedIn" });
    assert.deepEqual(api.SignInFailure, { Expired: "Expired", Denied: "Denied", Revoked: "Revoked", Unreachable: "Unreachable", Refused: "Refused", Unkept: "Unkept",
      Unforgotten: "Unforgotten", AlreadyKept: "AlreadyKept" });
    assert.deepEqual(api.ReferenceKind, { PullRequest: "PullRequest", Issue: "Issue", Run: "Run", Commit: "Commit", Branch: "Branch" });
    assert.deepEqual(api.ReferenceState, { Open: "Open", Draft: "Draft", Merged: "Merged", Closed: "Closed", ClosedDone: "ClosedDone", ClosedNotPlanned: "ClosedNotPlanned" });
    assert.deepEqual(api.CheckState, { Queued: "Queued", Running: "Running", Succeeded: "Succeeded", Failed: "Failed", Neutral: "Neutral" });
    assert.deepEqual(api.FileChangeKind, { Added: "Added", Modified: "Modified", Deleted: "Deleted", Renamed: "Renamed" });
    assert.deepEqual(api.ReviewDecision, { Waiting: "Waiting", ChangesRequested: "ChangesRequested", Approved: "Approved" });
    assert.deepEqual(api.PullRequestMergeState, { Ready: "Ready", Blocked: "Blocked", NotKnown: "NotKnown" });
    assert.deepEqual(api.PullRequestReadFailure, { SignedOut: "SignedOut", OtherHost: "OtherHost", NotFound: "NotFound", RateLimited: "RateLimited",
      Unavailable: "Unavailable" });
    assert.deepEqual(api.HostCapability, { SignIn: "SignIn", ReadItem: "ReadItem", BranchPullRequest: "BranchPullRequest", CreatePullRequest: "CreatePullRequest",
      Checks: "Checks", Votes: "Votes", Policies: "Policies", Builds: "Builds", AutoComplete: "AutoComplete", WorkItems: "WorkItems",
      BranchFromItem: "BranchFromItem", Pipelines: "Pipelines", AuthorAvatars: "AuthorAvatars",
      PullRequests: "PullRequests" });
    assert.deepEqual(api.PullRequestStatus, { Failed: "Failed", Pending: "Pending", Succeeded: "Succeeded", None: "None" });
    assert.deepEqual(api.PolicyState, { Queued: "Queued", Running: "Running", Approved: "Approved", Rejected: "Rejected", NotApplicable: "NotApplicable" });
    assert.deepEqual(api.WorkItemCategory, { Proposed: "Proposed", InProgress: "InProgress", Resolved: "Resolved", Completed: "Completed", Removed: "Removed" });
    assert.deepEqual(api.ThreadStatus, { Active: "Active", Pending: "Pending", Resolved: "Resolved", WontFix: "WontFix", ByDesign: "ByDesign", Closed: "Closed",
      None: "None" });
    assert.deepEqual(api.StepLogOutcome, { Read: "Read", End: "End", Missing: "Missing", TooLarge: "TooLarge", Elsewhere: "Elsewhere" });
    assert.deepEqual(api.RunAction, { RerunFailedJobs: "RerunFailedJobs", RerunAllJobs: "RerunAllJobs", RerunJob: "RerunJob", Cancel: "Cancel" });
    assert.deepEqual(api.RunActionOutcome, { Accepted: "Accepted", Changed: "Changed", Refused: "Refused", Unanswered: "Unanswered" });
    assert.deepEqual(Object.entries(api.PullRequestAction), ["Approve", "RequestChanges", "Merge", "Close"].map(t => [t, t]));
    assert.deepEqual(Object.entries(api.PullRequestActionOutcome), ["Accepted", "Changed", "RulesChanged", "Refused", "Unanswered"].map(t => [t, t]));
    assert.deepEqual(Object.entries(api.PullRequestBlock), ["NotOpen", "NoRight", "Own", "Draft", "Conflict", "Queue", "NotKnown"].map(t => [t, t]));
    assert.deepEqual(Object.entries(api.MergeMethod), ["Merge", "Squash", "Rebase"].map(t => [t, t]));
    assert.deepEqual(Object.entries(api.MergeRuleKind), ["FailedCheck", "RunningCheck", "MissingCheck", "MissingReview", "ChangesRequested", "OpenThreads", "Behind", "Other"].map(t => [t, t]));
    assert.deepEqual(api.WorkItemScope, { Mine: "Mine", Ids: "Ids" });
  });
});
