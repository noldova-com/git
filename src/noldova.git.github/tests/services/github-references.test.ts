/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { Failure, FailureCode } from "@noldova/desktop.protocol";
import { MethodFailureException } from "@noldova/desktop.runtime";
import { HostItem, HostPerson, HostReference, HostReferenceList, ReferenceKind, ReferenceState } from "@noldova/git.hosting.protocol";
import { describe, it, vi } from "vitest";

import { GraphItem } from "../../src/models/graph-item.ts";
import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubReferences } from "../../src/services/github-references.ts";
import { ApiOutcome } from "../fixtures/api-outcome.fixture.ts";
import { FakeGitHub, FakeToken } from "../fixtures/fake-github.fixture.ts";
import { type Fields, Graph } from "../fixtures/graph.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const monalisa: SignedInAccount = new SignedInAccount(2, "monalisa", "gho_monalisa");

class Rig {
  public readonly github: FakeGitHub = new FakeGitHub();
  public readonly signIn: FakeToken;
  public readonly api: GitHubApi = new GitHubApi(this.github.fetch);
  public readonly references: GitHubReferences;

  public constructor(token: string | null = "gho_token") {
    this.signIn = new FakeToken(token);
    this.references = new GitHubReferences(this.api, this.signIn);
  }

  public async readAsync(...references: readonly HostReference[]): Promise<readonly HostItem[]> {
    return (await this.references.readAsync(new HostReferenceList(references), signal)).items;
  }

  public async numbersAsync(...references: readonly HostReference[]): Promise<readonly number[]> {
    return (await this.readAsync(...references)).map(t => t.reference.number);
  }

  public counts(): readonly number[] {
    return this.github.requests.map(t => Object.keys(Object(t.body).variables).length / 3);
  }

  private static urlOf(number: number): string {
    return `https://github.com/octocat/hello-world/issues/${String(number)}`;
  }

  public static issue(number: number, extra: Fields = {}): Fields {
    return { issueOrPullRequest: { __typename: "Issue", title: `Issue ${String(number)}`, url: Rig.urlOf(number), issueState: "OPEN",
      stateReason: null, createdAt: Graph.created, closedAt: null, author: Graph.octocat, comments: { totalCount: 4 }, ...extra } };
  }

  public static pull(number: number, extra: Fields = {}): Fields {
    return { issueOrPullRequest: { __typename: "PullRequest", ...Object(Graph.pull(number, extra)).pullRequest } };
  }

  public static item(number: number, state: ReferenceState = ReferenceState.Open): HostItem {
    return new HostItem(Graph.reference(number), ReferenceKind.Issue, state, `Issue ${String(number)}`, Rig.urlOf(number),
      new HostPerson("octocat", null, "https://github.com/octocat"), Date.parse(Graph.created),
      state === ReferenceState.Open ? null : Date.parse(Graph.ended), 4, null);
  }
}

describe("GitHubReferences", () => {
  it("reads issues and pull requests together in one request to GitHub's GraphQL API, with every name as a variable, in the list's order", async () => {
    const rig = new Rig();
    rig.github.answer(Graph.answer(Rig.issue(1), Rig.pull(2), Rig.issue(3, { issueState: "CLOSED", stateReason: "COMPLETED", closedAt: Graph.ended }),
      Rig.issue(4, { issueState: "CLOSED", stateReason: "NOT_PLANNED", closedAt: Graph.ended }),
      Rig.pull(5, { state: "MERGED", mergedAt: Graph.ended, closedAt: Graph.ended })));

    const items = await rig.readAsync(...[1, 2, 3, 4, 5].map(t => Graph.reference(t)));

    assert.deepEqual(items, [Rig.item(1), Graph.item(2), Rig.item(3, ReferenceState.ClosedDone), Rig.item(4, ReferenceState.ClosedNotPlanned),
      Graph.item(5, ReferenceState.Merged, Graph.ended)]);
    assert.deepEqual(rig.github.requests.map(t => [t.url, t.init.method, t.header("Authorization")]),
      [["https://api.github.com/graphql", "POST", "Bearer gho_token"]]);
    const [body] = rig.github.requests.map(t => Object(t.body));
    assert.deepEqual([body.variables.owner0, body.variables.name4, body.variables.number4], ["octocat", "hello-world", 5]);
    assert.ok(String(body.query)
      .includes("e0: repository(owner: $owner0, name: $name0) { issueOrPullRequest(number: $number0) { __typename ...ReadIssue ...ReadPull } }"));
    assert.ok(!/octocat|gho_/u.test(String(body.query)));
  });

  it("asks for 50 at a time, and for nothing more once the account's limit is nearly used up", async () => {
    const rig = new Rig();
    const reset = String(Math.floor(Date.now() / 1_000) + 900);
    const numbers = Array.from({ length: 120 }, (_, index) => index + 1);
    const answerOf = (from: number, to: number, remaining: string): Response => FakeGitHub.json({ data: Object.fromEntries(numbers.slice(from, to)
      .map((t, index) => [`e${String(index)}`, Rig.issue(t)])) }, 200, { "x-ratelimit-remaining": remaining, "x-ratelimit-reset": reset });
    rig.github.answer(answerOf(0, 50, "100"), answerOf(50, 100, "99"));

    const read = [await rig.numbersAsync(...numbers.map(t => Graph.reference(t))), await rig.numbersAsync(Graph.reference(1))];
    rig.api.keepOnly(() => false);
    rig.github.answer(Graph.answer(Rig.issue(1)));
    const again = await rig.numbersAsync(Graph.reference(1));

    assert.deepEqual([read, again, rig.counts()], [[numbers.slice(0, 100), []], [1], [50, 50, 1]]);
  });

  it("leaves out what GitHub doesn't show, what it can't read, another host's and what no account reads, without asking for the last two", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json({ data: { e0: { issueOrPullRequest: null }, e1: { issueOrPullRequest: null },
      e2: { issueOrPullRequest: { __typename: "Issue" } }, e3: Rig.issue(4) },
    errors: [{ type: "NOT_FOUND", path: ["e0", "issueOrPullRequest"], message: "Not found." }] }));

    const numbers = await rig.numbersAsync(...[1, 2, 3, 4].map(t => Graph.reference(t)), new HostReference("git-azure-devops", "octocat", "hello-world", 5),
      Graph.reference(6, "hello-world", "github.example.com"));

    assert.deepEqual([numbers, rig.counts(), await new Rig(null).numbersAsync(Graph.reference(1))], [[4], [4], []]);
  });

  it("asks each account only about the repositories it was chosen for, and a GitHub Enterprise server at its own address", async () => {
    const rig = new Rig();
    rig.signIn.choose("github.com", "octocat/spoon-knife", monalisa);
    rig.signIn.servers.set("github.example.com", [new SignedInAccount(3, "hubot", "gho_server")]);
    rig.github.answer(Graph.answer(Rig.issue(1), Rig.issue(3)), Graph.answer(Rig.issue(2)), Graph.answer(Rig.issue(4)));

    const items = await rig.readAsync(Graph.reference(1), Graph.reference(2, "spoon-knife"), Graph.reference(3, "other"),
      Graph.reference(4, "hello-world", "github.example.com"));

    assert.deepEqual(items.map(t => [t.reference.number, t.reference.repository, t.reference.place]), [[1, "hello-world", null], [2, "spoon-knife", null],
      [3, "other", null], [4, "hello-world", "github.example.com"]]);
    assert.deepEqual(rig.github.requests.map(t => [t.url, t.header("Authorization"), Object(t.body).variables.name0]), [
      ["https://api.github.com/graphql", "Bearer gho_token", "hello-world"], ["https://api.github.com/graphql", "Bearer gho_monalisa", "spoon-knife"],
      ["https://github.example.com/api/graphql", "Bearer gho_server", "hello-world"]]);
  });

  it("asks an account signed in on two servers with one token at each server's own address", async () => {
    const rig = new Rig();
    rig.signIn.servers.set("github.example.com", [new SignedInAccount(3, "hubot", "gho_token")]);
    rig.github.answer(Graph.answer(Rig.issue(1)), Graph.answer(Rig.issue(2)));

    const numbers = await rig.numbersAsync(Graph.reference(1), Graph.reference(2, "hello-world", "github.example.com"));

    assert.deepEqual([numbers, rig.github.urls()], [[1, 2], ["https://api.github.com/graphql", "https://github.example.com/api/graphql"]]);
  });

  it("keeps what it read when a later request or another account fails, fails when every account did, and tells the sign-in of a refused token", async () => {
    const rig = new Rig();
    rig.signIn.choose("github.com", "octocat/spoon-knife", monalisa);
    rig.github.answer(Graph.answer(...Array.from({ length: 50 }, (_, index) => Rig.issue(index + 1))), FakeGitHub.json({}, 401), FakeGitHub.json({}, 502));

    const kept = await rig.numbersAsync(...Array.from({ length: 51 }, (_, index) => Graph.reference(index + 1)), Graph.reference(60, "spoon-knife"));
    rig.github.answer(FakeGitHub.json({}, 502));
    const failed = await rig.readAsync(Graph.reference(1)).then(() => null, ApiOutcome.codeOf);

    assert.deepEqual([kept.length, rig.signIn.refused, failed], [50, ["gho_monalisa"], FailureCode.Unavailable]);
  });

  it("answers nothing for an account that signs out meanwhile", async () => {
    const rig = new Rig();
    const release = rig.github.hold();

    const reading = rig.readAsync(Graph.reference(1));
    await rig.github.askedAsync(1);
    rig.signIn.signOut("gho_token");
    release(Graph.answer(Rig.issue(1)));

    assert.deepEqual(await reading, []);
  });

  it("leaves out a repository whose account can't be looked up, and rethrows an error it doesn't know from there, the request and the answer", async () => {
    const rig = new Rig();
    const unexpected = new RangeError("Unexpected.");
    const failureOf = (reading: Promise<unknown>): Promise<unknown> => reading.then(() => null, (error: unknown) => error);
    const looked = vi.spyOn(rig.signIn, "tokenForAsync").mockRejectedValueOnce(new MethodFailureException(new Failure(FailureCode.Unavailable, "Unreachable.")))
      .mockResolvedValueOnce("gho_token").mockRejectedValueOnce(unexpected);
    rig.github.answer(Graph.answer(Rig.issue(2)));

    const numbers = await rig.numbersAsync(Graph.reference(1, "spoon-knife"), Graph.reference(2));
    const failures = [await failureOf(rig.readAsync(Graph.reference(1)))];
    looked.mockRestore();
    rig.github.fail(unexpected);
    failures.push(await failureOf(rig.readAsync(Graph.reference(1))));
    rig.github.answer(Graph.answer(Rig.issue(1)));
    vi.spyOn(GraphItem, "of").mockImplementationOnce(() => {
      throw unexpected;
    });
    failures.push(await failureOf(rig.readAsync(Graph.reference(1))));
    vi.restoreAllMocks();

    assert.deepEqual([numbers, failures], [[2], [unexpected, unexpected, unexpected]]);
  });

  it("stops with the caller's reason when the caller stops, and answers an empty list without asking", async () => {
    const rig = new Rig();
    const stop = new AbortController();
    const reason = new Error("Stopped.");
    rig.github.hold();

    const reading = rig.references.readAsync(new HostReferenceList([Graph.reference(1)]), stop.signal).then(() => null, (error: unknown) => error);
    await rig.github.askedAsync(1);
    stop.abort(reason);

    assert.deepEqual([await reading, await rig.readAsync(), rig.github.requests.length], [reason, [], 1]);
  });
});
