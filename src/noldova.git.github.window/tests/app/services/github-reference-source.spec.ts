/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Signal } from "@angular/core";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { FailureCode } from "@noldova/desktop.protocol";
import { RuntimeRequestException } from "@noldova/desktop.window";
import { CheckState, DeviceCode, HostAccount, HostAccountEntry, HostAccountList, HostActivityReference, HostChanges, HostCommit, HostEventKey, HostEventKind, HostItem, HostPerson, HostReference,
  HostRun, HostSignIn, ReferenceKind, ReferenceState } from "@noldova/git.hosting.protocol";
import { GitFolderParams, GitRemote, GitStatus, RemoteTransport } from "@noldova/git.protocol";
import { GitHostEvents } from "@noldova/git.window";
import type { LinkReference } from "@noldova/ui.components.angular";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { GitHubHome } from "../../../src/app/models/github-home.ts";
import { GitHubReferenceRead } from "../../../src/app/models/github-reference-read.ts";
import { GitHubReferenceSource } from "../../../src/app/services/github-reference-source.ts";
import { DeferredResponse } from "../../fixtures/deferred-response.fixture.ts";
import { NoticeSource } from "../../fixtures/notice-source.fixture.ts";
import { PartReadError } from "../../fixtures/part-read-error.fixture.ts";
import { ReferenceContext } from "../../fixtures/reference-context.fixture.ts";
import { Wait } from "../../fixtures/wait.fixture.ts";

describe("GitHubReferenceSource", () => {
  const readMethod = "git-github.readReference";
  const signInEvent = "git-github.signInChanged";
  const signInMethod = "git-github.readSignIn";
  const statusMethod = "git.status";
  const statusOf = (remote: GitRemote | null): JsonValue => new GitStatus("main", null, null, [], false, "f1", null, remote).toJson();
  const gitHubRemote = new GitRemote("origin", "github.com", "noldova-com/teamrun", RemoteTransport.Https);
  const statusReads = (): readonly JsonValue[] => context.requests.filter(t => t.method === statusMethod).map(t => t.parameters);
  const urlOf = (number: number, kind: string = "issues"): string => `https://github.com/octocat/hello-world/${kind}/${number}`;
  const itemOf = (number: number, title: string = "Fix the greeting"): JsonValue =>
    new HostItem(new HostReference("git-github", "octocat", "hello-world", number), ReferenceKind.Issue, ReferenceState.Open, title, urlOf(number),
      new HostPerson("monalisa", null, null), Date.parse("2026-11-01T09:30:00.000Z"), null, 2, null).toJson();
  const mergedOf = (number: number): JsonValue =>
    new HostItem(new HostReference("git-github", "octocat", "hello-world", number), ReferenceKind.PullRequest, ReferenceState.Merged, "Fix the greeting", urlOf(number, "pull"), null,
      Date.parse("2026-11-01T09:30:00.000Z"), Date.parse("2026-11-02T09:30:00.000Z"), 2, HostChanges.uncounted("fix", "main", "6dcb09b5b57875f334f61aebed695e2e4193db5e")).toJson();
  const numberOf = (parameters: JsonValue): number => HostReference.fromJson(parameters).number;
  const signedIn = HostSignIn.signedIn(new HostAccount("monalisa", null, null, ["repo"])).toJson();
  const signedOut = HostSignIn.signedOut().toJson();
  const waiting = HostSignIn.waiting(new DeviceCode("WDJB-MJHT", "https://github.com/login/device", Date.parse("2026-11-07T10:00:00.000Z"))).toJson();
  let context: ReferenceContext;
  let held: Map<number, DeferredResponse>;

  const shown = (item: Signal<LinkReference | null>): readonly (string | null)[] | null => {
    const value = item();
    return Object.isNull(value) ? null : [value.reference, value.state?.label ?? null, value.title];
  };
  const reads = (): readonly number[] => context.requests.filter(t => t.method === readMethod).map(t => numberOf(t.parameters));
  const source = (): GitHubReferenceSource => {
    const found = GitHubReferenceSource.of(context);
    if (Object.isNull(found))
      throw new PartReadError("No source is registered for the context.");
    return found;
  };
  const find = (url: string): Signal<LinkReference | null> => {
    const item = source().find(url);
    if (Object.isNull(item))
      throw new PartReadError(`${url} isn't a GitHub item.`);
    return item;
  };

  beforeEach(() => {
    held = new Map();
    context = new ReferenceContext().answerModule(readMethod, t => {
      const response = new DeferredResponse();
      held.set(numberOf(t), response);
      return response.promise;
    }).answerModule(signInMethod, () => signedIn);
    GitHubReferenceSource.register(context);
    context.emitModule(signInEvent, signedIn);
  });

  afterEach(() => {
    GitHubReferenceSource.release(context);
  });

  it("shows an item as its reference with no state while GitHub reads it, then as the item, asking by the item's reference", async () => {
    const item = find(urlOf(1));

    expect(shown(item)).toEqual(["octocat/hello-world#1", null, null]);
    await Wait.until(() => expect(reads()).toEqual([1]));
    expect(context.requests.find(t => t.method === readMethod)?.parameters).toEqual({ host: "git-github", owner: "octocat", repository: "hello-world", number: 1 });

    held.get(1)?.resolve(itemOf(1));

    await Wait.until(() => expect(shown(item)).toEqual(["octocat/hello-world#1", "Open", "Fix the greeting"]));
  });

  it("knows no link but an issue's or pull request's, keeps one on a server no account is on plain, and asks GitHub nothing about them", () => {
    const elsewhere = find("https://example.com/octocat/hello-world/issues/1");

    expect(["https://github.com/octocat/hello-world", "https://[::1]/octocat/hello-world/issues/1", "https://a_b.example.com/octocat/hello-world/issues/1",
      "chat://c1", "docs/readme.md"].map(t => source().find(t))).toEqual([null, null, null, null, null]);
    expect([elsewhere(), context.methods]).toEqual([null, [signInMethod]]);
  });

  it("turns the reference into a plain link when no one is signed in to GitHub, and asks no one to sign in", async () => {
    const item = find(urlOf(1));
    await Wait.until(() => expect(reads()).toEqual([1]));

    held.get(1)?.resolve(null);

    await Wait.until(() => expect(item()).toBeNull());
    expect(context.methods).toEqual([signInMethod, readMethod]);
    expect(context.lines).toEqual([]);
  });

  it("turns the reference into a plain link when the read fails, the runtime is gone, the answer doesn't parse or the module doesn't answer, and logs each once", async () => {
    context.answerModule(readMethod, t => {
      const number = numberOf(t);
      if (number === 1)
        throw new Error("GitHub answered 502.");
      if (number === 2)
        throw new RuntimeRequestException(FailureCode.Disconnected, "The runtime is gone.");
      if (number === 3)
        return { title: "No more than a title" };
      return number === 4 ? Promise.reject(new Error("The GitHub module isn't running.")) : Promise.reject("The GitHub module stopped.");
    });

    const items = [1, 2, 3, 4, 5].map(t => find(urlOf(t)));

    await Wait.until(() => expect(items.map(t => t())).toEqual([null, null, null, null, null]));
    expect(context.lines.map(t => /^Reading a GitHub reference failed, so it shows as a plain link: \w+$/.test(t))).toEqual([true, true, true, true, true]);
    expect(context.lines.filter(t => t.endsWith(": string"))).toHaveLength(1);
    expect(context.lines.join(" ")).not.toMatch(/octocat|hello-world|502|isn't running|stopped/);
  });

  describe("for a CI run or a commit", () => {
    const sha = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
    const runUrl = "https://github.com/octocat/hello-world/actions/runs/30433642";
    const commitUrl = `https://github.com/octocat/hello-world/commit/${sha}`;
    const runReference = new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, "30433642");
    const commitReference = new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Commit, sha);
    const run = new HostRun(runReference, "CI · macOS x64", CheckState.Failed, runUrl, null, "main", sha, Date.parse("2026-11-01T09:30:00.000Z"),
      Date.parse("2026-11-01T09:48:40.000Z"), 1, 2186);
    const commit = new HostCommit(commitReference, sha, "Use the production sign-in limit", commitUrl, null, Date.parse("2026-11-01T09:30:00.000Z"), 3, 2, 1);
    const asked = (method: string): readonly JsonValue[] => context.requests.filter(t => t.method === method).map(t => t.parameters);

    it("shows a run and a commit as their reference with no state while GitHub reads them, then as their cards, asking by their own methods", async () => {
      context.answerModule("git-github.readRun", () => run.toJson()).answerModule("git-github.readCommit", () => commit.toJson());

      const items = [find(runUrl), find(commitUrl)];

      expect(items.map(shown)).toEqual([["octocat/hello-world run 30433642", null, null], ["octocat/hello-world@6dcb09b", null, null]]);
      await Wait.until(() => expect(items.map(shown)).toEqual([["octocat/hello-world run 30433642", "Failed", "CI · macOS x64"],
        ["octocat/hello-world@6dcb09b", "Commit", "Use the production sign-in limit"]]));
      expect([asked("git-github.readRun"), asked("git-github.readCommit"), reads()]).toEqual([[runReference.toJson()], [commitReference.toJson()], []]);
    });

    it("reads a run once for its own and its jobs' links, and a commit once for its link and owner/repo@sha in a reply, in any case", async () => {
      context.answerModule("git-github.readRun", () => run.toJson()).answerModule("git-github.readCommit", () => commit.toJson());
      const matches = source().findText(`Landed as octocat/hello-world@${sha.toUpperCase()}.`);

      const first = [find(runUrl), find(commitUrl)];
      const again = [find(`${runUrl}/job/85000000001`), find("https://github.com/Octocat/Hello-World/actions/runs/30433642/"), ...matches.map(t => find(t.url)),
        find(`https://github.com/Octocat/Hello-World/commit/${sha.toUpperCase()}`)];

      expect(again.map(t => first.includes(t))).toEqual([true, true, true, true]);
      await Wait.until(() => expect([asked("git-github.readRun").length, asked("git-github.readCommit").length]).toEqual([1, 1]));
    });

    it("turns a run or a commit GitHub can't show into a plain link, and one whose read fails or doesn't parse into a plain link with a log line", async () => {
      context.answerModule("git-github.readRun", t => {
        const id = HostActivityReference.fromJson(t).id;
        if (id === "1")
          return null;
        if (id === "2")
          throw new Error("GitHub answered 502.");
        return { name: "No more than a name" };
      }).answerModule("git-github.readCommit", () => null);

      const items = ["1", "2", "3"].map(t => find(`https://github.com/octocat/hello-world/actions/runs/${t}`)).concat(find(commitUrl));

      await Wait.until(() => expect(items.map(t => t())).toEqual([null, null, null, null]));
      expect(context.lines.map(t => /^Reading a GitHub reference failed, so it shows as a plain link: \w+$/.test(t))).toEqual([true, true]);
    });
  });

  it("reads an item once for every link and message that names it, as an issue's address or a pull request's, in any case", async () => {
    const first = find(urlOf(5));
    const again = [find(urlOf(5, "pull")), find("https://github.com/Octocat/Hello-World/issues/5/"), find(`${urlOf(5)}#issuecomment-1`)];

    await Wait.until(() => expect(reads()).toEqual([5]));
    expect(again.map(t => t === first)).toEqual([true, true, true]);
  });

  it("finds owner/repo#N in a reply's text, and no bare #N, and reads it once with the item's address", async () => {
    const matches = GitHubReferenceSource.of(context)?.findText("octocat/hello-world#5 and #6") ?? [];
    const first = find(urlOf(5, "pull"));

    expect(matches.map(t => [t.start, t.length, t.url])).toEqual([[0, 21, urlOf(5)]]);
    expect(matches.map(t => find(t.url) === first)).toEqual([true]);
    await Wait.until(() => expect(reads()).toEqual([5]));
  });

  it("reads a chat folder's GitHub repository once, and finds a bare #N as that repository's item through the repository's reader", async () => {
    context.answerModule(statusMethod, () => statusOf(gitHubRemote));
    const home = source().homeOf("/work/teamrun");
    const before = home();
    await Wait.until(() => expect(home()).toEqual(new GitHubHome("noldova-com/teamrun")));
    const reader = source().readerFor(home());

    expect([before, source().homeOf("/work/teamrun") === home, source().readerFor(new GitHubHome("noldova-com/teamrun")) === reader, source().readerFor(null) === source()])
      .toEqual([null, true, true, true]);
    expect(reader.findText?.("Fixed in #12, see octocat/hello-world#5.").map(t => t.url)).toEqual([
      "https://github.com/noldova-com/teamrun/issues/12", urlOf(5)
    ]);
    expect(reader.find(urlOf(5), "#5") === find(urlOf(5))).toBe(true);
    expect(statusReads()).toEqual([{ folder: "/work/teamrun" }]);
  });

  it("tells a folder's repository as unknown until its first read ends, then as read, with none known for a remote that isn't GitHub's", async () => {
    const answers: DeferredResponse[] = [];
    context.answerModule(statusMethod, () => {
      const answer = new DeferredResponse();
      answers.push(answer);
      return answer.promise;
    });
    const before = [source().knownHomeOf("/work/teamrun"), source().knownHomeOf("/work/plain")];

    answers[0]?.resolve(statusOf(gitHubRemote));
    answers[1]?.resolve(statusOf(null));

    await Wait.until(() => expect([source().knownHomeOf("/work/teamrun"), source().knownHomeOf("/work/plain")]).toEqual([new GitHubHome("noldova-com/teamrun"), null]));
    expect([before, source().homeOf("/work/teamrun")(), statusReads().length]).toEqual([[undefined, undefined], new GitHubHome("noldova-com/teamrun"), 2]);
  });

  it("knows no repository for a chat without a folder, a folder Git can't read or isn't running for, or a remote that isn't GitHub's, so a bare #N stays text", async () => {
    context.answerModule(statusMethod, t => {
      const folder = GitFolderParams.fromJson(t).folder;
      if (folder === "/work/gone")
        return Promise.reject(new Error("The Git module isn't running."));
      if (folder === "/work/plain")
        return statusOf(null);
      if (folder === "/work/broken")
        return { branch: 1 };
      return statusOf(folder === "/work/gitlab" ? new GitRemote("origin", "gitlab.com", "noldova-com/teamrun", RemoteTransport.Https) : gitHubRemote);
    });
    const homes = [null, "relative/teamrun", "/work/gone", "/work/plain", "/work/broken", "/work/gitlab", "/work/teamrun"].map(t => source().homeOf(t));

    await Wait.until(() => expect(homes.at(-1)?.()).toEqual(new GitHubHome("noldova-com/teamrun")));
    expect([homes.map(t => t()), statusReads().length]).toEqual([[null, null, null, null, null, null, new GitHubHome("noldova-com/teamrun")], 5]);
    expect(source().readerFor(null).findText?.("Fixed in #12.")).toEqual([]);
  });

  it("forgets every chat's repository while Git is off and reads each again when it is back", async () => {
    let path = "noldova-com/teamrun";
    context.answerModule(statusMethod, () => statusOf(new GitRemote("origin", "github.com", path, RemoteTransport.Https)));
    const home = source().homeOf("/work/teamrun");
    await Wait.until(() => expect(home()).toEqual(new GitHubHome("noldova-com/teamrun")));

    context.changeDependency("git", false);
    const off = home();
    path = "noldova-com/teamrun-next";
    context.changeDependency("git", true);

    await Wait.until(() => expect(home()).toEqual(new GitHubHome("noldova-com/teamrun-next")));
    expect([off, statusReads().length]).toEqual([null, 2]);
  });

  it("keeps a chat's repository unknown when Git goes off while its folder's read is unanswered, and a later read still lands", async () => {
    const answers: DeferredResponse[] = [];
    context.answerModule(statusMethod, () => {
      const answer = new DeferredResponse();
      answers.push(answer);
      return answer.promise;
    });
    const home = source().homeOf("/work/teamrun");
    context.changeDependency("git", false);
    const later = source().homeOf("/work/later");

    answers[0]?.resolve(statusOf(gitHubRemote));
    answers[1]?.resolve(statusOf(new GitRemote("origin", "github.com", "octocat/hello-world", RemoteTransport.Https)));

    await Wait.until(() => expect(later()).toEqual(new GitHubHome("octocat/hello-world")));
    expect(home()).toBeNull();
  });

  it("keeps the newer read's repository when Git goes off and on while the folder's first read is unanswered, and that read answers first", async () => {
    const answers: DeferredResponse[] = [];
    context.answerModule(statusMethod, () => {
      const answer = new DeferredResponse();
      answers.push(answer);
      return answer.promise;
    });
    const home = source().homeOf("/work/teamrun");
    context.changeDependency("git", false);
    context.changeDependency("git", true);

    answers[0]?.resolve(statusOf(new GitRemote("origin", "github.com", "octocat/old", RemoteTransport.Https)));
    answers[1]?.resolve(statusOf(gitHubRemote));

    await Wait.until(() => expect(home()).toEqual(new GitHubHome("noldova-com/teamrun")));
    expect(statusReads()).toEqual([{ folder: "/work/teamrun" }, { folder: "/work/teamrun" }]);
  });

  it("reads a chat's folder again when the chat opens again, once its earlier read has answered, so a remote added since links a bare #N", async () => {
    const answers: DeferredResponse[] = [];
    context.answerModule(statusMethod, () => {
      const answer = new DeferredResponse();
      answers.push(answer);
      return answer.promise;
    });
    source().readHomeAgain(null);
    source().readHomeAgain("/work/teamrun");
    const home = source().homeOf("/work/teamrun");
    source().readHomeAgain("/work/teamrun");
    const other = source().homeOf("/work/other");
    answers[0]?.resolve(statusOf(null));
    answers[1]?.resolve(statusOf(new GitRemote("origin", "github.com", "octocat/hello-world", RemoteTransport.Https)));
    await Wait.until(() => expect(other()).toEqual(new GitHubHome("octocat/hello-world")));
    const before = home();

    source().readHomeAgain("/work/teamrun");
    answers[2]?.resolve(statusOf(gitHubRemote));

    await Wait.until(() => expect(home()).toEqual(new GitHubHome("noldova-com/teamrun")));
    expect([before, statusReads()]).toEqual([null, [{ folder: "/work/teamrun" }, { folder: "/work/other" }, { folder: "/work/teamrun" }]]);
  });

  describe("on a GitHub Enterprise server", () => {
    const server = "ghe.example.com";
    const serverUrl = (number: number): string => `https://ghe.example.com/example-owner/example-repository/issues/${number}`;
    const accounts = (...signIns: readonly HostSignIn[]): HostAccountList =>
      new HostAccountList([new HostAccountEntry(1, HostSignIn.fromJson(signedIn)), ...signIns.map((t, i) => new HostAccountEntry(i + 2, t, server))]);
    const enterpriseSignedIn = HostSignIn.signedIn(new HostAccount("kim", null, null, ["repo"]));

    it("reads a link to a server an account is signed in to as that server's reference, and leaves a server no account is on a plain link", async () => {
      source().followAccounts(accounts(enterpriseSignedIn));
      const item = find(serverUrl(3));

      await Wait.until(() => expect(reads()).toEqual([3]));
      expect([context.requests.find(t => t.method === readMethod)?.parameters, shown(item), find("https://other.example.org/example-owner/example-repository/issues/4")()])
        .toEqual([{ host: "git-github", owner: "example-owner", repository: "example-repository", number: 3, place: server },
          ["example-owner/example-repository#3", null, null], null]);
      held.get(3)?.resolve(itemOf(3));
      await Wait.until(() => expect(shown(item)).toEqual(["octocat/hello-world#3", "Open", "Fix the greeting"]));
    });

    it("shows a link drawn before the account list arrives once it names an account signed in to that server, and reads it then", async () => {
      const item = find(serverUrl(3));
      const before = [item(), reads()];

      source().followAccounts(accounts(enterpriseSignedIn));
      await Wait.until(() => expect(reads()).toEqual([3]));
      const pending = shown(item);
      held.get(3)?.resolve(itemOf(3));

      await Wait.until(() => expect(shown(item)).toEqual(["octocat/hello-world#3", "Open", "Fix the greeting"]));
      expect([before, pending, find(serverUrl(3)) === item]).toEqual([[null, []], ["example-owner/example-repository#3", null, null], true]);
    });

    it("reads a server's links once an account there signs in, keeps them while a sign-in waits, and turns them plain when it signs out", async () => {
      source().followAccounts(accounts(HostSignIn.signedOut()));
      const item = find(serverUrl(3));
      const gitHub = find(urlOf(1));
      await Wait.until(() => expect(reads()).toEqual([1]));
      held.get(1)?.resolve(itemOf(1));
      const before = item();

      source().followAccounts(accounts(enterpriseSignedIn));
      await Wait.until(() => expect(reads()).toEqual([1, 3]));
      held.get(3)?.resolve(itemOf(3));
      await Wait.until(() => expect(shown(item)).toEqual(["octocat/hello-world#3", "Open", "Fix the greeting"]));
      source().followAccounts(accounts(HostSignIn.waiting(new DeviceCode("WDJB-MJHT", "https://ghe.example.com/login/device", Date.parse("2026-11-07T10:00:00.000Z")))));
      const whileWaiting = shown(item);
      source().followAccounts(accounts(HostSignIn.signedOut()));

      expect([before, whileWaiting, item(), shown(gitHub), reads()]).toEqual([null, ["octocat/hello-world#3", "Open", "Fix the greeting"], null,
        ["octocat/hello-world#1", "Open", "Fix the greeting"], [1, 3]]);
    });

    it("reads an Enterprise folder's repository again once an account is on its server, so a bare #N links to that server's item", async () => {
      context.answerModule(statusMethod, () => statusOf(new GitRemote("origin", "GHE.example.com", "example-owner/example-repository", RemoteTransport.Https)));
      const home = source().homeOf("/work/enterprise");
      await Wait.until(() => expect(statusReads().length).toBe(1));
      const before = home();

      source().followAccounts(accounts(HostSignIn.signedOut()));
      await Wait.until(() => expect(home()).toEqual(new GitHubHome("example-owner/example-repository", server)));
      source().followAccounts(accounts(HostSignIn.signedOut()));

      expect([before, source().readerFor(home()).findText?.("Fixed in #7.").map(t => t.url), statusReads().length])
        .toEqual([null, [serverUrl(7)], 2]);
    });
  });

  it("reads every remembered item again when the person signs in, keeping a shown item while it reads and showing a plain one as read", async () => {
    const plain = find(urlOf(1));
    const filled = find(urlOf(2));
    await Wait.until(() => expect(reads()).toEqual([1, 2]));
    held.get(1)?.resolve(null);
    held.get(2)?.resolve(itemOf(2));
    await Wait.until(() => expect([shown(plain), shown(filled)]).toEqual([null, ["octocat/hello-world#2", "Open", "Fix the greeting"]]));

    context.emitModule(signInEvent, signedIn);

    expect([shown(plain), shown(filled)]).toEqual([["octocat/hello-world#1", null, null], ["octocat/hello-world#2", "Open", "Fix the greeting"]]);
    await Wait.until(() => expect(reads()).toEqual([1, 2, 1, 2]));
    held.get(1)?.resolve(itemOf(1, "Add a README"));
    held.get(2)?.resolve(itemOf(2, "Fix the greeting again"));
    await Wait.until(() => expect([shown(plain), shown(filled)]).toEqual([["octocat/hello-world#1", "Open", "Add a README"],
      ["octocat/hello-world#2", "Open", "Fix the greeting again"]]));
  });

  it("turns every chip into a plain link when the person signs out, and drops the reads under way, answered or failed, without a log", async () => {
    const shows = vi.spyOn(GitHubReferenceRead.prototype, "show");
    const fails = vi.spyOn(GitHubReferenceRead.prototype, "fail");
    onTestFinished(() => {
      shows.mockRestore();
      fails.mockRestore();
    });
    const items = [1, 2, 3, 4].map(t => find(urlOf(t)));
    const waitingRead = find(urlOf(5));
    await Wait.until(() => expect(reads()).toEqual([1, 2, 3, 4]));

    context.emitModule(signInEvent, signedOut);

    expect([...items, waitingRead].map(t => t())).toEqual([null, null, null, null, null]);
    const later = [6, 7].map(t => find(urlOf(t)));
    held.get(1)?.resolve(itemOf(1));
    held.get(2)?.reject(new Error("GitHub answered 401."));
    await Wait.until(() => expect([shows.mock.calls.length, fails.mock.calls.length]).toEqual([1, 1]));
    expect([[...items, ...later].map(t => t()), reads(), context.lines]).toEqual([[null, null, null, null, null, null], [1, 2, 3, 4], []]);

    context.emitModule(signInEvent, signedIn);

    await Wait.until(() => expect(reads()).toEqual([1, 2, 3, 4, 1, 2]));
    expect(context.lines).toEqual([]);
  });

  it("changes nothing while a sign-in waits for its code", async () => {
    const item = find(urlOf(1));
    await Wait.until(() => expect(reads()).toEqual([1]));
    held.get(1)?.resolve(itemOf(1));
    await Wait.until(() => expect(shown(item)).toEqual(["octocat/hello-world#1", "Open", "Fix the greeting"]));

    context.emitModule(signInEvent, waiting);

    expect([shown(item), reads()]).toEqual([["octocat/hello-world#1", "Open", "Fix the greeting"], [1]]);
  });

  it("turns every chip plain when the GitHub module stops, reads them again when it starts, and ignores other modules", async () => {
    const item = find(urlOf(1));
    await Wait.until(() => expect(reads()).toEqual([1]));
    held.get(1)?.resolve(itemOf(1));
    await Wait.until(() => expect(shown(item)?.[1]).toBe("Open"));

    context.changeDependency("computer-use", false);
    const kept = shown(item);
    context.changeDependency("git-github", false);
    const stopped = item();
    context.changeDependency("git-github", true);

    expect([kept, stopped]).toEqual([["octocat/hello-world#1", "Open", "Fix the greeting"], null]);
    await Wait.until(() => expect([shown(item), reads(), context.methods.filter(t => t === signInMethod)]).toEqual([["octocat/hello-world#1", null, null], [1, 1],
      [signInMethod, signInMethod]]));
    held.get(1)?.resolve(itemOf(1));
    await Wait.until(() => expect(shown(item)?.[1]).toBe("Open"));
  });

  it("reads the sign-in when it starts, and while no one is signed in shows every GitHub link plain and asks GitHub nothing about it", async () => {
    GitHubReferenceSource.release(context);
    const signIn = new DeferredResponse();
    context = new ReferenceContext().answerModule(readMethod, () => itemOf(1)).answerModule(signInMethod, () => signIn.promise);
    GitHubReferenceSource.register(context);
    const before = find(urlOf(1));

    signIn.resolve(signedOut);
    await signIn.promise;
    const after = find(urlOf(2));

    expect([before(), after(), context.methods]).toEqual([null, null, [signInMethod]]);
    context.emitModule(signInEvent, signedIn);
    await Wait.until(() => expect([shown(before)?.[1], shown(after)?.[1]]).toEqual(["Open", "Open"]));
  });

  it("treats a failed or unreadable sign-in as signed out, and reads items once GitHub's module starts again and says someone is signed in", async () => {
    for (const failed of [(): Promise<JsonValue> => Promise.reject(new Error("The GitHub module isn't running.")), (): JsonValue => ({ state: 7 })]) {
      GitHubReferenceSource.release(context);
      const answers = [failed, (): JsonValue => signedIn];
      context = new ReferenceContext().answerModule(readMethod, () => itemOf(1)).answerModule(signInMethod, () => (answers.shift() ?? failed)());
      GitHubReferenceSource.register(context);
      const item = find(urlOf(1));

      context.changeDependency("git-github", true);

      expect([item(), reads()]).toEqual([null, []]);
      await Wait.until(() => expect(shown(item)?.[1]).toBe("Open"));
      expect([context.methods.filter(t => t === signInMethod).length, reads(), context.lines]).toEqual([2, [1], []]);
    }
  });

  it("reads at most four items at a time and starts the next as each read ends", async () => {
    const items = [1, 2, 3, 4, 5, 6].map(t => find(urlOf(t)));

    await Wait.until(() => expect(reads()).toEqual([1, 2, 3, 4]));
    expect(items.map(t => shown(t)?.[0])).toEqual([1, 2, 3, 4, 5, 6].map(t => `octocat/hello-world#${t}`));
    held.get(2)?.resolve(null);
    await Wait.until(() => expect(reads()).toEqual([1, 2, 3, 4, 5]));
    held.get(1)?.resolve(itemOf(1));
    await Wait.until(() => expect(reads()).toEqual([1, 2, 3, 4, 5, 6]));
  });

  it("remembers the 500 items named last, so an item named again stays, and the one named longest ago is read again", async () => {
    context.answerModule(readMethod, () => null);
    const notices = new NoticeSource();
    onTestFinished(GitHostEvents.provide(new ReferenceContext(), notices));
    const first = find(urlOf(1));
    for (let number = 2; number <= 500; number++)
      find(urlOf(number));
    await Wait.until(() => expect(reads()).toHaveLength(500));

    const kept = find(urlOf(1));
    find(urlOf(501));
    await Wait.until(() => expect(reads()).toHaveLength(501));
    const keptAgain = find(urlOf(1));
    find(urlOf(2));

    await Wait.until(() => expect(reads()).toHaveLength(502));
    expect([kept === first, keptAgain === first, reads().at(-1)]).toEqual([true, true, 2]);
    expect(notices.watched).toHaveLength(100);
  });

  it("follows the 100 items named last, and reads one named again after it was left, once, if it can still change", async () => {
    context.answerModule(readMethod, t => numberOf(t) === 2 ? mergedOf(2) : itemOf(numberOf(t)));
    const notices = new NoticeSource();
    onTestFinished(GitHostEvents.provide(new ReferenceContext(), notices));
    notices.isCovering = true;
    for (let number = 1; number <= 102; number++)
      find(urlOf(number));
    await Wait.until(() => expect(reads()).toHaveLength(102));
    const noticeOf = (number: number): HostEventKey => new HostEventKey("github.com", "octocat/hello-world", HostEventKind.Issue, null, null, null, number);

    notices.notice(noticeOf(1));
    notices.notice(noticeOf(102));
    await Wait.until(() => expect(reads().slice(102)).toEqual([102]));
    for (const number of [2, 1, 1, 102])
      find(urlOf(number));
    await Wait.until(() => expect(reads().slice(103)).toEqual([1]));

    expect(notices.watched).toHaveLength(100);
  });

  it("leaves an item it forgets, also one among commits, which nothing follows", async () => {
    context.answerModule(readMethod, () => null).answerModule("git-github.readCommit", () => null);
    const notices = new NoticeSource();
    onTestFinished(GitHostEvents.provide(new ReferenceContext(), notices));
    find(urlOf(1));
    const before: number = notices.watched.length;
    for (let number = 0; number < 500; number++)
      find(`https://github.com/octocat/hello-world/commit/${number.toString(16).padStart(40, "0")}`);

    expect([before, notices.watched.length]).toEqual([1, 0]);
    await Wait.until(() => expect(context.methods.filter(t => t === "git-github.readCommit")).toHaveLength(500));
  });

  it("stops following GitHub and turns its chips plain when released, and has no source for a context it doesn't know", async () => {
    const item = find(urlOf(1));
    await Wait.until(() => expect(reads()).toEqual([1]));
    expect([context.heardEvents, context.dependencyListeners]).toEqual([[signInEvent], 1]);

    GitHubReferenceSource.release(context);

    expect([item(), context.heardEvents, context.dependencyListeners, GitHubReferenceSource.of(context)]).toEqual([null, [], 0, null]);
    expect(GitHubReferenceSource.of(new ReferenceContext())).toBeNull();
  });

  describe("when host events tell of a change", () => {
    const path: string = "octocat/hello-world";
    const runMethod: string = "git-github.readRun";
    const commitMethod: string = "git-github.readCommit";
    const closedOf = (number: number): JsonValue => new HostItem(new HostReference("git-github", "octocat", "hello-world", number), ReferenceKind.Issue,
      ReferenceState.ClosedDone, "Fix the greeting", urlOf(number), null, Date.parse("2026-11-01T09:30:00.000Z"), Date.parse("2026-11-02T09:30:00.000Z"), 2, null).toJson();
    const noticeOf = (kind: HostEventKind, pullRequest: number | null, run: string | null, issue: number | null): HostEventKey =>
      new HostEventKey("github.com", path, kind, pullRequest, null, run, issue);
    let notices: NoticeSource;
    let withdraw: () => void;

    beforeEach(() => {
      notices = new NoticeSource();
      withdraw = GitHostEvents.provide(new ReferenceContext(), notices);
    });

    afterEach(() => {
      withdraw();
    });

    it("reads the pull request, issue or run a notice names again, and no other, keeping what a chip shows while it reads and when that read fails", async () => {
      context.answerModule(readMethod, t => itemOf(numberOf(t), `Read ${reads().filter(n => n === numberOf(t)).length}`)).answerModule(runMethod, () => null);
      const items = [1, 2, 3].map(t => find(urlOf(t)));
      find(`https://github.com/${path}/actions/runs/77`);
      await Wait.until(() => expect([...items.map(t => shown(t)?.[2]), context.methods.filter(t => t === runMethod).length]).toEqual(["Read 1", "Read 1", "Read 1", 1]));

      for (const notice of [noticeOf(HostEventKind.PullRequest, 1, null, null), noticeOf(HostEventKind.Issue, null, null, 2), noticeOf(HostEventKind.Run, null, "77", null),
        noticeOf(HostEventKind.Run, null, "78", null), noticeOf(HostEventKind.Checks, null, null, null)])
        notices.notice(notice);
      await Wait.until(() => expect([...items.map(t => shown(t)?.[2]), context.methods.filter(t => t === runMethod).length]).toEqual(["Read 2", "Read 2", "Read 1", 2]));
      context.answerModule(readMethod, () => Promise.reject(new Error("GitHub answered 502.")));
      notices.notice(noticeOf(HostEventKind.Reviews, 1, null, null));
      await Wait.until(() => expect(context.lines).toHaveLength(1));

      expect(items.map(t => shown(t)?.[2])).toEqual(["Read 2", "Read 2", "Read 1"]);
    });

    it("reads all but merged items each time the coverage begins, since a closed one can open again, a merged one when a notice names it, and follows no commit or server", async () => {
      context.answerModule(readMethod, t => [mergedOf(1), closedOf(2)][numberOf(t) - 1] ?? itemOf(numberOf(t))).answerModule(commitMethod, () => null);
      const items = [1, 2, 3].map(t => find(urlOf(t)));
      find(`https://github.com/${path}/commit/6dcb09b5b57875f334f61aebed695e2e4193db5e`);
      find("https://ghe.example.com/octocat/hello-world/issues/9");
      await Wait.until(() => expect(items.map(t => shown(t)?.[1])).toEqual(["Merged", "Closed", "Open"]));

      const watched = notices.watched;
      context.answerModule(readMethod, t => numberOf(t) === 1 ? mergedOf(1) : itemOf(numberOf(t)));
      notices.cover(path);
      await Wait.until(() => expect(items.map(t => shown(t)?.[1])).toEqual(["Merged", "Open", "Open"]));
      await Wait.until(() => expect(reads()).toEqual([1, 2, 3, 2, 3]));
      notices.notice(noticeOf(HostEventKind.PullRequest, 1, null, null));
      await Wait.until(() => expect(reads()).toEqual([1, 2, 3, 2, 3, 1]));

      expect(watched).toEqual([path, path, path]);
    });

    it("reads nothing again while signed out, puts an item that already waits for its turn in line once, and follows nothing once released", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      for (let number = 1; number <= 5; number++)
        find(urlOf(number));
      await vi.advanceTimersByTimeAsync(0);

      notices.notice(noticeOf(HostEventKind.Issue, null, null, 5));
      await vi.advanceTimersByTimeAsync(1_000);
      for (let number = 1; number <= 4; number++)
        held.get(number)?.resolve(itemOf(number));
      await vi.advanceTimersByTimeAsync(0);
      const whileWaiting: readonly number[] = reads();
      context.emitModule(signInEvent, signedOut);
      notices.notice(noticeOf(HostEventKind.Issue, null, null, 1));
      await vi.advanceTimersByTimeAsync(1_000);
      GitHubReferenceSource.release(context);

      expect([whileWaiting, reads(), notices.watched]).toEqual([[1, 2, 3, 4, 5], [1, 2, 3, 4, 5], []]);
    });
  });
});
