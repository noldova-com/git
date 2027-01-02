/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ErrorHandler } from "@angular/core";
import "@noldova/context.core";
import { JsonReader, type JsonValue } from "@noldova/context.json";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { FailureCode, GitBranches, GitPushDestination, GitRemote, GitSeenRepository, type GitStatus, RemoteTransport, StatusUpstream } from "@noldova/git.protocol";
import { describe, expect, it, vi } from "vitest";

import { GitBulkResult } from "../../../src/app/models/git-bulk-result.ts";
import { GitBulkTarget } from "../../../src/app/models/git-bulk-target.ts";
import { GitRuntimeClient } from "../../../src/app/services/git-runtime-client.ts";
import { GitWorkspaceBulk } from "../../../src/app/services/git-workspace-bulk.ts";
import { Resources } from "../../../src/resources.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../fixtures/git-held-requests.fixture.ts";

describe("GitWorkspaceBulk", () => {
  const remote: GitRemote = new GitRemote("origin", "github.com", "example-owner/git", RemoteTransport.Https, undefined, "address");
  const head: string = "0123456789abcdef0123456789abcdef01234567";
  const upstreamId: string = "a".repeat(40);
  const statusOf = (name: string, upstream: string | null = "origin/main"): GitStatus =>
    GitFixtures.status([], Object.isNull(upstream) ? null : new StatusUpstream(upstream, 0, 2, false, upstreamId), { remote, fingerprint: `shown ${name}`, repository: `id ${name}` });
  const target = (name: string, upstream: string | null = "origin/main"): GitBulkTarget => new GitBulkTarget(`/work/${name}`, name, statusOf(name, upstream));
  const pushed = (name: string): GitBulkTarget => target(name).withDestination(new GitPushDestination(`to ${name}`));
  const unread = (name: string): GitBulkTarget => new GitBulkTarget(`/work/${name}`, name, null);
  const stale: Error = GitFixtures.failure(FailureCode.Stale, null, "It changed.");

  const contextOf = (answers: Readonly<Record<string, JsonValue | Error>>): FakeWindowPartContext => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.answer("requestAsync", async (method, params) => {
      const answer: JsonValue | Error | undefined = answers[`${method} ${JsonReader.fromValue(params).readString("folder")}`];
      if (Object.isUndefined(answer) || answer instanceof Error)
        throw answer ?? new Error(`No ${method}.`);
      return answer;
    });
    return context;
  };

  const reportedBy = (errors: ErrorHandler): unknown[] => {
    const reported: unknown[] = [];
    vi.spyOn(errors, "handleError").mockImplementation(error => reported.push(error));
    return reported;
  };

  const sentBy = (context: FakeWindowPartContext, method: string): readonly unknown[] => context.callsOf("requestAsync").filter(t => t[0] === method).map(t => t[1]);
  const rowsOf = (result: GitBulkResult): readonly unknown[] =>
    [result.done, result.skipped.map(t => [t.repository, t.reason.message]), result.failed.map(t => [t.repository, t.reason.message])];

  it("pushes each branch with what its row and the question showed, reads nothing again, skips one without an upstream, address or status, and goes on past failures", async () => {
    const context: FakeWindowPartContext = contextOf({ "git.push /work/ui": null, "git.push /work/moved": stale,
      "git.push /work/term": GitFixtures.failure(FailureCode.Git, null, "The remote refused it."), "git.push /work/odd": new Error("The window went away.") });
    const errors: ErrorHandler = new ErrorHandler();
    const reported: unknown[] = reportedBy(errors);

    const result: GitBulkResult = await new GitWorkspaceBulk(new GitRuntimeClient(context), errors)
      .pushAsync([target("none", null), target("local", "main"), target("locked"), unread("unread"), pushed("moved"), pushed("ui"), pushed("term"), pushed("odd")]);

    expect(rowsOf(result)).toEqual([["ui"],
      [["none", Resources.bulkNoUpstream], ["local", Resources.bulkNoUpstream], ["locked", Resources.bulkAddressUnread], ["unread", Resources.bulkPushMoved],
        ["moved", "its branch, last commit, upstream or remote changed since you confirmed"]],
      [["term", "The remote refused it."], ["odd", "The window went away."]]]);
    expect(sentBy(context, "git.push")).toEqual(["moved", "ui", "term", "odd"].map(t => ({ folder: `/work/${t}`, basedOn: `shown ${t}`, destination: `to ${t}`,
      seen: new GitSeenRepository(`id ${t}`, "main", head, "origin/main", upstreamId, "address").toJson() })));
    expect(context.callsOf("requestAsync").length).toBe(4);
    expect(reported.map(t => t instanceof Error ? t.message : "")).toEqual(["The window went away."]);
  });

  it("reads where each push goes before the question, and leaves one that can't be read without a destination", async () => {
    const context: FakeWindowPartContext = contextOf({ "git.pushDestination /work/ui": new GitPushDestination("to ui", undefined, ["github.com/example-owner/ui"]).toJson(),
      "git.pushDestination /work/locked": GitFixtures.failure(FailureCode.TimedOut), "git.pushDestination /work/odd": new Error("The window went away.") });
    const errors: ErrorHandler = new ErrorHandler();
    const reported: unknown[] = reportedBy(errors);

    const read: readonly GitBulkTarget[] = await new GitWorkspaceBulk(new GitRuntimeClient(context), errors)
      .readDestinationsAsync([target("ui"), target("locked"), target("odd"), target("none", null), unread("unread")]);

    expect(read.map(t => [t.repository, t.destination?.id ?? null, t.destination?.places ?? null]))
      .toEqual([["ui", "to ui", ["github.com/example-owner/ui"]], ["locked", null, null], ["odd", null, null], ["none", null, null], ["unread", null, null]]);
    expect(reported.map(t => t instanceof Error ? t.message : "")).toEqual(["The window went away."]);
  });

  it("pushes at most four at a time, each with the address the question showed, so one that changes while the question is open or while four others push is skipped", async () => {
    const names: readonly string[] = ["a", "b", "c", "d", "e", "f"];
    const addresses: Map<string, string> = new Map(names.map(t => [`/work/${t}`, `first ${t}`]));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.push"],
      { "git.pushDestination": params => new GitPushDestination(addresses.get(JsonReader.fromValue(params).readString("folder")) ?? "none").toJson() });
    const pushes = (): readonly JsonReader[] => sentBy(context, "git.push").map(t => JsonReader.fromValue(t));
    // As the runtime answers a push: refused once the address it carries isn't the repository's any more.
    const answerAsync = async (index: number): Promise<void> => {
      const settle = await held.nextAsync("git.push");
      const push: JsonReader | undefined = pushes()[index];
      settle(push?.readString("destination") === addresses.get(push?.readString("folder") ?? "") ? null : stale);
    };
    const bulk: GitWorkspaceBulk = new GitWorkspaceBulk(new GitRuntimeClient(context), new ErrorHandler());

    const shown: readonly GitBulkTarget[] = await bulk.readDestinationsAsync(names.map(t => target(t)));
    addresses.set("/work/b", "second b");
    const pushing: Promise<GitBulkResult> = bulk.pushAsync(shown);
    const firstFour: readonly string[] = pushes().map(t => t.readString("folder"));
    addresses.set("/work/e", "second e");
    for (const index of names.keys())
      await answerAsync(index);

    expect(firstFour).toEqual(["/work/a", "/work/b", "/work/c", "/work/d"]);
    expect(rowsOf(await pushing)).toEqual([["a", "c", "d", "f"], [["b", Resources.bulkPushMoved], ["e", Resources.bulkPushMoved]], []]);
    expect(pushes().map(t => t.readString("destination"))).toEqual(names.map(t => `first ${t}`));
  });

  it("pulls each repository with what its row showed, skips one that changed since, and goes on past a failure", async () => {
    const context: FakeWindowPartContext = contextOf({ "git.pull /work/ui": null, "git.pull /work/moved": stale,
      "git.pull /work/term": GitFixtures.failure(FailureCode.Git, null, "Not possible to fast-forward.") });

    const result: GitBulkResult = await new GitWorkspaceBulk(new GitRuntimeClient(context), new ErrorHandler()).pullAsync([target("ui"), target("moved"), target("term"), unread("unread")]);

    expect(rowsOf(result)).toEqual([["ui"],
      [["moved", "its branch, last commit, upstream or remote changed since you chose Pull"], ["unread", Resources.bulkPullChanged]], [["term", "Not possible to fast-forward."]]]);
    expect(sentBy(context, "git.pull")).toEqual(["ui", "moved", "term"].map(t => ({ folder: `/work/${t}`, basedOn: `shown ${t}`,
      seen: new GitSeenRepository(`id ${t}`, "main", head, "origin/main", upstreamId, "address").toJson() })));
    expect(context.callsOf("requestAsync").length).toBe(3);
  });

  it("creates the branch in each repository with what its row showed, skips one that has it or changed since, and goes on past failures", async () => {
    const branches = (...names: string[]): JsonValue => new GitBranches("main", ["main", ...names], [], []).toJson();
    const context: FakeWindowPartContext = contextOf({ "git.branches /work/ui": branches(), "git.branches /work/git": branches("feature/kit"), "git.branches /work/term": branches(),
      "git.branches /work/moved": branches(), "git.branches /work/odd": new Error("The window went away."), "git.createBranch /work/ui": null, "git.createBranch /work/moved": stale,
      "git.createBranch /work/term": GitFixtures.failure(FailureCode.Git, null, "The hook refused it.") });
    const errors: ErrorHandler = new ErrorHandler();
    const reported: unknown[] = reportedBy(errors);
    const bulk: GitWorkspaceBulk = new GitWorkspaceBulk(new GitRuntimeClient(context), errors);

    const result: GitBulkResult = await bulk.createBranchAsync(["ui", "git", "moved", "term", "odd"].map(t => target(t)), "feature/kit");
    const before: number = context.callsOf("requestAsync").length;
    const refused: GitBulkResult = await bulk.createBranchAsync([target("ui"), target("git")], "a..b");

    expect(rowsOf(result)).toEqual([["ui"], [["git", "it already has a branch feature/kit"], ["moved", Resources.bulkBaseChanged]],
      [["term", "The hook refused it."], ["odd", "The window went away."]]]);
    expect(sentBy(context, "git.createBranch")).toEqual(["ui", "moved", "term"].map(t => ({ folder: `/work/${t}`, name: "feature/kit", basedOn: `shown ${t}`,
      seen: new GitSeenRepository(`id ${t}`, "main", head).toJson() })));
    expect(reported.map(t => t instanceof Error ? t.message : "")).toEqual(["The window went away."]);
    expect([rowsOf(refused), context.callsOf("requestAsync").length - before])
      .toEqual([[[], [["ui", "Git doesn't take that branch name"], ["git", "Git doesn't take that branch name"]], []], 0]);
  });
});
