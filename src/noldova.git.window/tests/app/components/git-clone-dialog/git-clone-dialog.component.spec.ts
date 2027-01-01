/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { DialogRef } from "@angular/cdk/dialog";
import { ApplicationRef, signal, type WritableSignal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import type { JsonValue } from "@noldova/context.json";
import { FailureCode as DesktopCode } from "@noldova/desktop.protocol";
import { NotificationHandle, RuntimeRequestException } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { HostAccount, HostingNames, HostRepository, HostRepositoryList } from "@noldova/git.hosting.protocol";
import { FailureCode, GitCode } from "@noldova/git.protocol";
import { DialogService } from "@noldova/ui.components.angular";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { GitCloneDialogComponent } from "../../../../src/app/components/git-clone-dialog/git-clone-dialog.component.ts";
import { GitHostCardState } from "../../../../src/app/enums/git-host-card-state.ts";
import { GitHostFeature } from "../../../../src/app/enums/git-host-feature.ts";
import { GitHostCard } from "../../../../src/app/models/git-host-card.ts";
import { GitCloneFolders } from "../../../../src/app/services/git-clone-folders.ts";
import { GitHostAccounts } from "../../../../src/app/services/git-host-accounts.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";

type Answer = JsonValue | Error | ((params: JsonValue) => JsonValue | Error);

class Held {
  public readonly promise: Promise<JsonValue>;
  public resolve: (value: JsonValue) => void = () => undefined;
  public reject: (reason: Error) => void = () => undefined;

  public constructor() {
    this.promise = new Promise<JsonValue>((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
  }
}

class Requests {
  private readonly held: Map<string, Held> = new Map();

  public constructor(context: FakeWindowPartContext, answers: Readonly<Record<string, Answer>>) {
    context.answer("requestAsync", async (method, params) => {
      const held: Held | undefined = this.held.get(method);
      if (!Object.isUndefined(held)) {
        this.held.delete(method);
        return held.promise;
      }
      const found: Answer | undefined = answers[method];
      if (Object.isUndefined(found))
        throw new Error(`No answer for ${method}.`);
      const answer: JsonValue | Error = Object.isFunction(found) ? found(params) : found;
      if (answer instanceof Error)
        throw answer;
      return answer;
    });
  }

  public hold(method: string): Held {
    const held: Held = new Held();
    this.held.set(method, held);
    return held;
  }
}

class Opened {
  public readonly host: HTMLElement;
  public readonly answers: (string | null)[];
  public readonly context: FakeWindowPartContext;

  public constructor(host: HTMLElement, answers: (string | null)[], context: FakeWindowPartContext) {
    this.host = host;
    this.answers = answers;
    this.context = context;
  }

  public find<T extends HTMLElement = HTMLElement>(selector: string): T {
    const found: T | null = this.host.querySelector<T>(selector);
    if (Object.isNull(found))
      throw new Error(`Nothing matches ${selector}.`);
    return found;
  }

  public has(selector: string): boolean {
    return !Object.isNull(this.host.querySelector(selector));
  }

  public texts(selector: string): readonly string[] {
    return [...this.host.querySelectorAll(selector)].map(t => (t.textContent ?? "").trim());
  }

  public text(selector: string): string | null {
    return this.has(selector) ? (this.find(selector).textContent ?? "").trim() : null;
  }

  public type(selector: string, text: string): void {
    const field: HTMLInputElement = this.find<HTMLInputElement>(selector);
    field.value = text;
    field.dispatchEvent(new Event("input"));
    tick();
  }

  public press(selector: string, key: string = "Enter"): void {
    this.find(selector).dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }));
    tick();
  }

  public click(selector: string): void {
    this.find(selector).click();
    tick();
  }

  public clickRow(index: number): void {
    const row: HTMLElement | undefined = [...this.host.querySelectorAll<HTMLElement>(".repository")][index];
    if (Object.isUndefined(row))
      throw new Error(`No row ${String(index)}.`);
    row.click();
    tick();
  }

  public value(selector: string): string {
    return this.find<HTMLInputElement>(selector).value;
  }


  public isOff(selector: string): boolean {
    return this.find<HTMLButtonElement>(selector).disabled;
  }

  public cloneCalls(): readonly unknown[] {
    return this.context.callsOf("requestAsync").filter(t => t[0] === "git.clone").map(t => t[1]);
  }

  public progressId(): string {
    const [call] = this.cloneCalls();
    const id: unknown = Object.isObject(call) && "progress" in call ? call.progress : null;
    if (!Object.isString(id))
      throw new Error("No clone ran.");
    return id;
  }
}

const opened: DialogRef<unknown, GitCloneDialogComponent>[] = [];

function searchesOf(host: FakeWindowPartContext): readonly unknown[] {
  return host.callsOf("requestAsync").filter(t => t[0] === "git-github.searchRepositories").map(t => t[1]);
}

function tick(): void {
  TestBed.inject(ApplicationRef).tick();
}

async function untilAsync(done: () => boolean): Promise<void> {
  for (;;) {
    tick();
    if (done())
      return;
    await new Promise(resolve => {
      setTimeout(resolve);
    });
  }
}

function open(context: FakeWindowPartContext): Opened {
  const dialog = TestBed.inject(DialogService).open(GitCloneDialogComponent, ".url");
  dialog.componentRef?.setInput("context", context);
  opened.push(dialog);
  const answers: (string | null)[] = [];
  dialog.componentInstance?.answered.subscribe(t => answers.push(t));
  const host: unknown = dialog.componentRef?.location.nativeElement;
  if (!(host instanceof HTMLElement))
    throw new Error("The dialog didn't open.");
  tick();
  return new Opened(host, answers, context);
}

function provideAccounts(host: FakeWindowPartContext, cards: WritableSignal<readonly GitHostCard[]>, features: readonly GitHostFeature[] = [GitHostFeature.CloneList]): void {
  onTestFinished(GitHostAccounts.provide(host, { id: "git-github.account", host: "GitHub", column: "GitHub", mark: "GH", markColor: "#24292f", cards,
    signIn: Object, features }));
}

function signedIn(account: string, login: string): GitHostCard {
  return new GitHostCard(login, "Signed in", GitHostCardState.SignedIn, "Signed in", account, new HostAccount(login, null, null, []));
}

const site: HostRepository = new HostRepository("team/site", "https://github.com/team/site.git", false, 1_700_000_000_000, "team", false);
const notes: HostRepository = new HostRepository("team/notes", "https://github.com/team/notes.git", true, null, "team", true);
const api: HostRepository = new HostRepository("kim/api", "https://github.com/kim/api.git", false, null, "kim", false);

describe("GitCloneDialogComponent", () => {
  beforeEach(() => {
    localStorage.removeItem("git.cloneParent");
    GitCloneFolders.restore();
  });

  afterEach(() => {
    for (const dialog of opened.splice(0))
      dialog.close();
    localStorage.removeItem("git.cloneParent");
    GitCloneFolders.restore();
  });

  it("clones a typed address into one path, the chosen folder joined to the address's name, showing git's progress, and answers the new folder, keeping the path when a later Choose is cancelled", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const requests: Requests = new Requests(context, {});
    const clone: Held = requests.hold("git.clone");
    const folders: (string | null)[] = ["/work", null];
    context.answer("chooseFolderAsync", async () => folders.shift() ?? null);
    const dialog: Opened = open(context);

    const pills: boolean = dialog.has("nol-choice-pills");
    dialog.type(".url", "https://github.com/team/site.git");
    const named: readonly unknown[] = [dialog.value(".path"), dialog.find(".path").getAttribute("placeholder"), dialog.text(".destination .label"), dialog.isOff(".clone")];
    dialog.click(".choose");
    await untilAsync(() => dialog.value(".path") === "/work/site");
    const chosen: readonly unknown[] = [dialog.isOff(".clone"), localStorage.getItem("git.cloneParent")];
    dialog.click(".choose");
    await untilAsync(() => context.callsOf("chooseFolderAsync").length === 2);
    dialog.click(".clone");
    await untilAsync(() => dialog.cloneCalls().length === 1);
    const id: string = dialog.progressId();
    const started: readonly unknown[] = [dialog.text(".progress-text"), dialog.find(".progress").getAttribute("aria-valuenow"), dialog.isOff(".clone"),
      dialog.find<HTMLInputElement>(".url").disabled, dialog.isOff(".choose")];
    const phases: string[] = [];
    for (const [phase, percent] of [["Receiving", 45], ["Resolving", 10], ["CheckingOut", 100]] as const) {
      context.raiseEvent("git.cloneProgress", { progress: id, phase, percent });
      context.raiseEvent("git.cloneProgress", { progress: "another", phase: "Receiving", percent: 1 });
      tick();
      phases.push(`${dialog.text(".progress-text")} ${dialog.find(".progress").getAttribute("aria-valuenow")}`);
    }
    clone.resolve(null);
    await untilAsync(() => dialog.answers.length === 1);

    expect([pills, named, chosen]).toEqual([false, ["", "Choose a folder, or type a full path", "Local path", true], [false, "[\"/work\"]"]]);
    expect(dialog.cloneCalls()).toEqual([{ url: "https://github.com/team/site.git", folder: "/work/site", progress: id }]);
    expect([started, phases]).toEqual([["Starting the clone…", null, true, true, true],
      ["Receiving objects 45% 0.45", "Resolving deltas 10% 0.1", "Checking out files 100% 1"]]);
    expect([dialog.answers, context.activeCallsOf("onEvent"), localStorage.getItem("git.cloneParent")]).toEqual([["/work/site"], [], "[\"/work\"]"]);
  });

  it("keeps Clone off until there is an address and a full path ending in a name it can use, says why a path is refused, and clones on Enter once it can", async () => {
    GitCloneFolders.remember("C:\\work");
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    new Requests(context, { "git.clone": null });
    const dialog: Opened = open(context);

    dialog.press(".url");
    const empty: readonly unknown[] = [dialog.isOff(".clone"), dialog.cloneCalls().length];
    dialog.type(".url", "git@github.com:team/site.git");
    await untilAsync(() => dialog.value(".path").length > 0);
    const typed: readonly unknown[] = [dialog.value(".path"), dialog.isOff(".clone"), dialog.find(".path").getAttribute("aria-invalid")];
    const refusals: (readonly unknown[])[] = [];
    for (const path of ["C:\\work\\a*b", "work\\site", "C:\\", ""]) {
      dialog.type(".path", path);
      refusals.push([dialog.isOff(".clone"), dialog.text(".refused"), dialog.find(".path").getAttribute("aria-invalid")]);
    }
    dialog.type(".path", "D:\\clones\\my site\\");
    dialog.press(".path");
    await untilAsync(() => dialog.answers.length === 1);

    const name: string = "A folder name can't start or end with a space, hold / \\ : * ? \" < > |, or be . or ..";
    expect([empty, typed]).toEqual([[true, 0], ["C:\\work\\site", false, "false"]]);
    expect(refusals).toEqual([[true, name, "true"], [true, "Enter a full path, such as /home/kim/site or C:\\Projects\\site.", "true"], [true, name, "true"],
      [true, null, "false"]]);
    expect([dialog.cloneCalls().map(t => Object.isObject(t) && "folder" in t ? t.folder : null), dialog.answers]).toEqual([["D:\\clones\\my site\\"],
      ["D:\\clones\\my site\\"]]);
  });

  it("keeps the path's own name when Choose picks another folder, and joins the address's name, or nothing, while the path is empty", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    new Requests(context, {});
    const folders: string[] = ["/first", "/second", "/third"];
    context.answer("chooseFolderAsync", async () => folders.shift() ?? null);
    const dialog: Opened = open(context);

    dialog.click(".choose");
    await untilAsync(() => localStorage.getItem("git.cloneParent") === "[\"/first\"]");
    const nothing: string = dialog.value(".path");
    dialog.type(".url", "https://github.com/team/site.git");
    await untilAsync(() => dialog.value(".path").length > 0);
    const joined: string = dialog.value(".path");
    dialog.type(".path", "/elsewhere/my site");
    dialog.click(".choose");
    await untilAsync(() => dialog.value(".path") === "/second/my site");
    dialog.type(".path", "");
    dialog.click(".choose");
    await untilAsync(() => dialog.value(".path") === "/third/site");

    expect([nothing, joined, localStorage.getItem("git.cloneParent")]).toEqual(["", "/first/site", "[\"/third\"]"]);
  });

  it("keeps the dialog open and posts git's reason or the call's as an error notification titled Clone when the clone fails, a missing git and a sign-in each its own", async () => {
    GitCloneFolders.remember("/work");
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.answer("postNotificationAsync", async () => await Promise.resolve(new NotificationHandle("n1", () => undefined)));
    const failures: Error[] = [GitFixtures.failure(FailureCode.Git, GitCode.RepositoryNotFound, "The host says there is no such repository.", null, "c1"),
      GitFixtures.failure(FailureCode.Git, GitCode.GitMissing, "git isn't found or can't be started."),
      GitFixtures.failure(FailureCode.Git, GitCode.CredentialsNeeded, "Sign in to the host to clone this repository."), new Error("The runtime went away.")];
    new Requests(context, { "git.clone": () => failures.shift() ?? null });
    const dialog: Opened = open(context);
    dialog.type(".url", "https://github.com/team/gone.git");

    for (let tries = 1; tries <= 4; tries++) {
      dialog.click(".clone");
      await untilAsync(() => context.callsOf("postNotificationAsync").length === tries && !dialog.isOff(".clone"));
    }

    expect([context.callsOf("postNotificationAsync"), dialog.has("[role=alert]"), dialog.has("nol-progress"), dialog.answers]).toEqual([
      ["The host says there is no such repository.", "git isn't found or can't be started.", "Sign in to the host to clone this repository.", "The runtime went away."]
        .map((t, index) => [GitFixtures.failedNotice("Clone", t, index === 0 ? [GitFixtures.showDetails("c1", "/work/gone")] : [])]), false, false, []]);
  });

  it("cancels the running clone by its progress id and stays open without a reason, and logs a cancel that fails", async () => {
    GitCloneFolders.remember("/work");
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const cancels: Error[] = [new RuntimeRequestException(DesktopCode.Unavailable, "The runtime is restarting.")];
    const requests: Requests = new Requests(context, { "git.cancelClone": () => cancels.shift() ?? null });
    const clone: Held = requests.hold("git.clone");
    const dialog: Opened = open(context);
    dialog.type(".url", "https://github.com/team/big.git");
    dialog.click(".clone");
    await untilAsync(() => dialog.cloneCalls().length === 1);

    dialog.click(".cancel");
    await untilAsync(() => context.callsOf("log").length === 1);
    dialog.click(".cancel");
    await untilAsync(() => context.callsOf("requestAsync").filter(t => t[0] === "git.cancelClone").length === 2);
    clone.reject(new RuntimeRequestException(DesktopCode.Cancelled, "The clone was cancelled."));
    await untilAsync(() => !dialog.isOff(".clone"));

    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.cancelClone").map(t => t[1])).toEqual([{ progress: dialog.progressId() },
      { progress: dialog.progressId() }]);
    expect(context.callsOf("log")).toEqual([["The Clone dialog couldn't cancel the clone: The runtime is restarting."]]);
    expect([context.callsOf("postNotificationAsync"), dialog.has("nol-progress"), dialog.answers]).toEqual([[], false, []]);
  });

  it("shows Cancel before Clone, and answers nothing on Cancel or on closing while no clone runs, sending no cancel", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    new Requests(context, {});
    const first: Opened = open(context);
    const actions: readonly string[] = first.texts(".nol-dialog-actions > button");
    first.click(".cancel");
    const second: Opened = open(context);
    second.click(".nol-dialog-close");

    expect([actions, first.answers, second.answers, context.callsOf("requestAsync")]).toEqual([["Cancel", "Clone"], [null], [null], []]);
  });

  it("cancels a running clone when closed and answers nothing, not the folder it then finishes, logging a cancel that fails", async () => {
    GitCloneFolders.remember("/work");
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const requests: Requests = new Requests(context, { "git.cancelClone": new RuntimeRequestException(DesktopCode.Unavailable, "The runtime is restarting.") });
    const clone: Held = requests.hold("git.clone");
    const dialog: Opened = open(context);
    dialog.type(".url", "https://github.com/team/site.git");
    dialog.click(".clone");
    await untilAsync(() => dialog.cloneCalls().length === 1);

    dialog.click(".nol-dialog-close");
    clone.resolve(null);
    await untilAsync(() => context.callsOf("log").length === 1);
    await clone.promise;
    tick();

    expect(context.callsOf("requestAsync").filter(t => t[0] === "git.cancelClone").map(t => t[1])).toEqual([{ progress: dialog.progressId() }]);
    expect([dialog.answers, context.callsOf("log")]).toEqual([[null], [["The Clone dialog couldn't cancel the clone: The runtime is restarting."]]]);
  });

  it("lists a signed-in account's repositories in its own tab, read once, grouped by owner with the account's own first and a fork marked, filters them by name, and clones the picked one", async () => {
    GitCloneFolders.remember("/work");
    const host: FakeWindowPartContext = new FakeWindowPartContext();
    const read: Held = new Requests(host, {}).hold(HostingNames.nameOf("git-github", HostingNames.readRepositoriesMethod));
    provideAccounts(host, signal([signedIn("7", "team")]));
    const tools: HostRepository = new HostRepository("Acme/tools", "https://github.com/Acme/tools.git", false, null, "Acme", false);
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const clone: Held = new Requests(context, {}).hold("git.clone");
    const dialog: Opened = open(context);

    const pills: readonly string[] = dialog.texts("[role=radio]");
    dialog.click("[data-nol-value='git-github.account 7']");
    const reading: readonly unknown[] = [dialog.text(".status"), dialog.has(".url"), dialog.isOff(".clone")];
    read.resolve(new HostRepositoryList([api, site, tools, notes], false).toJson());
    await untilAsync(() => dialog.texts(".repository .name").length === 4);
    const listed: readonly unknown[] = [dialog.texts(".repository .name"), dialog.texts(".repository .private"), dialog.texts(".repository:has(.fork) .name"),
      dialog.texts(".repository:has(.fork) .fork"), dialog.has(".status"), dialog.find(".repositories").getAttribute("aria-label")];
    const groups: readonly unknown[] = [...dialog.host.querySelectorAll(".repositories [role=group]")].map(t => [t.getAttribute("aria-labelledby") === t.querySelector(".owner")?.id,
      (t.querySelector(".owner")?.textContent ?? "").trim(), [...t.querySelectorAll("[role=option]")].length]);
    const ids: readonly string[] = [...dialog.host.querySelectorAll("[role=option]")].map(t => t.id.slice(t.id.lastIndexOf("-") + 1));
    dialog.type(".filter", " TEAM/ ");
    const filtered: readonly string[] = dialog.texts(".repository .name");
    dialog.clickRow(1);
    await untilAsync(() => dialog.value(".path").length > 0);
    const picked: readonly unknown[] = [dialog.texts(".repository[aria-selected=true] .name"), dialog.value(".path"), dialog.isOff(".clone")];
    dialog.click("[data-nol-value=url]");
    const back: readonly unknown[] = [dialog.has(".url"), dialog.isOff(".clone")];
    dialog.click("[data-nol-value='git-github.account 7']");
    dialog.type(".filter", "");
    dialog.click(".repository");
    dialog.click(".clone");
    await untilAsync(() => dialog.cloneCalls().length === 1);
    const cloning: readonly (string | null)[] = [...dialog.host.querySelectorAll("[role=radio]")].map(t => t.getAttribute("aria-disabled"));
    clone.resolve(null);
    await untilAsync(() => dialog.answers.length === 1);

    expect([pills, reading, listed, filtered]).toEqual([["URL", "team · GitHub"], ["Reading the repositories…", false, true],
      [["site", "notes", "tools", "api"], ["Private"], ["notes"], ["Fork"], false, "team · GitHub"], ["site", "notes"]]);
    expect([groups, ids]).toEqual([[[true, "team", 2], [true, "Acme", 1], [true, "kim", 1]], ["0", "1", "2", "3"]]);
    expect([picked, back, cloning]).toEqual([[["notes"], "/work/notes", false], [true, true], ["true", "true"]]);
    expect([host.callsOf("requestAsync"), dialog.cloneCalls().map(t => Object.isObject(t) && "url" in t && "folder" in t ? [t.url, t.folder] : null), dialog.answers]).toEqual([
      [["git-github.readRepositories", { account: 7, isFresh: false }]], [["https://github.com/team/site.git", "/work/site"]], ["/work/site"]]);
  });

  it("keeps the list one Tab stop on its filter, moves the pick with the arrow keys keeping it in view, clones it on Enter, and keeps the pick while cloning", async () => {
    GitCloneFolders.remember("/work");
    const host: FakeWindowPartContext = new FakeWindowPartContext();
    const many: readonly HostRepository[] = Array.from({ length: 30 }, (_, index) => new HostRepository(`team/repo${String(index)}`,
      `https://github.com/team/repo${String(index)}.git`, false, null, "team", false));
    new Requests(host, { "git-github.readRepositories": new HostRepositoryList(many, false).toJson() });
    provideAccounts(host, signal([signedIn("7", "octocat")]));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const clone: Held = new Requests(context, {}).hold("git.clone");
    const dialog: Opened = open(context);
    dialog.click("[data-nol-value='git-github.account 7']");
    await untilAsync(() => dialog.texts(".repository .name").length === 30);
    const filter: HTMLInputElement = dialog.find<HTMLInputElement>(".filter");
    const list: HTMLElement = dialog.find(".repositories");
    const shown = (): readonly unknown[] => {
      const row: Element | null = dialog.host.querySelector(".repository[aria-selected=true]");
      const box: DOMRect = row?.getBoundingClientRect() ?? new DOMRect();
      return [row?.querySelector(".name")?.textContent?.trim(), filter.getAttribute("aria-activedescendant") === row?.id,
        box.top >= list.getBoundingClientRect().top && box.bottom <= list.getBoundingClientRect().bottom];
    };
    filter.focus();
    const unpicked: readonly unknown[] = [filter.getAttribute("aria-activedescendant"), filter.getAttribute("role"), filter.getAttribute("aria-controls") === list.id];
    const moves: (readonly unknown[])[] = [];
    for (const key of ["ArrowUp", "ArrowDown", "ArrowDown", "ArrowUp", "Home"]) {
      dialog.press(".filter", key);
      await untilAsync(() => shown()[2] === true);
      moves.push(shown());
    }
    await userEvent.tab();
    const next: boolean = document.activeElement === dialog.find(".refresh");
    dialog.press(".filter");
    await untilAsync(() => dialog.cloneCalls().length === 1);
    const disabled: readonly (string | null)[] = [...new Set([...dialog.host.querySelectorAll(".repository")].map(t => t.getAttribute("aria-disabled")))];
    dialog.click(".repository:nth-child(5)");
    const kept: readonly unknown[] = shown();
    clone.resolve(null);
    await untilAsync(() => dialog.answers.length === 1);

    expect([unpicked, moves, next]).toEqual([[null, "combobox", true], [["repo29", true, true], ["repo0", true, true], ["repo1", true, true],
      ["repo0", true, true], ["repo0", true, true]], true]);
    expect([dialog.host.querySelectorAll(".repositories [tabindex], .repositories button").length, list.tabIndex, disabled, kept, dialog.cloneCalls().map(t => Object.isObject(t) && "url" in t ? t.url : null)])
      .toEqual([0, -1, ["true"], ["repo0", true, true], ["https://github.com/team/repo0.git"]]);
  });

  it("moves nothing with the arrow keys while no repository matches the filter", async () => {
    const host: FakeWindowPartContext = new FakeWindowPartContext();
    new Requests(host, { "git-github.readRepositories": new HostRepositoryList([site], false).toJson() });
    provideAccounts(host, signal([signedIn("7", "octocat")]));
    const dialog: Opened = open(new FakeWindowPartContext());
    dialog.click("[data-nol-value='git-github.account 7']");
    await untilAsync(() => dialog.texts(".repository").length === 1);
    dialog.type(".filter", "nothing");
    dialog.press(".filter", "ArrowDown");
    dialog.press(".filter", "ArrowUp");

    expect([dialog.find(".filter").getAttribute("aria-activedescendant"), dialog.value(".path"), dialog.text(".status")])
      .toEqual([null, "", "No repository matches."]);
  });

  it("says when an account's list can't be read, is signed out, is empty, matches nothing or holds only its first rows", async () => {
    const host: FakeWindowPartContext = new FakeWindowPartContext();
    const lists: Readonly<Record<number, JsonValue | Error>> = {
      1: new RuntimeRequestException(DesktopCode.Unavailable, "GitHub isn't reachable."),
      2: new RuntimeRequestException(DesktopCode.Unavailable, "Rate limited.", { [HostingNames.rateLimitedUntilDetail]: Date.UTC(2027, 0, 15, 9) }),
      3: new Error("broken"),
      4: HostRepositoryList.signedOut().toJson(),
      5: new HostRepositoryList([], false).toJson(),
      6: new HostRepositoryList([site, api], true).toJson(),
      7: new HostRepositoryList([site], false).toJson()
    };
    new Requests(host, { "git-github.readRepositories": params => lists[Object.isObject(params) && "account" in params && Object.isNumber(params["account"]) ? params["account"] : 0] ?? null });
    provideAccounts(host, signal(["1", "2", "3", "4", "5", "6", "7"].map(t => signedIn(t, `user${t}`))));
    const dialog: Opened = open(new FakeWindowPartContext());

    const texts: (string | null)[] = [];
    for (const account of ["1", "2", "3", "4", "5", "6"]) {
      dialog.click(`[data-nol-value='git-github.account ${account}']`);
      await untilAsync(() => dialog.text(".status") !== "Reading the repositories…");
      texts.push(dialog.text(".status"));
    }
    dialog.type(".filter", "nothing");
    const searching: string | null = dialog.text(".status");
    dialog.click("[data-nol-value='git-github.account 7']");
    await untilAsync(() => dialog.text(".status") !== "Reading the repositories…");
    dialog.type(".filter", "nothing");

    expect(texts.slice(0, 1)).toEqual(["GitHub isn't reachable."]);
    expect(texts[1]).toMatch(/^GitHub's rate limit/u);
    expect(texts.slice(2)).toEqual(["The repositories couldn't be read.", "Sign in to this account again to list its repositories.", "This account has no repositories.",
      "Showing the first 2; to clone another, enter its URL."]);
    expect([searching, dialog.text(".status")]).toEqual(["Searching all of the account's repositories…", "No repository matches."]);
  });

  it("reads the list again on Refresh, fresh from the host, off while it reads, dropping the pick", async () => {
    const host: FakeWindowPartContext = new FakeWindowPartContext();
    const requests: Requests = new Requests(host, { "git-github.readRepositories": new HostRepositoryList([site, api], false).toJson() });
    provideAccounts(host, signal([signedIn("7", "team")]));
    const dialog: Opened = open(new FakeWindowPartContext());
    const first: Held = requests.hold("git-github.readRepositories");
    dialog.click("[data-nol-value='git-github.account 7']");
    const reading: boolean = dialog.isOff(".refresh");
    first.resolve(new HostRepositoryList([site], false).toJson());
    await untilAsync(() => dialog.texts(".repository").length === 1);
    dialog.clickRow(0);
    const picked: readonly unknown[] = [dialog.isOff(".refresh"), dialog.find(".refresh").getAttribute("aria-label"), dialog.texts(".repository[aria-selected=true] .name")];

    dialog.click(".refresh");
    const again: readonly unknown[] = [dialog.isOff(".refresh"), dialog.text(".status"), dialog.texts(".repository").length];
    await untilAsync(() => dialog.texts(".repository").length === 2);

    expect([reading, picked, again]).toEqual([true, [false, "Refresh the list", ["site"]], [true, "Reading the repositories…", 0]]);
    expect([dialog.texts(".repository .name"), dialog.texts(".repository[aria-selected=true]"), dialog.value(".path"), host.callsOf("requestAsync").map(t => t[1])])
      .toEqual([["site", "api"], [], "", [{ account: 7, isFresh: false }, { account: 7, isFresh: true }]]);
  });

  it("searches the account's whole list for a filter once its first rows may not hold every repository, after a pause in the typing, keeping the pick and the latest text's answer", async () => {
    const host: FakeWindowPartContext = new FakeWindowPartContext();
    const website: HostRepository = new HostRepository("team/website", "https://github.com/team/website.git", false, null, "team", true);
    const answers: Readonly<Record<string, JsonValue | Error>> = {
      site: new HostRepositoryList([new HostRepository("team/site", "https://github.com/team/site.git", false, null, "team", false)], false).toJson(),
      web: new HostRepositoryList([website], false).toJson(),
      gone: new HostRepositoryList([], true).toJson(),
      none: new HostRepositoryList([], false).toJson(),
      fail: new RuntimeRequestException(DesktopCode.Unavailable, "GitHub isn't reachable."),
      more: new HostRepositoryList([website], true).toJson()
    };
    const requests: Requests = new Requests(host, { "git-github.readRepositories": new HostRepositoryList([site, api], true).toJson(),
      "git-github.searchRepositories": params => answers[Object.isObject(params) && "text" in params && Object.isString(params["text"]) ? params["text"] : ""] ?? null });
    provideAccounts(host, signal([signedIn("7", "team")]));
    const dialog: Opened = open(new FakeWindowPartContext());
    dialog.click("[data-nol-value='git-github.account 7']");
    await untilAsync(() => dialog.texts(".repository").length === 2);
    dialog.clickRow(0);

    dialog.type(".filter", "s");
    dialog.type(".filter", "site");
    const searching: readonly unknown[] = [dialog.text(".status"), dialog.texts(".repository .name"), searchesOf(host).length];
    await untilAsync(() => Object.isNull(dialog.text(".status")));
    const found: readonly unknown[] = [dialog.texts(".repository .name"), dialog.texts(".repository[aria-selected=true] .name")];
    const stale: Held = requests.hold("git-github.searchRepositories");
    dialog.type(".filter", "we");
    await untilAsync(() => searchesOf(host).length === 2);
    dialog.type(".filter", "web");
    await untilAsync(() => dialog.texts(".repository .name").includes("website"));
    stale.resolve(new HostRepositoryList([site], false).toJson());
    await stale.promise;
    tick();
    const latest: readonly unknown[] = [dialog.texts(".repository .name"), dialog.texts(".repository .fork")];
    const statuses: (string | null)[] = [];
    for (const text of ["gone", "none", "fail", "more"]) {
      dialog.type(".filter", text);
      await untilAsync(() => dialog.text(".status") !== "Searching all of the account's repositories…");
      statuses.push(dialog.text(".status"));
    }

    expect([searching, found, latest]).toEqual([["Searching all of the account's repositories…", ["site"], 0], [["site"], ["site"]],
      [["website"], ["Fork"]]]);
    expect(statuses).toEqual(["No repository among the ones searched matches; to clone another, enter its URL.", "No repository matches.", "GitHub isn't reachable.",
      "Showing the first 1; to clone another, enter its URL."]);
    expect(searchesOf(host)).toEqual(["site", "we", "web", "gone", "none", "fail", "more"].map(text => ({ account: 7, text })));
  });

  it("asks for the search only once the filter has rested for 400 ms, starting the wait again at each change", async () => {
    const host: FakeWindowPartContext = new FakeWindowPartContext();
    new Requests(host, { "git-github.readRepositories": new HostRepositoryList([site, api], true).toJson(),
      "git-github.searchRepositories": new HostRepositoryList([], false).toJson() });
    provideAccounts(host, signal([signedIn("7", "team")]));
    const dialog: Opened = open(new FakeWindowPartContext());
    dialog.click("[data-nol-value='git-github.account 7']");
    await untilAsync(() => dialog.texts(".repository").length === 2);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });

    dialog.type(".filter", "s");
    vi.advanceTimersByTime(399);
    const early: number = searchesOf(host).length;
    dialog.type(".filter", "si");
    vi.advanceTimersByTime(399);
    const restarted: number = searchesOf(host).length;
    vi.advanceTimersByTime(1);

    expect([early, restarted, searchesOf(host)]).toEqual([0, 0, [{ account: 7, text: "si" }]]);
  });

  it("searches nothing for a list that holds every repository, and drops an answer that comes once another account is chosen", async () => {
    const host: FakeWindowPartContext = new FakeWindowPartContext();
    const requests: Requests = new Requests(host, { "git-github.readRepositories": params => new HostRepositoryList([site],
      Object.isObject(params) && "account" in params && params["account"] === 7).toJson() });
    provideAccounts(host, signal([signedIn("7", "team"), signedIn("8", "kim")]));
    const dialog: Opened = open(new FakeWindowPartContext());
    dialog.click("[data-nol-value='git-github.account 8']");
    await untilAsync(() => dialog.texts(".repository").length === 1);
    dialog.type(".filter", "nothing");
    const whole: string | null = dialog.text(".status");
    dialog.click("[data-nol-value='git-github.account 7']");
    await untilAsync(() => dialog.texts(".repository").length === 0);
    const held: Held = requests.hold("git-github.searchRepositories");
    await untilAsync(() => searchesOf(host).length === 1);
    dialog.click("[data-nol-value='git-github.account 8']");
    held.resolve(new HostRepositoryList([api], false).toJson());
    await held.promise;
    tick();
    dialog.click("[data-nol-value='git-github.account 7']");

    expect([whole, dialog.text(".status"), dialog.texts(".repository"), searchesOf(host)]).toEqual(["No repository matches.",
      "Searching all of the account's repositories…", [], [{ account: 7, text: "nothing" }]]);
  });

  it("shows only the URL tab for a host without the list, and goes back to it once the chosen account signs out", async () => {
    const plain: FakeWindowPartContext = new FakeWindowPartContext();
    provideAccounts(plain, signal([signedIn("3", "kim")]), [GitHostFeature.PullRequests]);
    const host: FakeWindowPartContext = new FakeWindowPartContext();
    new Requests(host, { "git-github.readRepositories": new HostRepositoryList([site], false).toJson() });
    const cards: WritableSignal<readonly GitHostCard[]> = signal([signedIn("7", "octocat")]);
    provideAccounts(host, cards);
    const dialog: Opened = open(new FakeWindowPartContext());

    const pills: readonly string[] = dialog.texts("[role=radio]");
    dialog.click("[data-nol-value='git-github.account 7']");
    await untilAsync(() => dialog.texts(".repository").length === 1);
    cards.set([]);
    tick();

    expect([pills, dialog.has("nol-choice-pills"), dialog.has(".url"), dialog.has(".filter")]).toEqual([["URL", "octocat · GitHub"], false, true, false]);
  });
});
