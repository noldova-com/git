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
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";
import { HostRepository, HostRepositoryList, RepositoryListQuery, RepositorySearch } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { SignedInAccount } from "../../src/models/signed-in-account.ts";
import { GitHubApi } from "../../src/services/github-api.ts";
import { GitHubAvatars } from "../../src/services/github-avatars.ts";
import { GitHubReads } from "../../src/services/github-reads.ts";
import { FakeGitHub, FakeToken } from "../fixtures/fake-github.fixture.ts";

const signal: AbortSignal = new AbortController().signal;
const pushed = "2026-11-01T10:00:00Z";
const listUrl = "https://api.github.com/user/repos?affiliation=owner,collaborator,organization_member&sort=pushed&per_page=100";

class Rig {
  public readonly github: FakeGitHub = new FakeGitHub();
  public readonly signIn: FakeToken;
  public readonly reads: GitHubReads;

  public constructor(token: string | null = "gho_token") {
    this.signIn = new FakeToken(token);
    this.reads = new GitHubReads(new GitHubApi(this.github.fetch), this.signIn, new GitHubAvatars(this.github.fetch, new FakeModuleLog()), new FakeModuleLog());
  }
}

function repository(index: number, overrides: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
  return { full_name: `octocat/repository-${index}`, clone_url: `https://github.com/octocat/repository-${index}.git`, private: false, pushed_at: pushed,
    ssh_url: `git@github.com:octocat/repository-${index}.git`, owner: { login: "octocat", id: 1 }, fork: false, ...overrides };
}

function pageOf(first: number, count: number): Response {
  return FakeGitHub.json(Array.from({ length: count }, (_t, i) => repository(first + i)));
}

function codeOf(error: unknown): string | null {
  return error instanceof MethodFailureException ? error.failure.code : null;
}

describe("GitHubReads repositories", () => {
  it("reads the account's repositories page by page, the most recently pushed first as GitHub sorts them, until a page isn't full", async () => {
    const rig = new Rig();
    rig.github.answer(FakeGitHub.json([repository(1, { private: true }), repository(2, { pushed_at: null, owner: { login: "monalisa" }, fork: true }),
      ...Array.from({ length: 98 }, (_t, i) => repository(i + 3))]), pageOf(101, 2));

    const list = await rig.reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal);

    assert.deepEqual([list.rows.length, list.hasMore, list.isSignedIn, list.rows.at(-1)?.name], [102, false, true, "octocat/repository-102"]);
    assert.deepEqual(list.rows.slice(0, 2), [
      new HostRepository("octocat/repository-1", "https://github.com/octocat/repository-1.git", true, Date.parse(pushed), "octocat", false),
      new HostRepository("octocat/repository-2", "https://github.com/octocat/repository-2.git", false, null, "monalisa", true)]);
    assert.deepEqual(rig.github.urls(), [listUrl, `${listUrl}&page=2`]);
    assert.equal(rig.github.requests[0]?.header("Authorization"), "Bearer gho_token");
  });

  it("stops after three full pages and tells GitHub may have more", async () => {
    const rig = new Rig();
    rig.github.answer(pageOf(1, 100), pageOf(101, 100), pageOf(201, 100));

    const list = await rig.reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal);

    assert.deepEqual([list.rows.length, list.hasMore, rig.github.requests.length], [300, true, 3]);
  });

  it("skips a repository a later page repeats, as one pushed between two page reads moves every row after it down one", async () => {
    const rig = new Rig();
    rig.github.answer(pageOf(1, 100), pageOf(100, 3));

    const list = await rig.reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal);

    assert.deepEqual([list.rows.length, list.hasMore, list.rows.filter(t => t.name === "octocat/repository-100").length, list.rows.at(-1)?.name],
      [102, false, 1, "octocat/repository-102"]);
  });

  it("reads the list from GitHub again on a fresh query, even within a minute of the last read, which an ordinary read answers from the kept pages", async () => {
    const rig = new Rig();
    rig.github.answer(pageOf(1, 2), pageOf(1, 3));

    const lists = [await rig.reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal),
      await rig.reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal), await rig.reads.readRepositoriesAsync(new RepositoryListQuery(1, true), signal)];

    assert.deepEqual([lists.map(t => t.rows.length), rig.github.urls()], [[2, 2, 3], [listUrl, listUrl]]);
  });

  it("searches past the list's three pages, keeping the repositories whose name holds the text, until a page isn't full", async () => {
    const rig = new Rig();
    rig.github.answer(pageOf(1, 100), pageOf(101, 100), pageOf(201, 100), FakeGitHub.json([repository(301, { full_name: "octocat/Website" }), repository(302)]));

    const list = await rig.reads.searchRepositoriesAsync(new RepositorySearch(1, "website"), signal);

    assert.deepEqual([list.rows.map(t => t.name), list.hasMore, rig.github.urls().at(-1)], [["octocat/Website"], false, `${listUrl}&page=4`]);
  });

  it("stops a search after ten full pages, or at 300 matches, and tells GitHub may have more", async () => {
    const pages = new Rig();
    pages.github.answer(...Array.from({ length: 10 }, (_t, i) => pageOf(i * 100 + 1, 100)));
    const matches = new Rig();
    matches.github.answer(...Array.from({ length: 4 }, (_t, i) => pageOf(i * 100 + 1, 100)));

    const lists = [await pages.reads.searchRepositoriesAsync(new RepositorySearch(1, "nothing"), signal),
      await matches.reads.searchRepositoriesAsync(new RepositorySearch(1, "repository"), signal)];

    assert.deepEqual(lists.map(t => [t.rows.length, t.hasMore]), [[0, true], [300, true]]);
    assert.deepEqual([pages.github.requests.length, matches.github.requests.length], [10, 4]);
  });

  it("reads an account on a GitHub Enterprise server from that server's API with that account's token, and none from an answer GitHub doesn't find", async () => {
    const rig = new Rig();
    rig.signIn.servers.set("github.example.com", [new SignedInAccount(4, "mona", "ghe_mona")]);
    rig.github.answer(FakeGitHub.json([repository(1, { clone_url: "https://github.example.com/octocat/repository-1.git" })]), FakeGitHub.json({}, 404));

    const lists = [await rig.reads.readRepositoriesAsync(new RepositoryListQuery(4, false), signal), await rig.reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal)];

    assert.deepEqual(lists.map(t => [t.rows.map(r => r.url), t.hasMore, t.isSignedIn]), [[["https://github.example.com/octocat/repository-1.git"], false, true],
      [[], false, true]]);
    assert.deepEqual(rig.github.urls(), [listUrl.replace("https://api.github.com", "https://github.example.com/api/v3"), listUrl]);
    assert.equal(rig.github.requests[0]?.header("Authorization"), "Bearer ghe_mona");
  });

  it("answers signed out without asking GitHub for an account that isn't signed in or isn't kept, and once the account changed while it read", async () => {
    const signedOut = new Rig(null);
    const rig = new Rig();
    const switched = new Rig();
    const release = switched.github.hold();

    const reading = switched.reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal);
    switched.signIn.answer("token", "gho_other");
    release(FakeGitHub.json([]));
    const lists = [await signedOut.reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal), await rig.reads.readRepositoriesAsync(new RepositoryListQuery(7, false), signal),
      await reading];

    assert.deepEqual(lists, [HostRepositoryList.signedOut(), HostRepositoryList.signedOut(), HostRepositoryList.signedOut()]);
    assert.deepEqual([signedOut.github.requests.length, rig.github.requests.length, switched.github.requests.length], [0, 0, 1]);
  });

  it("tells the sign-in when GitHub refuses the token, and fails as unavailable on an answer it can't read", async () => {
    const rigs = [new Rig(), new Rig(), new Rig()];
    rigs[0]?.github.answer(FakeGitHub.json({ message: "Bad credentials" }, 401));
    rigs[1]?.github.answer(FakeGitHub.json([repository(1, { clone_url: "http://github.com/a/b.git" })]));
    rigs[2]?.github.answer(FakeGitHub.json({ message: "not a list" }));

    const failures = await Promise.all(rigs.map(t => t.reads.readRepositoriesAsync(new RepositoryListQuery(1, false), signal).then(() => null, codeOf)));

    assert.deepEqual(failures, [FailureCode.Unauthorized, FailureCode.Unavailable, FailureCode.Unavailable]);
    assert.deepEqual(rigs.map(t => t.signIn.callsOf("refusedAsync")), [[["gho_token"]], [], []]);
  });
});
