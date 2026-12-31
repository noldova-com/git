/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { FailureCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { HostReference, MergeMethod, MergeRule, MergeRuleKind, PullRequestAction, PullRequestActionAnswer, PullRequestActionOutcome, PullRequestActionRequest,
  type PullRequestActions } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubPullRequestActions } from "../../src/services/github-pull-request-actions.ts";
import { FakeGitHub, FakeToken } from "../fixtures/fake-github.fixture.ts";
import type { Fields } from "../fixtures/graph.fixture.ts";

const head: string = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
const other: string = "7dcb09b5b57875f334f61aebed695e2e4193db5e";
const reference: HostReference = new HostReference("git-github", "octocat", "hello-world", 7);
const approve: PullRequestActionRequest = new PullRequestActionRequest(reference, head, "main", PullRequestAction.Approve);
const requestChanges: PullRequestActionRequest = new PullRequestActionRequest(reference, head, "main", PullRequestAction.RequestChanges, "Please add a test.");
const close: PullRequestActionRequest = new PullRequestActionRequest(reference, head, "main", PullRequestAction.Close);

const mergeWith = (skipped: readonly MergeRule[] = [], method: MergeMethod = MergeMethod.Merge): PullRequestActionRequest =>
  new PullRequestActionRequest(reference, head, "main", PullRequestAction.Merge, null, method, skipped);
const connection = (nodes: readonly Fields[], cursor: string | null = null): Fields => ({ pageInfo: { hasNextPage: cursor !== null, endCursor: cursor }, nodes });
const checks = (...nodes: readonly Fields[]): Fields => ({ statusCheckRollup: { contexts: connection(nodes) } });
const check = (name: string, conclusion: string | null, startedAt: string | null = "2026-12-01T10:00:00Z", isRequired: boolean = true): Fields =>
  ({ __typename: "CheckRun", name, conclusion, startedAt, isRequired });
const status = (context: string, state: string, isRequired: boolean = true): Fields =>
  ({ __typename: "StatusContext", context, state, createdAt: "2026-12-01T10:00:00Z", isRequired });
const checksRule = (isStrict: boolean, ...names: readonly string[]): Fields => ({ type: "REQUIRED_STATUS_CHECKS",
  parameters: { strictRequiredStatusChecksPolicy: isStrict, requiredStatusChecks: names.map(context => ({ context })) } });
const pullRule = (requiredReviewThreadResolution: boolean, allowedMergeMethods: readonly string[] | null = null, more: Fields = {}): Fields =>
  ({ type: "PULL_REQUEST", parameters: { requiredReviewThreadResolution, allowedMergeMethods, requireLastPushApproval: false,
    requireExtraApprovalForUnattributedChanges: false, requiredReviewers: [], ...more } });
const base = (rules: readonly Fields[], refUpdateRule: Fields | null = null, branchProtectionRule: Fields | null = null): Fields =>
  ({ baseRef: { branchProtectionRule: branchProtectionRule && { isAdminEnforced: true, ...branchProtectionRule }, refUpdateRule, rules: { pageInfo: { hasNextPage: false }, nodes: rules.map(t => ({ repositoryRuleset: null, ...t })) } } });
const rulesetRule = (databaseId: number | null, type: string = "DELETION"): Fields => ({ type, parameters: null, repositoryRuleset: { databaseId } });
const bypass = (value: string | null): Response => FakeGitHub.json({ id: 41, current_user_can_bypass: value });
const classic = (fields: Fields): Fields => ({ requiredStatusCheckContexts: null, requiresConversationResolution: false, requiresLinearHistory: false,
  requiresSignatures: false, viewerCanPush: true, ...fields });
const blocked = (...parts: readonly Fields[]): Fields => Object.assign({ mergeStateStatus: "BLOCKED" }, ...parts);
const octocat: Fields = { databaseId: 583_231, login: "octocat" };
const answerOf = (pull: Fields = {}, repository: Fields = {}, viewer: Fields = octocat): Response => FakeGitHub.json({ data: { viewer, repository: {
  isArchived: false, viewerPermission: "WRITE", viewerDefaultMergeMethod: "SQUASH", mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: true,
  pullRequest: { state: "OPEN", isDraft: false, headRefOid: head, baseRefName: "main", viewerDidAuthor: false, viewerCanClose: true, viewerCanMergeAsAdmin: false, latestOpinionatedReviews: { nodes: [] }, mergeable: "MERGEABLE",
    mergeStateStatus: "CLEAN", reviewDecision: null, isMergeQueueEnabled: false, reviewThreads: connection([]), statusCheckRollup: null, ...base([]), ...pull },
  ...repository } } });
const behindBy = (count: number | null): Response => FakeGitHub.json({ data: { repository: { pullRequest: {
  baseRef: count === null ? null : { compare: { behindBy: count } } } } } });

class Rig {
  private readonly aborter: AbortController = new AbortController();

  public readonly github: FakeGitHub = new FakeGitHub();
  public readonly signIn: FakeToken;
  public readonly actions: GitHubPullRequestActions;

  public constructor(token: string | null = "gho_token") {
    this.signIn = new FakeToken(token);
    this.actions = new GitHubPullRequestActions(new GitHubApi(this.github.fetch), this.signIn);
  }

  public static of(...answers: Response[]): Rig {
    const rig = new Rig();
    rig.github.answer(...answers);
    return rig;
  }

  public get sent(): readonly unknown[] {
    return this.github.requests.filter(t => !t.url.endsWith("/graphql") && !t.url.includes("/rulesets/")).map(t => [t.init.method, t.url, t.body]);
  }

  public readAsync(from: HostReference = reference): Promise<PullRequestActions | null> {
    return this.actions.readAsync(from, this.aborter.signal);
  }

  public sendAsync(request: PullRequestActionRequest): Promise<PullRequestActionAnswer | null> {
    return this.actions.sendAsync(request, this.aborter.signal);
  }

  public failAsync(request: PullRequestActionRequest): Promise<unknown> {
    return this.sendAsync(request).then(() => null, (error: unknown) => error instanceof MethodFailureException ? error.failure.code : error);
  }
}

const readAsync = async (pull: Fields = {}, repository: Fields = {}): Promise<PullRequestActions | null> => await Rig.of(answerOf(pull, repository)).readAsync();
const rulesAsync = async (pull: Fields, ...more: Response[]): Promise<readonly string[]> =>
  (await Rig.of(answerOf(pull), ...more).readAsync())?.unmetRules.map(t => Object.isNull(t.name) ? t.kind : `${t.kind}: ${t.name}`) ?? [];

describe("GitHubPullRequestActions", () => {
  it("lets a reviewer with the right to write review, merge and close, with the repository's usual way to merge first", async () => {
    const rig = Rig.of(answerOf());

    assert.deepEqual((await rig.readAsync())?.toJson(), { commitId: head, baseBranch: "main", reviewBlock: null, mergeBlock: null, mergeMethods: ["Squash", "Merge", "Rebase"], unmetRules: [],
      canSkipRules: false, canClose: true, ownReviewId: null, accountId: "583231", accountLogin: "octocat" });
    const [asked] = rig.github.requests;
    const { variables } = JSON.parse(String(asked?.init.body));
    assert.deepEqual([asked?.url, variables], ["https://api.github.com/graphql", { owner: "octocat", name: "hello-world", number: 7, checks: null, threads: null }]);
  });

  it("tells an author, a reader, an archived repository and an ended pull request apart", async () => {
    const author = await readAsync({ viewerDidAuthor: true });
    const reader = await readAsync({ viewerCanClose: false }, { viewerPermission: "READ" });
    const stranger = await readAsync({ viewerCanClose: false }, { viewerPermission: null });
    const archived = await readAsync({ viewerCanClose: false }, { isArchived: true, viewerPermission: "ADMIN" });
    const merged = await readAsync({ state: "MERGED" });

    assert.deepEqual([author, reader, stranger, archived, merged].map(t => [t?.reviewBlock, t?.mergeBlock, t?.canClose]), [["Own", null, true],
      ["NoRight", "NoRight", false], ["NoRight", "NoRight", false], ["NoRight", "NoRight", false], ["NotOpen", "NotOpen", false]]);
  });

  it("names the account's own newest approval or request for changes, not another one's and not a comment", async () => {
    const rig = Rig.of(answerOf({ latestOpinionatedReviews: { nodes: [{ id: "PRR_6", viewerDidAuthor: false }, { id: "PRR_7", viewerDidAuthor: true }] } }));

    assert.equal((await rig.readAsync())?.ownReviewId, "PRR_7");
    assert.equal((await readAsync({ latestOpinionatedReviews: null }))?.ownReviewId, null);
    assert.ok(!String(rig.github.requests[0]?.init.body).includes("viewerLatestReview"));
  });

  it("asks an Enterprise server without the fields it may not know, and says that a rule may be in the way there", async () => {
    const server: HostReference = new HostReference("git-github", "octocat", "hello-world", 7, undefined, "github.example.com");
    const older: Fields = { type: "PULL_REQUEST", parameters: { requiredReviewThreadResolution: false, allowedMergeMethods: null, requireLastPushApproval: true } };
    const rig = Rig.of(answerOf(blocked({ reviewDecision: "REVIEW_REQUIRED" }, base([older]))), answerOf());
    rig.signIn.servers.set("github.example.com", [new SignedInAccount(3, "hubot", "gho_server")]);
    const rules = (await rig.readAsync(server))?.unmetRules.map(t => [t.kind, t.name]);
    await rig.readAsync();
    const asked = rig.github.requests.map(t => ["requireExtraApprovalForUnattributedChanges", "requiredReviewers", "requireLastPushApproval"]
      .map(field => String(t.init.body).includes(field)));

    assert.deepEqual(rules, [["MissingReview", null], ["Other", "approval of the last push"], ["Other", null]]);
    assert.deepEqual(asked, [[false, false, true], [true, true, true]]);
  });

  it("asks github.com and an Enterprise server for the account in each page's question, and names that server's account", async () => {
    const server: HostReference = new HostReference("git-github", "octocat", "hello-world", 7, undefined, "github.example.com");
    const rig = Rig.of(...[octocat, { databaseId: 3, login: "hubot" }].flatMap(t => [answerOf({ reviewThreads: connection([], "t1") }, {}, t), answerOf({}, {}, t)]));
    rig.signIn.servers.set("github.example.com", [new SignedInAccount(3, "hubot", "gho_server")]);

    const named = [await rig.readAsync(), await rig.readAsync(server)].map(t => [t?.accountId, t?.accountLogin]);

    assert.deepEqual(named, [["583231", "octocat"], ["3", "hubot"]]);
    assert.deepEqual(rig.github.requests.map(t => [new URL(t.url).host, /\{ viewer \{ databaseId login \} repository\(/.test(JSON.parse(String(t.init.body)).query)]),
      [["api.github.com", true], ["api.github.com", true], ["github.example.com", true], ["github.example.com", true]]);
  });

  it("reads no required reviewers as none", async () => {
    assert.deepEqual(await rulesAsync(blocked({ reviewDecision: "REVIEW_REQUIRED" }, base([pullRule(false, null, { requiredReviewers: null })]))), ["MissingReview"]);
  });

  it("says why a pull request can't merge, whatever its rules say", async () => {
    const blocks: (string | null | undefined)[] = [];
    for (const pull of [{ isDraft: true }, { isMergeQueueEnabled: true }, { mergeable: "CONFLICTING" }, { mergeStateStatus: "DIRTY" }, { mergeable: "UNKNOWN" },
      { mergeStateStatus: "UNKNOWN" }])
      blocks.push((await readAsync(pull))?.mergeBlock);

    assert.deepEqual(blocks, ["Draft", "Queue", "Conflict", "Conflict", "NotKnown", "NotKnown"]);
  });

  it("offers only the ways to merge that the repository and the base branch's rules allow", async () => {
    const methods: (readonly string[] | undefined)[] = [];
    for (const answer of [answerOf({}, { rebaseMergeAllowed: false }), answerOf(base([pullRule(false, ["MERGE", "REBASE"])])), answerOf(base([{ type: "REQUIRED_LINEAR_HISTORY", parameters: null }])),
      answerOf(base([], classic({ requiresLinearHistory: true }))), answerOf({ baseRef: null })])
      methods.push((await Rig.of(answer).readAsync())?.mergeMethods);
    const none = await readAsync(base([pullRule(false, [])]));

    assert.deepEqual(methods, [["Squash", "Merge"], ["Merge", "Rebase"], ["Squash", "Rebase"], ["Squash", "Rebase"], ["Squash", "Merge", "Rebase"]]);
    assert.deepEqual([none?.mergeBlock, none?.mergeMethods], ["NoRight", []]);
  });

  it("names each required check that failed, runs or hasn't reported, by the newest of its name", async () => {
    const rules = base([checksRule(false, "Build", "Lint", "Docs", "Types")]);
    const found = await rulesAsync(blocked(rules, checks(check("Build", "FAILURE"), check("Lint", null, null), check("Lint", "SUCCESS"), check("Types", "CANCELLED"),
      check("Types", "SUCCESS", "2026-12-01T11:00:00Z"), check("Extra", "FAILURE", null, false), check("Skipped", "SKIPPED"), status("ci/deploy", "PENDING"),
      status("ci/sign", "ERROR"), status("ci/ok", "SUCCESS"))));

    assert.deepEqual(found, ["FailedCheck: Build", "RunningCheck: Lint", "RunningCheck: ci/deploy", "FailedCheck: ci/sign", "MissingCheck: Docs"]);
  });

  it("names a missing review, requested changes, an open thread and the checks of a branch protection rule", async () => {
    const threads = { reviewThreads: connection([{ isResolved: true }, { isResolved: false }]) };

    assert.deepEqual([await rulesAsync(blocked({ reviewDecision: "REVIEW_REQUIRED" })), await rulesAsync(blocked({ reviewDecision: "CHANGES_REQUESTED" })),
      await rulesAsync(blocked(threads, base([pullRule(true)]))), await rulesAsync(blocked(threads, base([], classic({ requiresConversationResolution: true })))),
      await rulesAsync(blocked(threads, base([pullRule(false)]))), await rulesAsync(blocked(base([], classic({ requiredStatusCheckContexts: ["Build"] }))))],
    [["MissingReview"], ["ChangesRequested"], ["OpenThreads"], ["OpenThreads"], ["Other"], ["MissingCheck: Build"]]);
  });

  it("says that a rule it can't name or check is in the way, and names no rule when GitHub sees none", async () => {
    assert.deepEqual([await rulesAsync(blocked()), await rulesAsync(blocked({ reviewDecision: "REVIEW_REQUIRED" }, base([{ type: "REQUIRED_SIGNATURES", parameters: null }]))),
      await rulesAsync(blocked({ reviewDecision: "REVIEW_REQUIRED" }, base([], classic({ requiresSignatures: true })))),
      await rulesAsync({ mergeStateStatus: "UNSTABLE", ...checks(check("Extra", "FAILURE", null, false)) })],
    [["Other"], ["MissingReview", "Other: required signatures"], ["MissingReview", "Other: required signatures"], []]);
  });

  it("names each rule of the branch that it can't check, once, also one that GitHub adds later, and leaves out the ones that can't block a merge", async () => {
    const review = { reviewDecision: "REVIEW_REQUIRED" };
    const typed = (...types: readonly string[]): Fields => base(types.map(type => ({ type, parameters: null })));

    assert.deepEqual([await rulesAsync(blocked(review, typed("COMMIT_AUTHOR_EMAIL_PATTERN", "UPDATE", "UPDATE", "SOMETHING_NEW"))),
      await rulesAsync(blocked(review, typed("CREATION", "DELETION", "NON_FAST_FORWARD", "BRANCH_NAME_PATTERN", "TAG_NAME_PATTERN", "COPILOT_CODE_REVIEW"))),
      await rulesAsync(blocked({ reviewThreads: connection([{ isResolved: false }]) }, typed("REQUIRED_REVIEW_THREAD_RESOLUTION"))),
      await rulesAsync(blocked(review, base([pullRule(false, null, { requireLastPushApproval: true })]))),
      await rulesAsync(blocked(review, base([pullRule(false, null, { requireExtraApprovalForUnattributedChanges: true })]))),
      await rulesAsync(blocked(review, base([pullRule(false, null, { requiredReviewers: [{ __typename: "RequiredReviewerConfiguration" }] })]))),
      await rulesAsync(blocked(review, base([], classic({ viewerCanPush: false }))))],
    [["MissingReview", "Other: commit author email pattern", "Other: update", "Other: something new"], ["MissingReview"], ["OpenThreads"],
      ["MissingReview", "Other: approval of the last push"], ["MissingReview", "Other: extra approval for unattributed changes"],
      ["MissingReview", "Other: required reviewers"], ["MissingReview", "Other: restricted pushes"]]);
  });

  it("says that a rule may be in the way that it couldn't read, when GitHub answers only a part", async () => {
    const review = { reviewDecision: "REVIEW_REQUIRED" };
    const partOf = async (pull: Fields, more: Fields = {}): Promise<readonly (string | null)[]> => {
      const whole = JSON.parse(await answerOf(blocked(review, pull)).text());
      return (await Rig.of(FakeGitHub.json({ ...whole, ...more })).readAsync())?.unmetRules.map(t => t.kind) ?? [];
    };
    const paged = Rig.of(answerOf(blocked(review, { reviewThreads: connection([], "t1") }, { baseRef: null })), answerOf(blocked(review)));

    assert.deepEqual([await partOf({}), await partOf({}, { errors: [{ type: "SERVICE_UNAVAILABLE" }] }), await partOf({ baseRef: null }),
      await partOf({ baseRef: { branchProtectionRule: null, refUpdateRule: null, rules: null } }),
      await partOf({ baseRef: { branchProtectionRule: null, refUpdateRule: null, rules: { pageInfo: { hasNextPage: true }, nodes: [] } } }),
      (await paged.readAsync())?.unmetRules.map(t => t.kind)],
    [["MissingReview"], ["MissingReview", "Other"], ["MissingReview", "Other"], ["MissingReview", "Other"], ["MissingReview", "Other"], ["MissingReview", "Other"]]);
  });

  it("names a branch behind its base, also when a rule wants it up to date and GitHub only says that the merge is blocked", async () => {
    const review = { reviewDecision: "REVIEW_REQUIRED" };
    const strict = blocked(review, base([checksRule(true)]));
    const strictClassic = blocked(review, base([], null, { requiresStrictStatusChecks: true }));

    assert.deepEqual([await rulesAsync({ mergeStateStatus: "BEHIND" }), await rulesAsync(strict, behindBy(2)), await rulesAsync(strictClassic, behindBy(2)),
      await rulesAsync(strict, behindBy(0)), await rulesAsync(strict, behindBy(null)), await rulesAsync(blocked(review, base([], null, { requiresStrictStatusChecks: false })))],
    [["Behind"], ["MissingReview", "Behind"], ["MissingReview", "Behind"], ["MissingReview"], ["MissingReview", "Other"], ["MissingReview"]]);
  });

  it("reads every page of checks and threads, and calls the merge not known when the commit or the base branch changes between two pages", async () => {
    const first = blocked(base([pullRule(true)]), { statusCheckRollup: { contexts: connection([check("Build", "FAILURE")], "c1") }, reviewThreads: connection([{ isResolved: true }], "t1") });
    const second = blocked(base([pullRule(true)]), { ...checks(check("Lint", "FAILURE")), reviewThreads: connection([{ isResolved: false }]) });
    const rig = Rig.of(answerOf(first), answerOf(second));
    const read = await rig.readAsync();
    const moved = await Rig.of(answerOf(first), answerOf({ ...second, headRefOid: other })).readAsync();
    const rebased = await Rig.of(answerOf(first), answerOf({ ...second, baseRefName: "next" })).readAsync();
    const threadsOnly = Rig.of(answerOf(blocked(checks(), { reviewThreads: connection([], "t1") })), answerOf(blocked(checks())));
    await threadsOnly.readAsync();
    const checksOnly = Rig.of(answerOf(first), answerOf({ ...first, reviewThreads: connection([]) }), answerOf(second));
    await checksOnly.readAsync();

    const variablesOf = (from: Rig): readonly unknown[] => from.github.requests.map(t => JSON.parse(String(t.init.body)).variables).map(t => [t.checks, t.threads]);
    assert.deepEqual(read?.unmetRules.map(t => t.name ?? t.kind), ["Build", "Lint", "OpenThreads"]);
    assert.deepEqual([moved?.commitId, moved?.mergeBlock, rebased?.baseBranch, rebased?.mergeBlock], [other, "NotKnown", "next", "NotKnown"]);
    assert.deepEqual([variablesOf(rig), variablesOf(threadsOnly), variablesOf(checksOnly)],
      [[[null, null], ["c1", "t1"]], [[null, null], [null, "t1"]], [[null, null], ["c1", "t1"], ["c1", "t1"]]]);
  });

  it("gives up on a pull request whose pages don't end", async () => {
    const rig = Rig.of(...Array.from({ length: 21 }, () => answerOf({ reviewThreads: connection([], "again") })));

    assert.deepEqual([await rig.failAsync(approve), rig.github.requests.length], [FailureCode.Unavailable, 20]);
  });

  it("sends each action once to its own address, naming the commit wherever GitHub takes one", async () => {
    const pulls = "https://api.github.com/repos/octocat/hello-world/pulls/7";
    const sent: unknown[] = [];
    for (const request of [approve, requestChanges, mergeWith([], MergeMethod.Rebase), close]) {
      const rig = Rig.of(answerOf(), FakeGitHub.json({}));
      assert.deepEqual(await rig.sendAsync(request), new PullRequestActionAnswer(PullRequestActionOutcome.Accepted));
      sent.push(...rig.sent);
    }

    assert.deepEqual(sent, [["POST", `${pulls}/reviews`, { commit_id: head, event: "APPROVE" }],
      ["POST", `${pulls}/reviews`, { commit_id: head, event: "REQUEST_CHANGES", body: "Please add a test." }],
      ["PUT", `${pulls}/merge`, { sha: head, merge_method: "rebase" }], ["PATCH", pulls, { state: "closed" }]]);
  });

  it("sends nothing for a pull request that isn't as the person saw it", async () => {
    const rigs = [approve, requestChanges, mergeWith(), close].map(() => Rig.of(answerOf({ headRefOid: other })));
    const rebased = [approve, mergeWith(), close].map(() => Rig.of(answerOf({ baseRefName: "next" })));
    const later = [Rig.of(answerOf({ viewerDidAuthor: true })), Rig.of(answerOf({ isDraft: true })), Rig.of(answerOf({}, { mergeCommitAllowed: false })), Rig.of(answerOf({ state: "CLOSED" }))];
    const requests = [approve, requestChanges, mergeWith(), close, approve, mergeWith(), mergeWith(), close, approve, mergeWith(), close];

    const answers: (PullRequestActionAnswer | null)[] = [];
    for (const [index, rig] of [...rigs, ...later, ...rebased].entries())
      answers.push(await rig.sendAsync(requests[index] ?? approve));

    assert.deepEqual(answers, requests.map(() => new PullRequestActionAnswer(PullRequestActionOutcome.Changed)));
    assert.deepEqual([...rigs, ...later, ...rebased].flatMap(t => t.sent), []);
  });

  it("sends nothing, whatever the action, once the repository uses another account than the request names, also under the same login", async () => {
    const own = (action: PullRequestAction, comment: string | null = null, method: MergeMethod | null = null, accountId: string | null = "583231"): PullRequestActionRequest =>
      new PullRequestActionRequest(reference, head, "main", action, comment, method, [], undefined, accountId);
    const requests = [own(PullRequestAction.Approve), own(PullRequestAction.RequestChanges, "Please add a test."), own(PullRequestAction.Merge, null, MergeMethod.Merge), own(PullRequestAction.Close)];
    const outcomes: (string | undefined)[][] = [];
    const sent: number[][] = [];
    for (const viewer of [octocat, { databaseId: 583_231, login: "renamed" }, { databaseId: 2, login: "octocat" }]) {
      const rigs = requests.map(() => Rig.of(answerOf({}, {}, viewer), FakeGitHub.json({})));
      const answers: (PullRequestActionAnswer | null)[] = [];
      for (const [index, rig] of rigs.entries())
        answers.push(await rig.sendAsync(requests[index] ?? approve));
      outcomes.push(answers.map(t => t?.outcome));
      sent.push(rigs.map(t => t.sent.length));
    }
    const unnamed = Rig.of(answerOf({}, {}, { databaseId: 2, login: "hubot" }), FakeGitHub.json({}));

    assert.deepEqual(outcomes, [["Accepted", "Accepted", "Accepted", "Accepted"], ["Accepted", "Accepted", "Accepted", "Accepted"], ["Changed", "Changed", "Changed", "Changed"]]);
    assert.deepEqual(sent, [[1, 1, 1, 1], [1, 1, 1, 1], [0, 0, 0, 0]]);
    assert.deepEqual([(await unnamed.sendAsync(own(PullRequestAction.Close, null, null, null)))?.outcome, unnamed.sent.length], ["Accepted", 1]);
  });

  it("sends nothing with the account the person chose for the repository between the read and the action", async () => {
    const rig = Rig.of(answerOf(), answerOf({}, {}, { databaseId: 2, login: "hubot" }));
    const seen = await rig.readAsync();
    rig.signIn.choose("github.com", "octocat/hello-world", new SignedInAccount(2, "hubot", "gho_other"));

    const answer = await rig.sendAsync(new PullRequestActionRequest(reference, head, "main", PullRequestAction.Approve, null, null, [], undefined, seen?.accountId));

    assert.deepEqual([seen?.accountLogin, answer?.outcome, rig.sent], ["octocat", "Changed", []]);
    assert.deepEqual(rig.github.requests.map(t => new Headers(t.init.headers).get("Authorization")?.split(" ")[1]), ["gho_token", "gho_other"]);
  });

  it("sends nothing, whatever the action, when the repository's account changes during the last read before it, and never uses the other one's token", async () => {
    const unmet = blocked({ reviewDecision: "REVIEW_REQUIRED" }, base([rulesetRule(41)]));
    const reads: Readonly<Record<string, readonly [readonly (() => Response)[], () => Response]>> = {
      "the pull request": [[], () => answerOf()],
      "another page": [[() => answerOf({ reviewThreads: connection([], "t1") })], () => answerOf()],
      "a ruleset": [[() => answerOf(unmet)], () => bypass("always")]
    };
    const requests = ([[PullRequestAction.Approve, null, null], [PullRequestAction.RequestChanges, "Please add a test.", null], [PullRequestAction.Merge, null, MergeMethod.Merge], [PullRequestAction.Close, null, null]] as const)
      .map(([action, comment, method]) => (accountId: string | null): PullRequestActionRequest => new PullRequestActionRequest(reference, head, "main", action, comment, method,
        action === PullRequestAction.Merge ? [new MergeRule(MergeRuleKind.MissingReview)] : [], undefined, accountId));
    for (const [read, [before, last]] of Object.entries(reads))
      for (const requestOf of requests)
        for (const [accountId, change, expected] of [["583231", "none", ["Accepted", 1]], ["583231", "chosen", ["Changed", 0]], ["583231", "signed out", [undefined, 0]], [null, "chosen", ["Accepted", 1]]] as const) {
          const rig = Rig.of(...before.map(t => t()));
          const release = rig.github.hold();
          rig.github.answer(FakeGitHub.json({}));
          const request = requestOf(accountId);
          const sending = rig.sendAsync(request);
          await rig.github.askedAsync(before.length + 1);
          if (change !== "none")
            rig.signIn.choose("github.com", "octocat/hello-world", new SignedInAccount(2, "hubot", "gho_other"));
          if (change === "signed out")
            rig.signIn.signOut("gho_token");
          release(last());

          const name = `${read}, ${request.action}, ${accountId}, ${change}`;
          assert.deepEqual([(await sending)?.outcome, rig.sent.length], expected, name);
          assert.ok(rig.github.requests.every(t => new Headers(t.init.headers).get("Authorization")?.split(" ")[1] === "gho_token"), name);
        }
  });

  it("answers null and sends nothing when the account signs out while the repository's choice is asked again", async () => {
    const rig = Rig.of(answerOf());
    const chooseAsync = rig.signIn.tokenForAsync.bind(rig.signIn);
    rig.signIn.tokenForAsync = async (...args) => {
      if (rig.github.requests.length > 0)
        rig.signIn.signOut("gho_token");
      return await chooseAsync(...args);
    };

    assert.equal(await rig.sendAsync(new PullRequestActionRequest(reference, head, "main", PullRequestAction.Approve, null, null, [], undefined, "583231")), null);
    assert.deepEqual([rig.signIn.asked.length, rig.sent], [2, []]);
  });

  it("merges past an unmet rule only when the person agreed to each and the account may, also when GitHub would let it through", async () => {
    const review = new MergeRule(MergeRuleKind.MissingReview);
    const failed = new MergeRule(MergeRuleKind.FailedCheck, "Build");
    const unmet = blocked({ viewerCanMergeAsAdmin: true, reviewDecision: "REVIEW_REQUIRED" }, checks(check("Build", "FAILURE")));
    const outcomes: unknown[] = [];
    for (const [skipped, pull] of [[[], unmet], [[review], unmet], [[review, new MergeRule(MergeRuleKind.FailedCheck, "Lint")], unmet],
      [[review, failed], { ...unmet, viewerCanMergeAsAdmin: false }], [[review, failed], unmet], [[review, failed], {}]] as const) {
      const rig = Rig.of(answerOf(pull), FakeGitHub.json({}));
      outcomes.push([(await rig.sendAsync(mergeWith(skipped)))?.outcome, rig.sent.length]);
    }

    assert.deepEqual(outcomes, [["RulesChanged", 0], ["RulesChanged", 0], ["RulesChanged", 0], ["RulesChanged", 0], ["Accepted", 1], ["Accepted", 1]]);
  });

  it("lets the account skip a rule when one of the branch's rulesets says that it may, which it asks once each and only while a rule is in the way", async () => {
    const review: Fields = { reviewDecision: "REVIEW_REQUIRED" };
    const rules = base([rulesetRule(41), rulesetRule(41, "UPDATE"), rulesetRule(42), rulesetRule(null)]);
    const answers: unknown[] = [];
    for (const [pull, ...rulesets] of [
      [blocked(review, rules), bypass("never"), bypass("always")], [blocked(review, rules), bypass("pull_requests_only"), bypass("never")],
      [blocked(review, rules), bypass("exempt"), FakeGitHub.json({}, 404)], [blocked(review, rules), bypass("never"), bypass(null)],
      [blocked(review, rules), FakeGitHub.json({}, 403), FakeGitHub.json({ id: 42 })], [blocked(review, rules), bypass("a later word"), bypass("never")],
      [{ ...blocked(review, rules), viewerCanMergeAsAdmin: true }], [rules], [{ ...blocked(review, rules), isDraft: true }]
    ] as const) {
      const rig = Rig.of(answerOf(pull), ...rulesets);
      answers.push([(await rig.readAsync())?.canSkipRules, rig.github.urls().slice(1).map(t => t.replace("https://api.github.com/repos/octocat/hello-world/", ""))]);
    }

    const both = ["rulesets/41", "rulesets/42"];
    assert.deepEqual(answers, [[true, both], [true, both], [true, both], [false, both], [false, both], [false, both], [true, []], [false, []], [false, []]]);
  });

  it("lets an administrator skip an older branch rule that leaves administrators out, and nobody else", async () => {
    const answers: unknown[] = [];
    for (const [viewerPermission, isAdminEnforced] of [["ADMIN", false], ["ADMIN", true], ["MAINTAIN", false]] as const) {
      const pull = blocked({ reviewDecision: "REVIEW_REQUIRED" }, base([], null, { requiresStrictStatusChecks: false, isAdminEnforced }));
      answers.push((await readAsync(pull, { viewerPermission }))?.canSkipRules);
    }

    assert.deepEqual(answers, [true, false, false]);
  });

  it("merges past a rule that a ruleset lets the account skip only with the person's yes, and asks the ruleset anew before the merge", async () => {
    const unmet = blocked({ reviewDecision: "REVIEW_REQUIRED" }, base([rulesetRule(41)]));
    const agreed = mergeWith([new MergeRule(MergeRuleKind.MissingReview)]);
    const rig = Rig.of(answerOf(unmet), bypass("always"), answerOf(unmet), bypass("always"), FakeGitHub.json({}), answerOf(unmet), bypass("never"));

    const outcomes = [await rig.sendAsync(mergeWith()), await rig.sendAsync(agreed), await rig.sendAsync(agreed)].map(t => t?.outcome);

    assert.deepEqual([outcomes, rig.sent.length], [["RulesChanged", "Accepted", "RulesChanged"], 1]);
  });

  it("fails without sending when a ruleset can't be reached, and signs out an account GitHub refuses there", async () => {
    const unmet = blocked({ reviewDecision: "REVIEW_REQUIRED" }, base([rulesetRule(41)]));
    const unread = Rig.of(answerOf(unmet));
    unread.github.fail(new TypeError("fetch failed"));
    const refused = Rig.of(answerOf(unmet), FakeGitHub.json({}, 401));

    assert.deepEqual([await unread.failAsync(mergeWith()), await refused.failAsync(mergeWith())], [FailureCode.Unavailable, FailureCode.Unauthorized]);
    assert.deepEqual([...unread.sent, ...refused.sent, ...refused.signIn.refused], ["gho_token"]);
  });

  it("answers a refusal with GitHub's reason, and a commit pushed at the last moment as a changed pull request", async () => {
    const refused = Rig.of(answerOf(), FakeGitHub.json({ message: "Pull Request is not mergeable" }, 405));
    const moved = Rig.of(answerOf(), FakeGitHub.json({ message: "Head branch was modified. Review and try the merge again." }, 409));
    const closing = Rig.of(answerOf(), FakeGitHub.json({ message: "Conflict" }, 409));

    assert.deepEqual([await refused.sendAsync(mergeWith()), await moved.sendAsync(mergeWith()), await closing.sendAsync(close)], [
      new PullRequestActionAnswer(PullRequestActionOutcome.Refused, "Pull Request is not mergeable"), new PullRequestActionAnswer(PullRequestActionOutcome.Changed),
      new PullRequestActionAnswer(PullRequestActionOutcome.Refused, "Conflict")]);
  });

  it("adds the details of a refusal to its reason, in each form GitHub gives them", async () => {
    const reasons: (string | null | undefined)[] = [];
    for (const errors of [["Can not approve your own pull request"], "Commit is not part of the pull request", [{ resource: "Review" }, { message: "Body is too long" }], [], null])
      reasons.push((await Rig.of(answerOf(), FakeGitHub.json({ message: "Validation Failed", errors }, 422)).sendAsync(approve))?.reason);

    assert.deepEqual(reasons, ["Validation Failed: Can not approve your own pull request", "Validation Failed: Commit is not part of the pull request",
      "Validation Failed: Body is too long", "Validation Failed", "Validation Failed"]);
  });

  it("never sends again after a lost answer or a server error, and answers that it doesn't know", async () => {
    const lost = Rig.of(answerOf());
    lost.github.fail(new TypeError("fetch failed"));
    const broken = Rig.of(answerOf(), FakeGitHub.json({}, 502));

    assert.deepEqual([await lost.sendAsync(mergeWith()), await broken.sendAsync(approve)], [new PullRequestActionAnswer(PullRequestActionOutcome.Unanswered),
      new PullRequestActionAnswer(PullRequestActionOutcome.Unanswered)]);
    assert.deepEqual([lost.sent.length, broken.sent.length], [1, 1]);
  });

  it("answers null and sends nothing when signed out, for another host, without the pull request and when the account signs out meanwhile", async () => {
    const signedOut = new Rig(null);
    const elsewhere = new Rig();
    const hidden = Rig.of(FakeGitHub.json({ data: { repository: null }, errors: [{ type: "NOT_FOUND" }] }));
    const missing = Rig.of(FakeGitHub.json({ data: { repository: { pullRequest: null } } }));
    const empty = Rig.of(FakeGitHub.json({ data: null }));
    const leaving = new Rig();
    const release = leaving.github.hold();

    const answers = [await signedOut.sendAsync(approve), await elsewhere.readAsync(new HostReference("git-gitlab", "octocat", "hello-world", 7)), await hidden.sendAsync(approve),
      await missing.readAsync(), await empty.readAsync()];
    const sending = leaving.sendAsync(approve);
    await leaving.github.askedAsync(1);
    leaving.signIn.signOut("gho_token");
    release(answerOf());

    assert.deepEqual([...answers, await sending], [null, null, null, null, null, null]);
    assert.deepEqual([signedOut, elsewhere, hidden, missing, leaving].flatMap(t => t.sent), []);
  });

  it("fails without sending when GitHub can't be read or its answer isn't understood, and signs out an account GitHub refuses", async () => {
    const unread = new Rig();
    unread.github.fail(new TypeError("fetch failed"));
    const strange = Rig.of(answerOf({ state: 5 }));
    const nobody = Rig.of(answerOf({}, {}, { databaseId: null, login: "octocat" }));
    const refused = Rig.of(FakeGitHub.json({}, 401));

    assert.deepEqual([await unread.failAsync(approve), await strange.failAsync(approve), await nobody.failAsync(approve), await refused.failAsync(approve)],
      [FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unavailable, FailureCode.Unauthorized]);
    assert.deepEqual([unread, strange, nobody, refused].flatMap(t => t.sent), []);
    assert.deepEqual(refused.signIn.refused, ["gho_token"]);
  });
});
