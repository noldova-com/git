/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, signal } from "@angular/core";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { FailureCode } from "@noldova/desktop.protocol";
import { RuntimeRequestException } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { DeviceCode, HostAccount, HostAccountEntry, HostAccountList, HostAvatar, HostChanges, HostItem, HostItemList, HostPerson, HostPullRequestFiles, HostReference, HostSignIn, HostWorkItem, HostWorkItemType,
  ReferenceKind, ReferenceState, WorkItemCategory, WorkItemQuery } from "@noldova/git.hosting.protocol";
import { DiffScope, DiffScopeKind, DiffTotals, GitDiffParams, GitFolderParams, GitRemote, GitStatus, RemoteTransport } from "@noldova/git.protocol";
import { GitChipsInView, GitFolder } from "@noldova/git.window";
import { LinkReferenceDiff, type LinkReference } from "@noldova/ui.components.angular";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { AzureDevOpsReferenceRead } from "../../../src/app/models/azure-devops-reference-read.ts";
import { AzureDevOpsReferenceSource } from "../../../src/app/services/azure-devops-reference-source.ts";
import { DeferredResponse } from "../../fixtures/deferred-response.fixture.ts";
import { PartReadError } from "../../fixtures/part-read-error.fixture.ts";
import { ReferenceContext } from "../../fixtures/reference-context.fixture.ts";
import { Wait } from "../../fixtures/wait.fixture.ts";

describe("AzureDevOpsReferenceSource", () => {
  const readMethod = "git-azure-devops.readWorkItem";
  const referenceMethod = "git-azure-devops.readReference";
  const avatarMethod = "git-azure-devops.readPersonAvatar";
  const signInEvent = "git-azure-devops.signInChanged";
  const signInMethod = "git-azure-devops.readSignIn";
  const accountsOf = (...organizations: readonly (string | null)[]): HostAccountList => new HostAccountList(organizations.map((t, i) => new HostAccountEntry(i + 1,
    Object.isNull(t) ? HostSignIn.signedOut() : HostSignIn.fromJson(signedIn), Object.isNull(t) ? null : `dev.azure.com/${t}`)));
  const statusMethod = "git.status";
  const repository = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
  const pullRequestUrl = `https://dev.azure.com/fabrikam/web/_git/${repository}/pullrequest/7`;
  const statusOf = (remote: GitRemote | null): JsonValue => new GitStatus("main", null, null, [], false, "f1", null, remote).toJson();
  const azureRemote = new GitRemote("origin", "dev.azure.com", "fabrikam/web/_git/site", RemoteTransport.Https);
  const statusReads = (): readonly JsonValue[] => context.requests.filter(t => t.method === statusMethod).map(t => t.parameters);
  const urlOf = (id: number, organization: string = "fabrikam"): string => `https://dev.azure.com/${organization}/web/_workitems/edit/${id}`;
  const itemOf = (id: number, title: string = "The greeting is cut short"): JsonValue =>
    new HostWorkItem("git-azure-devops", "fabrikam", "web", id, new HostWorkItemType("Bug", "CC293D", "icon_insect"), title, "Active", WorkItemCategory.InProgress,
      urlOf(id), null, null, null, null).toJson();
  const pullRequest = new HostItem(new HostReference("git-azure-devops", "fabrikam", repository, 7), ReferenceKind.PullRequest, ReferenceState.Open, "Fix the greeting",
    "https://dev.azure.com/fabrikam/web/_git/site/pullrequest/7", new HostPerson("octocat@example.com", null, null), Date.parse("2026-11-01T09:30:00.000Z"), null, 0,
    HostChanges.uncounted("feature/greeting", "main", "0123456789abcdef0123456789abcdef01234567")).toJson();
  const idOf = (parameters: JsonValue): number => WorkItemQuery.fromJson(parameters).id;
  const signedIn = HostSignIn.signedIn(new HostAccount("monalisa@example.com", "Mona Lisa", null, [])).toJson();
  const signedOut = HostSignIn.signedOut().toJson();
  const waiting = HostSignIn.waiting(new DeviceCode("WDJB-MJHT", "https://example.com/device", Date.parse("2026-11-07T10:00:00.000Z"))).toJson();
  let context: ReferenceContext;
  let source: AzureDevOpsReferenceSource;
  let held: Map<number, DeferredResponse>;

  const shown = (item: Signal<LinkReference | null>): readonly (string | null)[] | null => {
    const value = item();
    return Object.isNull(value) ? null : [value.reference, value.state?.label ?? null, value.title];
  };
  const reads = (): readonly number[] => context.requests.filter(t => t.method === readMethod).map(t => idOf(t.parameters));
  const find = (url: string): Signal<LinkReference | null> => {
    const item = source.find(url);
    if (Object.isNull(item))
      throw new PartReadError(`${url} isn't an Azure DevOps item.`);
    return item;
  };
  const start = (made: ReferenceContext): void => {
    context = made;
    source = AzureDevOpsReferenceSource.register(made);
  };

  beforeEach(() => {
    held = new Map();
    start(new ReferenceContext().answerModule(readMethod, t => {
      const response = new DeferredResponse();
      held.set(idOf(t), response);
      return response.promise;
    }).answerModule(signInMethod, () => signedIn));
    context.emitModule(signInEvent, signedIn);
  });

  afterEach(() => {
    AzureDevOpsReferenceSource.release(context);
  });

  it("shows a work item as its id with no state while Azure DevOps reads it, then as the item, asking by the organization and id", async () => {
    const item = find(urlOf(1));

    expect(shown(item)).toEqual(["Work item 1", null, null]);
    await Wait.until(() => expect(reads()).toEqual([1]));
    expect(context.requests.find(t => t.method === readMethod)?.parameters).toEqual({ host: "git-azure-devops", organization: "fabrikam", id: 1 });

    held.get(1)?.resolve(itemOf(1));

    await Wait.until(() => expect(shown(item)).toEqual(["Bug 1", "Bug", "The greeting is cut short"]));
  });

  it("reads a pull request whose link names its repository's id by its reference, and shows it, or a plain link when Azure DevOps has none", async () => {
    const answers = [pullRequest, null];
    context.answerModule(referenceMethod, () => answers.shift() ?? null);

    const item = find(pullRequestUrl);
    await Wait.until(() => expect(shown(item)).toEqual(["!7", "Active", "Fix the greeting"]));
    const gone = find(`https://dev.azure.com/fabrikam/web/_git/${repository}/pullrequest/8`);

    await Wait.until(() => expect(context.requests.filter(t => t.method === referenceMethod)).toHaveLength(2));
    await Wait.until(() => expect(gone()).toBeNull());
    expect(context.requests.find(t => t.method === referenceMethod)?.parameters).toEqual({ host: "git-azure-devops", owner: "fabrikam", repository, number: 7 });
  });

  it("counts a pull request's lines and files with local Git at its latest push when the open repository is its own, keeping Azure DevOps' counts when it isn't, "
    + "for another repository, without counts, when the push has no common commit, or when a read fails, which it logs, and failing the read on another failure",
  async () => {
    const counted = (number: number): JsonValue => ({ ...HostItem.fromJson(pullRequest).toJson(),
      kind: number === 5 ? ReferenceKind.Issue : ReferenceKind.PullRequest,
      url: `https://dev.azure.com/fabrikam/web/_git/${number === 4 ? "other" : "site"}/pullrequest/${String(number)}`,
      changes: number === 5 ? null : new HostChanges(717914 + number, 13074, 2390, "feature/greeting", "main", "0123456789abcdef0123456789abcdef01234567").toJson() });
    const source = "9fceb02d0ae598e95dc970b74767f19372d61af8";
    const common = "7638417db6d59f3c431d3e1f261cc637155684cd";
    const files: JsonValue[] = [new HostPullRequestFiles(source, common, [], false).toJson(), new HostPullRequestFiles(source, null, [], false).toJson(),
      new HostPullRequestFiles(source, common, [], false).toJson(), new HostPullRequestFiles(source, common, [], false).toJson()];
    const totals: (() => JsonValue)[] = [() => new DiffTotals(2391, 14214, 13074).toJson(), () => {
      throw new RuntimeRequestException(FailureCode.Disconnected, "The runtime is gone.");
    }, () => {
      throw new RangeError("Unexpected.");
    }];
    onTestFinished(GitFolder.provide(new FakeWindowPartContext(), signal("/work/site")));
    context.answerModule(referenceMethod, t => counted(HostReference.fromJson(t).number))
      .answerModule(statusMethod, () => statusOf(azureRemote))
      .answerModule("git-azure-devops.readPullRequestChanges", () => files.shift() ?? null)
      .answerModule("git.diffTotals", () => totals.shift()?.() ?? null);
    const diffOf = (number: number): Promise<LinkReferenceDiff | null> => {
      const item = find(`https://dev.azure.com/fabrikam/web/_git/${repository}/pullrequest/${String(number)}`);
      return Wait.until(() => {
        const value = item();
        expect(value?.title).toBe("Fix the greeting");
        return value?.diff ?? null;
      });
    };

    const local = await diffOf(1);
    const uncommon = await diffOf(2);
    const failed = await diffOf(3);
    const elsewhere = await diffOf(4);
    const unchanged = await diffOf(5);
    const broken = find(`https://dev.azure.com/fabrikam/web/_git/${repository}/pullrequest/6`);
    await Wait.until(() => expect(context.lines.some(t => t.endsWith("plain link: RangeError"))).toBe(true));

    expect([local, uncommon, failed, elsewhere, unchanged, broken()]).toEqual([new LinkReferenceDiff(14214, 13074, 2391), new LinkReferenceDiff(717916, 13074, 2390),
      new LinkReferenceDiff(717917, 13074, 2390), new LinkReferenceDiff(717918, 13074, 2390), null, null]);
    expect(context.requests.find(t => t.method === "git.diffTotals")?.parameters)
      .toEqual(new GitDiffParams("/work/site", new DiffScope(DiffScopeKind.Range, common, source)).toJson());
    expect(context.lines.filter(t => t.includes("git.diffTotals"))).toHaveLength(1);
  });

  it("shows a pull request's author and a work item's assignee with their picture in the organization, none when it can't be read, and reads none for a group", async () => {
    const avatar = "data:image/png;base64,iVBORw0KGgo=";
    const asked: JsonValue[] = [];
    const assigned = (id: number, login: string): JsonValue => new HostWorkItem("git-azure-devops", "fabrikam", "web", id, new HostWorkItemType("Bug", "CC293D", "icon_insect"),
      "The greeting is cut short", "Active", WorkItemCategory.InProgress, urlOf(id), new HostPerson(login, null, null), null, null, null).toJson();
    const answers = [assigned(2, "[web]\\Web Team"), assigned(3, "monalisa@example.com")];
    context.answerModule(referenceMethod, () => pullRequest).answerModule(readMethod, () => answers.shift() ?? null).answerModule(avatarMethod, t => {
      asked.push(t);
      if (asked.length > 1)
        throw new Error("No picture.");
      return new HostAvatar(avatar).toJson();
    });

    const item = find(pullRequestUrl);
    await Wait.until(() => expect(item()?.author?.image).toBe(avatar));
    const group = find(urlOf(2));
    await Wait.until(() => expect(group()?.author?.name).toBe("Web Team"));
    const person = find(urlOf(3));
    await Wait.until(() => expect(person()?.author?.name).toBe("monalisa@example.com"));

    expect([group()?.author?.image, person()?.author?.image, asked]).toEqual([null, null, [{ host: "dev.azure.com", path: "fabrikam", login: "octocat@example.com" },
      { host: "dev.azure.com", path: "fabrikam", login: "monalisa@example.com" }]]);
  });

  it("knows no link but an Azure DevOps work item's or a pull request's by repository id, and asks Azure DevOps nothing about the others", () => {
    expect(["https://example.com/fabrikam/web/_workitems/edit/1", "https://dev.azure.com/fabrikam/web/_git/site/pullrequest/7", "https://dev.azure.com/fabrikam/web",
      "chat://c1", "docs/readme.md"].map(t => source.find(t))).toEqual([null, null, null, null, null]);
    expect(context.methods).toEqual([signInMethod]);
  });

  it("turns the reference into a plain link when no one is signed in to Azure DevOps or the item isn't there, and asks no one to sign in", async () => {
    const item = find(urlOf(1));
    await Wait.until(() => expect(reads()).toEqual([1]));

    held.get(1)?.resolve(null);

    await Wait.until(() => expect(item()).toBeNull());
    expect(context.methods).toEqual([signInMethod, readMethod]);
    expect(context.lines).toEqual([]);
  });

  it("turns the reference into a plain link when the read fails, the runtime is gone, the answer doesn't parse or the module doesn't answer, and logs each once", async () => {
    context.answerModule(readMethod, t => {
      const id = idOf(t);
      if (id === 1)
        throw new Error("Azure DevOps answered 502.");
      if (id === 2)
        throw new RuntimeRequestException(FailureCode.Disconnected, "The runtime is gone.");
      if (id === 3)
        return { title: "No more than a title" };
      return id === 4 ? Promise.reject(new Error("The Azure DevOps module isn't running.")) : Promise.reject("The Azure DevOps module stopped.");
    });

    const items = [1, 2, 3, 4, 5].map(t => find(urlOf(t)));

    await Wait.until(() => expect(items.map(t => t())).toEqual([null, null, null, null, null]));
    expect(context.lines.map(t => /^Reading an Azure DevOps reference failed, so it shows as a plain link: \w+$/.test(t))).toEqual([true, true, true, true, true]);
    expect(context.lines.filter(t => t.endsWith(": string"))).toHaveLength(1);
    expect(context.lines.join(" ")).not.toMatch(/fabrikam|502|isn't running|stopped/);
  });

  it("reads a work item once for every link that names it, on either host, with or without its project, in any case", async () => {
    const first = find(urlOf(5));
    const again = [find("https://dev.azure.com/Fabrikam/_workitems/edit/5/"), find("https://fabrikam.visualstudio.com/web/_workitems/edit/5"), find(`${urlOf(5)}#c1`)];

    await Wait.until(() => expect(reads()).toEqual([5]));
    expect(again.map(t => t === first)).toEqual([true, true, true]);
  });

  it("finds no #N or AB#N in a message without the repository's organization", () => {
    const reader = source.readerFor(null);

    expect([source.findText("Fixes AB#5 and #6."), reader.findText?.("Fixes AB#5 and #6."), source.readerFor(null) === reader]).toEqual([[], [], true]);
  });

  it("gives a work item's card no Create a branch action outside any repository, from a read of its own, and keeps it in the repository's card", async () => {
    context.answerModule(readMethod, () => itemOf(5));
    const outside = source.readerFor(null).find(urlOf(5), "#5");
    const inside = find(urlOf(5));

    await Wait.until(() => expect([shown(inside), outside?.()?.reference]).toEqual([["Bug 5", "Bug", "The greeting is cut short"], "Bug 5"]));

    expect([outside === inside, outside?.()?.reference, outside?.()?.action, inside()?.action?.label]).toEqual([false, "Bug 5", null, "Create a branch"]);
    expect([reads(), source.readerFor(null).find(urlOf(5), "#5") === outside]).toEqual([[5, 5], true]);
  });

  it("reads a folder's Azure DevOps organization once, and finds #N and AB#N as its work items through the organization's reader", async () => {
    context.answerModule(statusMethod, () => statusOf(azureRemote));
    const home = source.homeOf("/work/site");
    const before = home();
    await Wait.until(() => expect(home()).toBe("fabrikam"));
    const reader = source.readerFor(home());

    expect([before, source.homeOf("/work/site") === home, source.readerFor("fabrikam") === reader]).toEqual([null, true, true]);
    expect(reader.findText?.("Fixes AB#12, see #5.").map(t => t.url)).toEqual([urlOf(12).replace("/web", ""), urlOf(5).replace("/web", "")]);
    expect(reader.find(urlOf(5), "#5") === find(urlOf(5))).toBe(true);
    expect(statusReads()).toEqual([{ folder: "/work/site" }]);
  });

  it("knows no organization for no folder, a folder Git can't read, or a remote that isn't Azure DevOps', so #N stays text", async () => {
    context.answerModule(statusMethod, t => {
      const folder = GitFolderParams.fromJson(t).folder;
      if (folder === "/work/gone")
        return Promise.reject(new Error("The Git module isn't running."));
      if (folder === "/work/plain")
        return statusOf(null);
      if (folder === "/work/broken")
        return { branch: 1 };
      return statusOf(folder === "/work/github" ? new GitRemote("origin", "github.com", "octocat/hello-world", RemoteTransport.Https) : azureRemote);
    });
    const homes = [null, "relative/site", "/work/gone", "/work/plain", "/work/broken", "/work/github", "/work/site"].map(t => source.homeOf(t));

    await Wait.until(() => expect(homes.at(-1)?.()).toBe("fabrikam"));
    expect([homes.map(t => t()), statusReads().length]).toEqual([[null, null, null, null, null, null, "fabrikam"], 5]);
  });

  it("forgets every folder's organization while Git is off and reads each again when it is back", async () => {
    let path = "fabrikam/web/_git/site";
    context.answerModule(statusMethod, () => statusOf(new GitRemote("origin", "dev.azure.com", path, RemoteTransport.Https)));
    const home = source.homeOf("/work/site");
    await Wait.until(() => expect(home()).toBe("fabrikam"));

    context.changeDependency("git", false);
    const off = home();
    path = "contoso/web/_git/site";
    context.changeDependency("git", true);

    await Wait.until(() => expect(home()).toBe("contoso"));
    expect([off, statusReads().length]).toEqual([null, 2]);
  });

  it("keeps a folder's organization unknown when Git goes off while its read is unanswered, and a later read still lands", async () => {
    const answers: DeferredResponse[] = [];
    context.answerModule(statusMethod, () => {
      const answer = new DeferredResponse();
      answers.push(answer);
      return answer.promise;
    });
    const home = source.homeOf("/work/site");
    context.changeDependency("git", false);
    const later = source.homeOf("/work/later");

    answers[0]?.resolve(statusOf(azureRemote));
    answers[1]?.resolve(statusOf(new GitRemote("origin", "ssh.dev.azure.com", "v3/contoso/web/site", RemoteTransport.Ssh)));

    await Wait.until(() => expect(later()).toBe("contoso"));
    expect(home()).toBeNull();
  });

  it("reads every remembered item again when the person signs in, keeping a shown item while it reads and showing a plain one as read", async () => {
    const plain = find(urlOf(1));
    const filled = find(urlOf(2));
    await Wait.until(() => expect(reads()).toEqual([1, 2]));
    held.get(1)?.resolve(null);
    held.get(2)?.resolve(itemOf(2));
    await Wait.until(() => expect([shown(plain), shown(filled)]).toEqual([null, ["Bug 2", "Bug", "The greeting is cut short"]]));

    context.emitModule(signInEvent, signedIn);

    expect([shown(plain), shown(filled)]).toEqual([["Work item 1", null, null], ["Bug 2", "Bug", "The greeting is cut short"]]);
    await Wait.until(() => expect(reads()).toEqual([1, 2, 1, 2]));
    held.get(1)?.resolve(itemOf(1, "Add a README"));
    held.get(2)?.resolve(itemOf(2, "Fix the greeting again"));
    await Wait.until(() => expect([shown(plain), shown(filled)]).toEqual([["Bug 1", "Bug", "Add a README"], ["Bug 2", "Bug", "Fix the greeting again"]]));
  });

  it("shows every chip as its type and number alone when the person signs out, and drops the reads under way, answered or failed, without a log", async () => {
    const shows = vi.spyOn(AzureDevOpsReferenceRead.prototype, "show");
    onTestFinished(() => shows.mockRestore());
    const items = [1, 2, 3, 4].map(t => find(urlOf(t)));
    const waitingRead = find(urlOf(5));
    await Wait.until(() => expect(reads()).toEqual([1, 2, 3, 4]));

    context.emitModule(signInEvent, signedOut);

    expect([...items, waitingRead].map(t => t()?.reference)).toEqual(["Work item 1", "Work item 2", "Work item 3", "Work item 4", "Work item 5"]);
    const later = [6, 7].map(t => find(urlOf(t)));
    held.get(1)?.resolve(itemOf(1));
    held.get(2)?.reject(new Error("Azure DevOps answered 401."));
    await Wait.until(() => expect(shows).toHaveBeenCalledTimes(2));
    expect([[...items, ...later].map(shown), reads(), context.lines]).toEqual([[1, 2, 3, 4, 6, 7].map(t => [`Work item ${String(t)}`, null, null]), [1, 2, 3, 4], []]);

    context.emitModule(signInEvent, signedIn);

    await Wait.until(() => expect(reads()).toEqual([1, 2, 3, 4, 1, 2]));
    expect(context.lines).toEqual([]);
  });

  it("reads a fabrikam chip only while an account is signed in to fabrikam once the accounts are known, though the first is signed in to contoso", async () => {
    source.followAccounts(accountsOf("contoso"));
    const fabrikam = find(urlOf(1));
    const contoso = find(urlOf(2, "contoso"));
    await Wait.until(() => expect(reads()).toEqual([2]));

    source.followAccounts(accountsOf("contoso", "fabrikam"));
    await Wait.until(() => expect(reads()).toEqual([2, 1, 2]));
    held.get(1)?.resolve(itemOf(1));
    await Wait.until(() => expect(shown(fabrikam)?.[1]).toBe("Bug"));
    source.followAccounts(accountsOf("contoso", "fabrikam"));
    source.followAccounts(accountsOf(null, "fabrikam"));

    expect([shown(fabrikam), shown(contoso), reads()]).toEqual([["Bug 1", "Bug", "The greeting is cut short"], ["Work item 2", null, null], [2, 1, 2, 1]]);
  });

  it("reads each link once when the sign-in's answer comes after the accounts, and again when a sign-in changes or the module comes back", async () => {
    AzureDevOpsReferenceSource.release(context);
    const answers: DeferredResponse[] = [];
    start(new ReferenceContext().answerModule(readMethod, t => itemOf(idOf(t))).answerModule(signInMethod, () => {
      const answer = new DeferredResponse();
      answers.push(answer);
      return answer.promise;
    }));
    const item = find(urlOf(1));
    source.followAccounts(accountsOf("fabrikam"));
    await Wait.until(() => expect(shown(item)?.[1]).toBe("Bug"));

    answers[0]?.resolve(signedIn);
    const later = find(urlOf(2));
    await Wait.until(() => expect(shown(later)?.[1]).toBe("Bug"));
    const once = reads();
    context.emitModule(signInEvent, signedIn);
    await Wait.until(() => expect(reads()).toEqual([1, 2, 1, 2]));
    context.changeDependency("git-azure-devops", false);
    context.changeDependency("git-azure-devops", true);
    answers[1]?.resolve(signedIn);

    await Wait.until(() => expect(reads()).toEqual([1, 2, 1, 2, 1, 2]));
    expect(once).toEqual([1, 2]);
  });

  it("keeps every chip bare while the Azure DevOps module is off, though the accounts are known", async () => {
    source.followAccounts(accountsOf("fabrikam"));
    const item = find(urlOf(1));
    await Wait.until(() => expect(reads()).toEqual([1]));

    context.changeDependency("git-azure-devops", false);
    source.followAccounts(accountsOf("fabrikam", "contoso"));
    const later = find(urlOf(3));

    expect([shown(item), shown(later), reads()]).toEqual([["Work item 1", null, null], ["Work item 3", null, null], [1]]);
  });

  it("changes nothing for a sign-in that waits", async () => {
    const item = find(urlOf(1));
    await Wait.until(() => expect(reads()).toEqual([1]));
    held.get(1)?.resolve(itemOf(1));
    await Wait.until(() => expect(shown(item)?.[1]).toBe("Bug"));

    context.emitModule(signInEvent, waiting);

    expect([shown(item), reads()]).toEqual([["Bug 1", "Bug", "The greeting is cut short"], [1]]);
  });

  it("shows every chip as its type and number alone when the Azure DevOps module stops, reads them again when it starts, and ignores other modules", async () => {
    const item = find(urlOf(1));
    await Wait.until(() => expect(reads()).toEqual([1]));
    held.get(1)?.resolve(itemOf(1));
    await Wait.until(() => expect(shown(item)?.[1]).toBe("Bug"));

    context.changeDependency("git-github", false);
    const kept = shown(item);
    context.changeDependency("git-azure-devops", false);
    const stopped = shown(item);
    context.changeDependency("git-azure-devops", true);

    expect([kept, stopped]).toEqual([["Bug 1", "Bug", "The greeting is cut short"], ["Work item 1", null, null]]);
    await Wait.until(() => expect([shown(item), reads(), context.methods.filter(t => t === signInMethod)]).toEqual([["Work item 1", null, null], [1, 1],
      [signInMethod, signInMethod]]));
    held.get(1)?.resolve(itemOf(1));
    await Wait.until(() => expect(shown(item)?.[1]).toBe("Bug"));
  });

  it("reads the sign-in when it starts, and while no one is signed in shows every Azure DevOps link as a bare chip and asks Azure DevOps nothing about it", async () => {
    AzureDevOpsReferenceSource.release(context);
    const signIn = new DeferredResponse();
    start(new ReferenceContext().answerModule(readMethod, () => itemOf(1)).answerModule(signInMethod, () => signIn.promise));
    const before = find(urlOf(1));

    signIn.resolve(signedOut);
    await signIn.promise;
    const after = find(urlOf(2));

    expect([shown(before), shown(after), context.methods]).toEqual([["Work item 1", null, null], ["Work item 2", null, null], [signInMethod]]);
    context.emitModule(signInEvent, signedIn);
    await Wait.until(() => expect([shown(before)?.[1], shown(after)?.[1]]).toEqual(["Bug", "Bug"]));
  });

  it("treats a failed or unreadable sign-in as signed out, and reads items once the module starts again and says someone is signed in", async () => {
    for (const failed of [(): Promise<JsonValue> => Promise.reject(new Error("The Azure DevOps module isn't running.")), (): JsonValue => ({ state: 7 })]) {
      AzureDevOpsReferenceSource.release(context);
      const answers = [failed, (): JsonValue => signedIn];
      start(new ReferenceContext().answerModule(readMethod, () => itemOf(1)).answerModule(signInMethod, () => (answers.shift() ?? failed)()));
      const item = find(urlOf(1));

      context.changeDependency("git-azure-devops", true);

      expect([shown(item), reads()]).toEqual([["Work item 1", null, null], []]);
      await Wait.until(() => expect(shown(item)?.[1]).toBe("Bug"));
      expect([context.methods.filter(t => t === signInMethod).length, reads(), context.lines]).toEqual([2, [1], []]);
    }
  });

  it("reads at most four items at a time and starts the next as each read ends", async () => {
    const items = [1, 2, 3, 4, 5, 6].map(t => find(urlOf(t)));

    await Wait.until(() => expect(reads()).toEqual([1, 2, 3, 4]));
    expect(items.map(t => shown(t)?.[0])).toEqual([1, 2, 3, 4, 5, 6].map(t => `Work item ${t}`));
    held.get(2)?.resolve(null);
    await Wait.until(() => expect(reads()).toEqual([1, 2, 3, 4, 5]));
    held.get(1)?.resolve(itemOf(1));
    await Wait.until(() => expect(reads()).toEqual([1, 2, 3, 4, 5, 6]));
  });

  it("finds a pull request's remembered page address as the pull request its id names, and forgets the page remembered longest ago past 500", () => {
    const repository = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
    const pageOf = (number: number): string => `https://dev.azure.com/fabrikam/web/_git/site/pullrequest/${String(number)}`;
    const remember = (number: number): void => source.rememberPage(pageOf(number), new HostReference("git-azure-devops", "fabrikam", repository, number));
    const before = source.find(pageOf(1));
    for (let number = 1; number <= 500; number++)
      remember(number);
    remember(1);
    remember(501);

    expect([before, source.find(pageOf(1)) === source.find(`https://dev.azure.com/fabrikam/web/_git/${repository}/pullrequest/1`), source.find(pageOf(2)),
      source.find(pageOf(501))?.()?.reference]).toEqual([null, true, null, "!501"]);
  });

  it("remembers the 500 items named last, so an item named again stays, and the one named longest ago is read again", async () => {
    context.answerModule(readMethod, () => null);
    const first = find(urlOf(1));
    for (let id = 2; id <= 500; id++)
      find(urlOf(id));
    await Wait.until(() => expect(reads()).toHaveLength(500));

    const kept = find(urlOf(1));
    find(urlOf(501));
    await Wait.until(() => expect(reads()).toHaveLength(501));
    const keptAgain = find(urlOf(1));
    find(urlOf(2));

    await Wait.until(() => expect(reads()).toHaveLength(502));
    expect([kept === first, keptAgain === first, reads().at(-1)]).toEqual([true, true, 2]);
  });

  it("gives a context the source it registered, following Azure DevOps once, until it's released, and a new source after", () => {
    const again = AzureDevOpsReferenceSource.register(context);
    const heard = [...context.heardEvents];
    const known = AzureDevOpsReferenceSource.of(context);
    AzureDevOpsReferenceSource.release(context);
    const gone = AzureDevOpsReferenceSource.of(context);
    const next = AzureDevOpsReferenceSource.register(context);

    expect([again === source, heard, known === source, gone, next === source, context.heardEvents]).toEqual([true, [signInEvent], true, null, false, [signInEvent]]);
  });

  it("reads its chips in view again when the window takes the focus a minute later, also one of a remembered page, until it's released", async () => {
    const listMethod = "git-azure-devops.readReferences";
    const page = "https://dev.azure.com/fabrikam/web/_git/site/pullrequest/7";
    const count = (method: string): number => context.requests.filter(t => t.method === method).length;
    const chip = document.createElement("a");
    chip.setAttribute("nol-link-reference-chip", "");
    chip.href = page;
    chip.textContent = "chip";
    document.body.append(chip);
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
      chip.remove();
    });
    const { reference, kind, url, author, createdAt, comments, changes } = HostItem.fromJson(pullRequest);
    const renamed = new HostItem(reference, kind, ReferenceState.Open, "Fix the whole greeting", url, author, createdAt, null, comments, changes);
    context.answerModule(referenceMethod, () => pullRequest).answerModule(listMethod, () => new HostItemList([renamed]).toJson());
    source.rememberPage(page, reference);
    const item = find(page);
    await Wait.until(() => expect(shown(item)).toEqual(["!7", "Active", "Fix the greeting"]));

    vi.advanceTimersByTime(60_000);
    window.dispatchEvent(new Event("focus"));
    await Wait.until(() => expect(shown(item)).toEqual(["!7", "Active", "Fix the whole greeting"]));
    AzureDevOpsReferenceSource.release(context);
    vi.advanceTimersByTime(60_000);
    window.dispatchEvent(new Event("focus"));
    await GitChipsInView.readAsync();

    expect([count(listMethod), count(referenceMethod)]).toEqual([1, 1]);
  });

  it("stops following Azure DevOps and shows its chips as their type and number when released, and releases a context it doesn't know without failing", async () => {
    const item = find(urlOf(1));
    await Wait.until(() => expect(reads()).toEqual([1]));
    expect([context.heardEvents, context.dependencyListeners]).toEqual([[signInEvent], 1]);

    AzureDevOpsReferenceSource.release(context);
    AzureDevOpsReferenceSource.release(new ReferenceContext());

    expect([shown(item), context.heardEvents, context.dependencyListeners]).toEqual([["Work item 1", null, null], [], 0]);
  });
});
