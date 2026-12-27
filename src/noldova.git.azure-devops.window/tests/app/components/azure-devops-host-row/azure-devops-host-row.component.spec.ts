/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { FailureCode, NotificationPost, NotificationSeverity, QualifiedName } from "@noldova/desktop.protocol";
import { LinkPlace, NotificationHandle, RuntimeRequestException, WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { AzureDevOpsNames } from "@noldova/git.azure-devops.protocol";
import { AccountPick, BranchPullRequest, BranchQuery, CheckState, HostAccount, HostAccountEntry, HostAccountList, HostChanges, HostCheck, HostItem,
  HostReference, HostSignIn, ReferenceKind, ReferenceState, RepositoryAccount, RepositoryQuery, SignInFailure, SignInState } from "@noldova/git.hosting.protocol";
import { GitRemote, RemoteTransport } from "@noldova/git.protocol";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AzureDevOpsHostRowComponent } from "../../../../src/app/components/azure-devops-host-row/azure-devops-host-row.component.ts";
import { AzureDevOpsAccountList } from "../../../../src/app/services/azure-devops-account-list.ts";
import { RequestAnswers } from "../../../fixtures/request-answers.fixture.ts";
import { SystemFixture } from "../../../fixtures/system.fixture.ts";
import { UnhandledRejections } from "../../../fixtures/unhandled-rejections.fixture.ts";
import { WindowFailure } from "../../../fixtures/window-failure.fixture.ts";

interface IStateLook {
  readonly state: ReferenceState;
  readonly label: string;
  readonly icon: string;
  readonly closedAt: number | null;
}

const HEAD: string = "0123456789abcdef0123456789abcdef01234567";
const OTHER_HEAD: string = "fedcba9876543210fedcba9876543210fedcba98";
const REPOSITORY: string = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
const remote: GitRemote = new GitRemote("origin", "dev.azure.com", "fabrikam/web/_git/site", RemoteTransport.Https);
const signedIn: HostSignIn = HostSignIn.signedIn(new HostAccount("monalisa@example.com", "Mona Lisa", null, []));
const lee: HostSignIn = HostSignIn.signedIn(new HostAccount("lee@example.com", null, null, []));
const kim: HostSignIn = HostSignIn.signedIn(new HostAccount("kim@example.com", null, null, []));
const repository: RepositoryQuery = new RepositoryQuery("dev.azure.com", "fabrikam/web/_git/site");
const pullRequest: HostItem = new HostItem(new HostReference("git-azure-devops", "fabrikam", REPOSITORY, 7), ReferenceKind.PullRequest, ReferenceState.Open,
  "Sample pull request title", "https://dev.azure.com/fabrikam/web/_git/site/pullrequest/7", null, 1_800_000_000_000, null, 0,
  HostChanges.uncounted("feature/readme", "main", HEAD));
const builds: string = "https://dev.azure.com/fabrikam/web/_build/results?buildId=";
const checks: readonly HostCheck[] = [
  new HostCheck("Linux x64", CheckState.Succeeded, `${builds}1`),
  new HostCheck("Work items linked", CheckState.Neutral, null),
  new HostCheck("macOS arm64", CheckState.Running, `${builds}2`),
  new HostCheck("Pages", CheckState.Queued, `${builds}3`),
  new HostCheck("Minimum number of reviewers", CheckState.Failed, null)
];
const answer: BranchPullRequest = new BranchPullRequest(pullRequest, checks);
const none: BranchPullRequest = new BranchPullRequest(null, []);
const finished: BranchPullRequest = new BranchPullRequest(pullRequest, [new HostCheck("Linux x64", CheckState.Succeeded, `${builds}1`)]);
const looks: readonly IStateLook[] = [
  { state: ReferenceState.Open, label: "Active", icon: "merge", closedAt: null },
  { state: ReferenceState.Draft, label: "Draft", icon: "draft", closedAt: null },
  { state: ReferenceState.Merged, label: "Completed", icon: "check_circle", closedAt: 1_800_000_360_000 },
  { state: ReferenceState.Closed, label: "Abandoned", icon: "block", closedAt: 1_800_000_360_000 }
];
const boardsText: string = " My work items";
const signedOutText: string = "key Sign in in Settings → Accounts and hosts to see this branch's pull request and its checks." + boardsText;
const fabrikamSignedOutText: string = "key Sign in to fabrikam in Settings → Accounts and hosts to see this branch's pull request and its checks." + boardsText;
const bareNoneText: string = "merge No pull request for this branch";
const noneText: string = bareNoneText + boardsText;
const readingText: string = "Reading this branch's pull request on Azure DevOps." + boardsText;

function accountsOf(...entries: readonly (readonly [HostSignIn, string])[]): HostAccountList {
  return new HostAccountList(entries.map(([signIn, organization], i) => new HostAccountEntry(i + 1, signIn,
    signIn.state === SignInState.SignedOut ? null : `dev.azure.com/${organization}`)));
}

function menuRows(): string[][] {
  return [...document.querySelectorAll<HTMLElement>("button[nol-menu-item]")].map(t => [t.querySelector(".nol-menu-item-label")?.textContent?.trim() ?? "",
    t.getAttribute("aria-checked") ?? ""]);
}

function wordsOf(node: Node): string {
  const words: string[] = [];
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); !Object.isNull(text); text = walker.nextNode())
    words.push((text.textContent ?? "").trim());
  return words.filter(t => t.length > 0).join(" ").replace(/\s+/g, " ");
}

class Page {
  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public readonly browser = { placeFor: (): LinkPlace => LinkPlace.InApp, openAsync: (): Promise<void> => Promise.resolve() };
  public readonly requests: RequestAnswers = new RequestAnswers(this.context);
  public readonly shown: WritableSignal<boolean> = signal<boolean>(true);
  public fixture: ComponentFixture<AzureDevOpsHostRowComponent> | null = null;

  public get element(): HTMLElement {
    const element = this.fixture?.nativeElement;
    if (!(element instanceof HTMLElement))
      throw new Error("The page isn't open.");
    return element;
  }

  public get text(): string {
    return wordsOf(this.element);
  }

  public get logs(): readonly unknown[] {
    return this.context.callsOf("log").map(t => t[0]);
  }

  public get links(): readonly unknown[] {
    return this.context.callsOf("openLinkAsync").map(t => t[0]);
  }

  public get places(): readonly unknown[] {
    return this.context.callsOf("openLinkAsync").map(t => {
      const options = t[1];
      return Object.isObject(options) && "place" in options ? options.place : this.browser.placeFor();
    });
  }

  public registerInAppBrowser(): void {
    this.context.registerInAppBrowser(this.browser);
  }

  public async openAsync(first: HostSignIn | null, branch: string | null = "feature/readme", where: GitRemote = remote): Promise<this> {
    this.create(first, branch, where);
    await this.settleAsync();
    return this;
  }

  public create(first: HostSignIn | null, branch: string | null = "feature/readme", where: GitRemote = remote): void {
    if (!Object.isNull(first))
      this.requests.answer(AzureDevOpsNames.readSignInMethod, first.toJson());
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: this.context }, { provide: WindowPartTokens.shown, useValue: this.shown }] });
    this.fixture = TestBed.createComponent(AzureDevOpsHostRowComponent);
    this.fixture.componentRef.setInput("folder", "/work/site");
    this.fixture.componentRef.setInput("branch", branch);
    this.fixture.componentRef.setInput("head", HEAD);
    this.fixture.componentRef.setInput("remote", where);
    this.fixture.autoDetectChanges();
  }

  public untilAsync(done: () => boolean): Promise<void> {
    if (done())
      return Promise.resolve();
    return new Promise(resolve => {
      const observer: MutationObserver = new MutationObserver(() => {
        if (!done())
          return;
        observer.disconnect();
        resolve();
      });
      observer.observe(document.body, { attributes: true, characterData: true, childList: true, subtree: true });
    });
  }

  public async settleAsync(): Promise<void> {
    await this.fixture?.whenStable();
    this.fixture?.detectChanges();
    await this.fixture?.whenStable();
  }

  public async setAsync(name: string, value: unknown): Promise<void> {
    this.fixture?.componentRef.setInput(name, value);
    await this.settleAsync();
  }

  public texts(selector: string): string[] {
    return [...this.element.querySelectorAll(selector)].map(wordsOf);
  }

  public find(selector: string): HTMLElement {
    const found = this.element.querySelector(selector);
    if (!(found instanceof HTMLElement))
      throw new Error(`Nothing matches ${selector}.`);
    return found;
  }

  public async clickAsync(label: string): Promise<void> {
    const found = [...this.element.querySelectorAll("button")].find(t => (t.textContent ?? "").includes(label) || t.getAttribute("aria-label") === label);
    if (Object.isUndefined(found))
      throw new Error(`No button reads ${label}.`);
    found.click();
    await this.settleAsync();
  }

  public async clickElementAsync(selector: string): Promise<void> {
    this.find(selector).click();
    await this.settleAsync();
  }
}

describe("AzureDevOpsHostRowComponent", () => {
  it("reads the branch's pull request for the remote's repository, the branch and HEAD, once signed in", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);

    expect(page.requests.methods).toEqual([AzureDevOpsNames.readSignInMethod, AzureDevOpsNames.readBranchPullRequestMethod]);
    expect(page.requests.payloads).toEqual([null, new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/readme", HEAD).toJson()]);
    expect(page.texts(".title")).toEqual(["!7 Sample pull request title"]);
    expect([page.find(".state").getAttribute("aria-label"), page.find(".state").textContent?.trim()]).toEqual(["Active", "merge"]);
  });

  it.each([
    ["decoded", new GitRemote("origin", "dev.azure.com", "fabrikam/Sample Project/_git/site", RemoteTransport.Https), "dev.azure.com", "fabrikam/Sample%20Project/_git/site"],
    ["encoded", new GitRemote("origin", "ssh.dev.azure.com", "v3/fabrikam/Sample%20Project/site", RemoteTransport.Ssh), "ssh.dev.azure.com",
      "v3/fabrikam/Sample%20Project/site"]
  ])("reads the pull request of a repository whose project's name has a space, from a remote that gives it %s", async (_kind, where, host, path) => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn, "feature/readme", where);

    expect(page.requests.payloads).toEqual([null, new BranchQuery(host, path, "feature/readme", HEAD).toJson()]);
    expect(page.texts(".title")).toEqual(["!7 Sample pull request title"]);
  });

  it.each(looks)("names a pull request in the $state state with Azure DevOps' label and its icon", async ({ state, label, icon, closedAt }) => {
    const page = new Page();
    const item = new HostItem(pullRequest.reference, ReferenceKind.PullRequest, state, pullRequest.title, pullRequest.url, null, pullRequest.createdAt, closedAt, 0,
      pullRequest.changes);
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, new BranchPullRequest(item, []).toJson());
    await page.openAsync(signedIn);

    expect([page.find(".state").getAttribute("aria-label"), page.find(".state").textContent?.trim()]).toEqual([label, icon]);
  });

  it("lists the builds and policies worst first, each with its state and icon, and failed and passed ones in their colours' classes", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);

    expect(page.texts(".check")).toEqual(["cancel Minimum number of reviewers Failed", "macOS arm64 Running", "radio_button_unchecked Pages Queued",
      "check_circle Linux x64 Passed", "block Work items linked Neutral"]);
    expect([...page.element.querySelectorAll(".check")].map(t => !Object.isNull(t.querySelector("nol-spinner.check-icon"))))
      .toEqual([false, true, false, false, false]);
    expect([...page.element.querySelectorAll(".check")].map(t => [t.classList.contains("failed"), t.classList.contains("ok")]))
      .toEqual([[true, false], [false, false], [false, false], [false, true], [false, false]]);
    expect(page.texts("button.name")).toEqual(["macOS arm64", "Pages", "Linux x64"]);
    expect(page.texts("span.name")).toEqual(["Minimum number of reviewers", "Work items linked"]);
  });

  it("opens the pull request from its title and its open button, and a build from its name, where the Links setting says, and says, logs and opens again a link that doesn't open", async () => {
    const page = new Page();
    page.registerInAppBrowser();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    page.context.answer("openLinkAsync", async () => undefined);
    await page.openAsync(signedIn);

    await page.clickElementAsync(".title");
    await page.clickAsync("Open in Azure DevOps");
    await page.clickElementAsync("button.name");
    page.context.answer("openLinkAsync", async () => {
      throw new WindowFailure("The link was refused.");
    });
    await page.clickElementAsync(".title");
    const failed = page.texts("[role=alert]");
    page.context.answer("openLinkAsync", async () => undefined);
    await page.clickAsync("Open the page again");

    expect(page.links).toEqual([pullRequest.url, pullRequest.url, `${builds}2`, pullRequest.url, pullRequest.url]);
    expect(page.places).toEqual([LinkPlace.InApp, LinkPlace.InApp, LinkPlace.InApp, LinkPlace.InApp, LinkPlace.InApp]);
    expect(failed).toEqual(["error The page couldn't be opened; the app's log has the details. Open the page again"]);
    expect([page.element.querySelector("[role=alert]"), page.texts(".title")]).toEqual([null, ["!7 Sample pull request title"]]);
    expect(page.logs).toEqual([`The Azure DevOps module couldn't open ${pullRequest.url}: WindowFailure: The link was refused.`]);
  });

  it("shows a pull request with no checks without a checks list", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, new BranchPullRequest(pullRequest, []).toJson());
    await page.openAsync(signedIn);

    expect([page.texts(".title"), page.element.querySelector(".checks")]).toEqual([["!7 Sample pull request title"], null]);
  });

  it("says the branch has no pull request when Azure DevOps has none", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, none.toJson());
    await page.openAsync(signedIn);

    expect(page.text).toBe(noneText);
  });

  it("says a detached HEAD has no pull request, without asking", async () => {
    const page = new Page();
    await page.openAsync(signedIn, null);

    expect([page.text, page.requests.methods]).toEqual([noneText, [AzureDevOpsNames.readSignInMethod]]);
  });

  it("doesn't ask for a remote with no host or path", async () => {
    const page = new Page();
    await page.openAsync(signedIn, "feature/readme", new GitRemote("origin", null, null, RemoteTransport.Other));

    expect([page.text, page.requests.methods]).toEqual([bareNoneText, [AzureDevOpsNames.readSignInMethod]]);
  });

  it("says to sign in in Settings when signed out, offers no button but the project's boards and asks nothing more", async () => {
    const page = new Page();
    await page.openAsync(HostSignIn.signedOut(SignInFailure.Revoked));

    expect([page.text, page.element.querySelectorAll("button:not(.board)").length, page.requests.methods]).toEqual([signedOutText, 0,
      [AzureDevOpsNames.readSignInMethod]]);
  });

  it("says it is reading until Azure DevOps answers", async () => {
    const page = new Page();
    const release = page.requests.hold(AzureDevOpsNames.readBranchPullRequestMethod);
    page.create(signedIn);
    await page.requests.askedAsync(2);
    await page.untilAsync(() => page.text === readingText);
    const reading = [page.requests.methods, page.text, page.find(".notice").getAttribute("aria-busy")];
    release(answer.toJson());
    await page.settleAsync();

    expect(reading).toEqual([[AzureDevOpsNames.readSignInMethod, AzureDevOpsNames.readBranchPullRequestMethod], readingText, "true"]);
    expect(page.texts(".title")).toEqual(["!7 Sample pull request title"]);
  });

  it("says it is reading while the sign-in is still unknown", async () => {
    const page = new Page();
    const release = page.requests.hold(AzureDevOpsNames.readSignInMethod);
    page.create(null);

    await page.requests.askedAsync(1);
    await page.untilAsync(() => page.text === readingText);
    release(HostSignIn.signedOut().toJson());
    await page.settleAsync();
    expect(page.text).toBe(signedOutText);
  });

  it("says it waits for the system's keyring, without pointing at a sign-in, and reads the pull request by itself once the keyring answers", async () => {
    SystemFixture.show("Linux");
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(HostSignIn.restoring());
    const waiting = [page.text, page.requests.methods];
    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, signedIn.toJson());
    await page.settleAsync();

    expect(waiting).toEqual(["Waiting for the system's keyring, where your Azure DevOps sign-\u2060in is kept." + boardsText, [AzureDevOpsNames.readSignInMethod]]);
    expect(page.texts(".title")).toEqual(["!7 Sample pull request title"]);
  });

  it("waits for the keyring too while only an added account is still read from it, and says to sign in once that one has none", async () => {
    SystemFixture.show("Linux");
    const page = new Page();
    AzureDevOpsAccountList.show(page.context, accountsOf([kim, "contoso"], [HostSignIn.restoring(), "fabrikam"]));
    await page.openAsync(kim);
    const waiting = page.text;
    AzureDevOpsAccountList.show(page.context, accountsOf([kim, "contoso"], [HostSignIn.signedOut(), "fabrikam"]));
    await page.settleAsync();

    expect([waiting, page.text]).toEqual(["Waiting for the system's keyring, where your Azure DevOps sign-\u2060in is kept." + boardsText, fabrikamSignedOutText]);
  });

  it("reads again when the branch or HEAD changes, and drops an answer for a branch it has left", async () => {
    const page = new Page();
    const release = page.requests.hold(AzureDevOpsNames.readBranchPullRequestMethod);
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, none.toJson(), answer.toJson());
    page.create(signedIn);
    await page.requests.askedAsync(2);
    page.fixture?.componentRef.setInput("branch", "feature/other");
    await page.untilAsync(() => page.text === noneText);
    release(answer.toJson());
    await page.settleAsync();
    const left = page.text;
    await page.setAsync("head", OTHER_HEAD);

    expect(left).toBe(noneText);
    expect(page.requests.payloads.slice(1)).toEqual([
      new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/readme", HEAD).toJson(),
      new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/other", HEAD).toJson(),
      new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/other", OTHER_HEAD).toJson()
    ]);
    expect(page.texts(".title")).toEqual(["!7 Sample pull request title"]);
  });

  it("asks nothing again and keeps the card for a new but equal remote", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);
    await page.setAsync("remote", new GitRemote("origin", "dev.azure.com", "fabrikam/web/_git/site", RemoteTransport.Https));

    expect([page.requests.methods, page.texts(".title")]).toEqual([[AzureDevOpsNames.readSignInMethod, AzureDevOpsNames.readBranchPullRequestMethod],
      ["!7 Sample pull request title"]]);
  });

  it("opens the remote's project's work items from the line under the row, signed in or out, and shows no line for a remote naming no project",
    async () => {
    const page = new Page();
    await page.openAsync(HostSignIn.signedOut(), "feature/readme", new GitRemote("origin", "dev.azure.com", "fabrikam/Sample%20Project/_git/site",
      RemoteTransport.Https));

    expect([page.texts(".boards .board"), page.find(".boards").getAttribute("aria-label")]).toEqual([["My work items"], "The project's boards"]);
    page.find(".board").click();
    expect(page.context.callsOf("openDocument")).toEqual([["git-azure-devops.workItems", "fabrikam/Sample%20Project", "My work items"]]);
    await page.setAsync("remote", new GitRemote("origin", null, null, RemoteTransport.Other));
    expect(page.element.querySelector(".boards")).toBeNull();
  });

  it("asks nothing for a new remote while signed out", async () => {
    const page = new Page();
    await page.openAsync(HostSignIn.signedOut());
    await page.setAsync("remote", new GitRemote("origin", "fabrikam.visualstudio.com", "web/_git/site", RemoteTransport.Https));

    expect(page.requests.methods).toEqual([AzureDevOpsNames.readSignInMethod]);
  });

  it("keeps the pull request shown, marked busy, while it reads again for a new HEAD", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    const release = page.requests.hold(AzureDevOpsNames.readBranchPullRequestMethod);
    await page.openAsync(signedIn);
    const shown = page.element.querySelector(".pr")?.getAttribute("aria-busy");
    page.fixture?.componentRef.setInput("head", OTHER_HEAD);
    await page.requests.askedAsync(3);
    await page.untilAsync(() => page.element.querySelector(".pr")?.getAttribute("aria-busy") === "true");
    const reading = page.texts(".title");
    release(answer.toJson());
    await page.settleAsync();

    expect([shown, reading, page.element.querySelector(".pr")?.getAttribute("aria-busy")]).toEqual([null, ["!7 Sample pull request title"], null]);
  });

  it("drops the card once a new HEAD reads no pull request", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, none.toJson());
    await page.setAsync("head", OTHER_HEAD);

    expect(page.text).toBe(noneText);
  });

  it("drops a sign-in answer that a newer sign-in change overtook", async () => {
    const page = new Page();
    const release = page.requests.hold(AzureDevOpsNames.readSignInMethod);
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    page.create(null);
    await page.requests.askedAsync(1);
    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, signedIn.toJson());
    release(HostSignIn.signedOut().toJson());
    await page.settleAsync();

    expect(page.texts(".title")).toEqual(["!7 Sample pull request title"]);
  });

  it("drops a failure for a branch it has left", async () => {
    const page = new Page();
    const reject = page.requests.holdFailure(AzureDevOpsNames.readBranchPullRequestMethod);
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    page.create(signedIn);
    await page.requests.askedAsync(2);
    page.fixture?.componentRef.setInput("branch", "feature/other");
    await page.untilAsync(() => page.texts(".title")[0] === "!7 Sample pull request title");
    reject(new WindowFailure("Azure DevOps didn't answer."));
    await page.settleAsync();

    expect([page.element.querySelector("[role=alert]"), page.texts(".title")]).toEqual([null, ["!7 Sample pull request title"]]);
  });

  describe("while a check runs", () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("reads the pull request again, fresh, every 20 seconds until every check has finished, waiting as long as a rate limit asks, on the window's focus too, and keeping the checks shown",
      async () => {
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      const page = new Page();
      page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, finished.toJson(), answer.toJson());
      await page.openAsync(signedIn);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      await vi.advanceTimersByTimeAsync(20_000);
      page.requests.fail(AzureDevOpsNames.readBranchPullRequestMethod, new RuntimeRequestException(FailureCode.Unavailable,
        "Azure DevOps is limiting this account's requests.", { rateLimitedUntil: Date.now() + 300_000 }));
      page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, finished.toJson());

      window.dispatchEvent(new Event("focus"));
      await page.untilAsync(() => page.texts(".check").includes("macOS arm64 Running"));
      await vi.advanceTimersByTimeAsync(20_000);
      await page.requests.askedAsync(4);
      await vi.advanceTimersByTimeAsync(279_000);
      window.dispatchEvent(new Event("focus"));
      const waited: number = page.requests.methods.filter(t => t === AzureDevOpsNames.readBranchPullRequestMethod).length;
      const shown: number = page.texts(".check").length;
      await vi.advanceTimersByTimeAsync(1_000);
      await page.untilAsync(() => page.texts(".check").length === 1);
      await vi.advanceTimersByTimeAsync(120_000);

      const fresh: BranchQuery = new BranchQuery("dev.azure.com", "fabrikam/web/_git/site", "feature/readme", HEAD, true);
      expect([waited, page.requests.methods.filter(t => t === AzureDevOpsNames.readBranchPullRequestMethod).length]).toEqual([3, 4]);
      expect(page.requests.payloads.slice(-3)).toEqual([fresh.toJson(), fresh.toJson(), fresh.toJson()]);
      expect([shown, page.texts(".check"), page.element.querySelector("[role=alert]")]).toEqual([5, ["check_circle Linux x64 Passed"], null]);
    });

    it("holds a read that comes due while the part is hidden, and the window's focus, until the part is shown again", async () => {
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      const page = new Page();
      page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, finished.toJson());
      page.requests.otherwise(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
      await page.openAsync(signedIn);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      await vi.advanceTimersByTimeAsync(20_000);
      window.dispatchEvent(new Event("focus"));
      await page.requests.askedAsync(3);

      page.shown.set(false);
      await vi.advanceTimersByTimeAsync(60_000);
      window.dispatchEvent(new Event("focus"));
      const hidden: number = page.requests.methods.filter(t => t === AzureDevOpsNames.readBranchPullRequestMethod).length;
      page.shown.set(true);
      await page.requests.askedAsync(4);

      expect([hidden, page.requests.methods.filter(t => t === AzureDevOpsNames.readBranchPullRequestMethod).length]).toEqual([2, 3]);
    });

    it("says Azure DevOps didn't answer when a fresh read fails with no pull request shown yet, still says so while it reads again 3 minutes later, and shows what answers", async () => {
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      const page = new Page();
      page.requests.fail(AzureDevOpsNames.readBranchPullRequestMethod, new WindowFailure("Azure DevOps didn't answer."));
      page.requests.fail(AzureDevOpsNames.readBranchPullRequestMethod, new WindowFailure("Azure DevOps didn't answer."));
      await page.openAsync(signedIn);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      await vi.advanceTimersByTimeAsync(20_000);

      window.dispatchEvent(new Event("focus"));
      await page.requests.askedAsync(3);
      const release = page.requests.hold(AzureDevOpsNames.readBranchPullRequestMethod);
      await vi.advanceTimersByTimeAsync(179_000);
      const early: number = page.requests.methods.filter(t => t === AzureDevOpsNames.readBranchPullRequestMethod).length;
      await vi.advanceTimersByTimeAsync(1_000);
      await page.requests.askedAsync(4);
      const failed: string[] = page.texts("[role=alert]");
      release(finished.toJson());
      await page.untilAsync(() => page.texts(".check").length === 1);

      expect([early, failed, page.texts("[role=alert]")]).toEqual([2,
        ["error Azure DevOps didn't answer. Try again to read this branch's pull request. Try again"], []]);
    });
  });

  it("says when Azure DevOps doesn't answer, and reads again on Try again", async () => {
    const page = new Page();
    page.requests.fail(AzureDevOpsNames.readBranchPullRequestMethod, new WindowFailure("Azure DevOps didn't answer."));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);
    const failed = page.texts("[role=alert]");
    await page.clickAsync("Try again");

    expect(failed).toEqual(["error Azure DevOps didn't answer. Try again to read this branch's pull request. Try again"]);
    expect(page.logs).toEqual([`The Azure DevOps module's ${AzureDevOpsNames.readBranchPullRequestMethod} request failed: WindowFailure: Azure DevOps didn't answer.`]);
    expect([page.element.querySelector("[role=alert]"), page.texts(".title")]).toEqual([null, ["!7 Sample pull request title"]]);
  });

  it("says when the sign-in can't be read, and reads it again on Try again", async () => {
    const page = new Page();
    page.requests.fail(AzureDevOpsNames.readSignInMethod, new WindowFailure("Azure DevOps didn't answer."));
    await page.openAsync(null);
    const failed = page.texts("[role=alert]");
    page.requests.answer(AzureDevOpsNames.readSignInMethod, HostSignIn.signedOut().toJson());
    await page.clickAsync("Try again");

    expect(failed).toEqual(["error Azure DevOps' sign-in didn't answer. Try again. Try again"]);
    expect([page.element.querySelector("[role=alert]"), page.text, page.requests.methods]).toEqual([null, signedOutText,
      [AzureDevOpsNames.readSignInMethod, AzureDevOpsNames.readSignInMethod]]);
    expect(page.logs).toEqual([`The Azure DevOps module's ${AzureDevOpsNames.readSignInMethod} request failed: WindowFailure: Azure DevOps didn't answer.`]);
  });

  it.each([
    ["the sign-in's read", AzureDevOpsNames.readSignInMethod, null],
    ["the pull request's read", AzureDevOpsNames.readBranchPullRequestMethod, signedIn]
  ])("passes on a failure of %s that isn't the window's, rather than saying Azure DevOps didn't answer", async (_, method, first) => {
    const page = new Page();
    const unexpected = new TypeError("Unexpected.");
    page.requests.fail(method, unexpected);
    const rejected = UnhandledRejections.nextAsync();
    await page.openAsync(first);

    expect(await rejected).toBe(unexpected);
    expect([page.logs, page.element.querySelector("[role=alert]")]).toEqual([[], null]);
  });

  it("passes on a failure to open the pull request that isn't the window's, rather than saying the page couldn't be opened", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);
    const unexpected = new TypeError("Unexpected.");
    page.context.answer("openLinkAsync", async () => {
      throw unexpected;
    });
    const rejected = UnhandledRejections.nextAsync();
    await page.clickElementAsync(".title");

    expect(await rejected).toBe(unexpected);
    expect([page.logs, page.element.querySelector("[role=alert]")]).toEqual([[], null]);
  });

  it("drops the notice of a page that didn't open once the sign-in's state changes, and keeps it for a change in the same state", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);
    page.context.answer("openLinkAsync", async () => {
      throw new WindowFailure("No browser.");
    });
    await page.clickElementAsync(".title");
    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, signedIn.toJson());
    await page.settleAsync();
    const kept = page.texts("[role=alert]");
    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedOut(SignInFailure.Revoked).toJson());
    await page.settleAsync();

    expect(kept).toEqual(["error The page couldn't be opened; the app's log has the details. Open the page again"]);
    expect([page.element.querySelector("[role=alert]"), page.text]).toEqual([null, signedOutText]);
  });

  it("drops a failure notice once the sign-in changes, and reads the pull request of the new sign-in", async () => {
    const page = new Page();
    page.requests.fail(AzureDevOpsNames.readSignInMethod, new WindowFailure("Azure DevOps didn't answer."));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(null);
    const failed = page.texts("[role=alert]");
    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, signedIn.toJson());
    await page.settleAsync();

    expect(failed).toEqual(["error Azure DevOps' sign-in didn't answer. Try again. Try again"]);
    expect([page.element.querySelector("[role=alert]"), page.texts(".title")]).toEqual([null, ["!7 Sample pull request title"]]);
  });

  it("reads the pull request once signed in, shows the signed-out notice again on a sign-out, and stops following the sign-in when it goes", async () => {
    const page = new Page();
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(HostSignIn.signedOut());
    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, signedIn.toJson());
    await page.settleAsync();
    const shown = page.texts(".title");
    page.context.raiseEvent(AzureDevOpsNames.signInChangedEvent, HostSignIn.signedOut().toJson());
    await page.settleAsync();
    const signedOut = page.text;
    page.fixture?.destroy();

    expect([shown, signedOut, page.context.activeCallsOf("onEvent").filter(t => t[0] === AzureDevOpsNames.signInChangedEvent).length])
      .toEqual([["!7 Sample pull request title"], signedOutText, 0]);
    expect(page.requests.methods).toEqual([AzureDevOpsNames.readSignInMethod, AzureDevOpsNames.readBranchPullRequestMethod]);
  });

  it("names the account it reads the repository with once several are signed in to its organization, and switches to another from its menu, reading the pull request again",
    async () => {
      const page = new Page();
      AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "fabrikam"], [lee, "fabrikam"], [kim, "contoso"]));
      page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson(), none.toJson());
      page.requests.answer(AzureDevOpsNames.readRepositoryAccountMethod, new RepositoryAccount(2).toJson());
      page.requests.answer(AzureDevOpsNames.pickAccountMethod, new RepositoryAccount(1).toJson());
      await page.openAsync(signedIn);
      const shown = page.texts(".account .notice-text, .account button");

      await page.clickAsync("Switch account");
      await page.untilAsync(() => menuRows().length === 2);
      const menu = menuRows();
      document.querySelectorAll<HTMLElement>("button[nol-menu-item]")[0]?.click();
      await page.untilAsync(() => page.texts(".account .notice-text").join() === "Account: monalisa@example.com");
      await page.untilAsync(() => page.text.startsWith(bareNoneText));
      const payloadsOf = (method: string): unknown[] => page.requests.payloads.filter((_, i) => page.requests.methods[i] === method);

      expect([shown, menu]).toEqual([["Account: lee@example.com", "Switch account"], [["monalisa@example.com", "false"], ["lee@example.com", "true"]]]);
      expect([payloadsOf(AzureDevOpsNames.readRepositoryAccountMethod), payloadsOf(AzureDevOpsNames.pickAccountMethod)])
        .toEqual([[repository.toJson()], [new AccountPick("dev.azure.com", "fabrikam/web/_git/site", 1).toJson()]]);
      expect(page.requests.methods.filter(t => t === AzureDevOpsNames.readBranchPullRequestMethod)).toHaveLength(2);
    });

  it("matches the remote's organization to its accounts whatever the remote's case", async () => {
    const page = new Page();
    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "fabrikam"], [lee, "fabrikam"]));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    page.requests.answer(AzureDevOpsNames.readRepositoryAccountMethod, new RepositoryAccount(1).toJson());
    await page.openAsync(signedIn, "feature/readme", new GitRemote("origin", "dev.azure.com", "Fabrikam/web/_git/site", RemoteTransport.Https));
    await page.untilAsync(() => page.texts(".account .notice-text").length === 1);

    expect(page.texts(".account .notice-text")).toEqual(["Account: monalisa@example.com"]);
  });

  it("names no account, and asks for none, while only one is signed in to the remote's organization", async () => {
    const page = new Page();
    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "fabrikam"], [HostSignIn.signedOut(), "fabrikam"], [kim, "contoso"]));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);

    expect([page.element.querySelector(".account"), page.requests.methods]).toEqual([null,
      [AzureDevOpsNames.readSignInMethod, AzureDevOpsNames.readBranchPullRequestMethod]]);
  });

  it("names no account for a remote whose organization it can't read", async () => {
    const page = new Page();
    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "fabrikam"], [lee, "fabrikam"]));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn, "feature/readme", new GitRemote("origin", "dev.azure.com", null, RemoteTransport.Https));

    expect([page.element.querySelector(".account"), page.requests.methods.includes(AzureDevOpsNames.readRepositoryAccountMethod)]).toEqual([null, false]);
  });

  it("reads the pull request with an added account signed in to the remote's organization while the first is signed out, but not with one in another", async () => {
    const page = new Page();
    AzureDevOpsAccountList.show(page.context, accountsOf([HostSignIn.signedOut(), "fabrikam"], [lee, "fabrikam"]));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(HostSignIn.signedOut());
    const read = [page.texts(".title"), page.element.querySelector(".account")];
    TestBed.resetTestingModule();
    const other = new Page();
    AzureDevOpsAccountList.show(other.context, accountsOf([HostSignIn.signedOut(), "fabrikam"], [kim, "contoso"]));
    await other.openAsync(HostSignIn.signedOut());

    expect(read).toEqual([["!7 Sample pull request title"], null]);
    expect([other.text, other.requests.methods]).toEqual([fabrikamSignedOutText, [AzureDevOpsNames.readSignInMethod]]);
  });

  it("stays signed out for a fabrikam remote while the first account is signed in to contoso, naming fabrikam, and reads once an account signs in there", async () => {
    const page = new Page();
    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "contoso"]));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn);
    const before = [page.text, [...page.requests.methods]];
    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "contoso"], [lee, "fabrikam"]));
    await page.settleAsync();
    await Promise.allSettled(page.requests.answered);
    await page.settleAsync();

    expect(before).toEqual([fabrikamSignedOutText, [AzureDevOpsNames.readSignInMethod]]);
    expect([page.texts(".title"), page.element.querySelector(".account"), page.requests.methods])
      .toEqual([["!7 Sample pull request title"], null, [AzureDevOpsNames.readSignInMethod, AzureDevOpsNames.readBranchPullRequestMethod]]);
  });

  it("signs a contoso remote's row out once contoso's account signs out, though fabrikam's stays signed in", async () => {
    const page = new Page();
    const contoso: GitRemote = new GitRemote("origin", "dev.azure.com", "contoso/web/_git/site", RemoteTransport.Https);
    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "contoso"], [lee, "fabrikam"]));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    await page.openAsync(signedIn, "feature/readme", contoso);
    const before = page.texts(".title");
    AzureDevOpsAccountList.show(page.context, accountsOf([HostSignIn.signedOut(), "contoso"], [lee, "fabrikam"]));
    await page.settleAsync();

    expect([before, page.text]).toEqual([["!7 Sample pull request title"],
      "key Sign in to contoso in Settings → Accounts and hosts to see this branch's pull request and its checks." + boardsText]);
  });

  it("reads the account again when the accounts change, keeping the pull request when it stays the same, and drops the line once one is left", async () => {
    const page = new Page();
    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "fabrikam"], [lee, "fabrikam"]));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    page.requests.answer(AzureDevOpsNames.readRepositoryAccountMethod, new RepositoryAccount(2).toJson(), new RepositoryAccount(2).toJson());
    await page.openAsync(signedIn);

    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "fabrikam"], [lee, "fabrikam"], [kim, "fabrikam"]));
    await page.settleAsync();
    await Promise.allSettled(page.requests.answered);
    await page.settleAsync();
    const withThree = page.texts(".account .notice-text");
    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "fabrikam"]));
    await page.settleAsync();

    expect([withThree, page.element.querySelector(".account"), page.requests.methods.filter(t => t === AzureDevOpsNames.readBranchPullRequestMethod).length,
      page.requests.methods.filter(t => t === AzureDevOpsNames.readRepositoryAccountMethod).length]).toEqual([["Account: lee@example.com"], null, 1, 2]);
  });

  it("drops an account answer for a repository the row no longer shows", async () => {
    const page = new Page();
    const other: GitRemote = new GitRemote("origin", "dev.azure.com", "fabrikam/web/_git/other", RemoteTransport.Https);
    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "fabrikam"], [lee, "fabrikam"]));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson(), answer.toJson());
    const release = page.requests.hold(AzureDevOpsNames.readRepositoryAccountMethod);
    page.requests.answer(AzureDevOpsNames.readRepositoryAccountMethod, new RepositoryAccount(1).toJson());
    page.create(signedIn);
    while (!page.requests.methods.includes(AzureDevOpsNames.readRepositoryAccountMethod))
      await page.requests.askedAsync(page.requests.answered.length + 1);

    page.fixture?.componentRef.setInput("remote", other);
    while (page.requests.methods.filter(t => t === AzureDevOpsNames.readRepositoryAccountMethod).length < 2)
      await page.requests.askedAsync(page.requests.answered.length + 1);
    release(new RepositoryAccount(2).toJson());
    await Promise.allSettled(page.requests.answered);
    await page.settleAsync();

    expect([page.texts(".account .notice-text"), page.requests.methods.filter(t => t === AzureDevOpsNames.readBranchPullRequestMethod).length])
      .toEqual([["Account: monalisa@example.com"], 2]);
  });

  it.each([["answered", false], ["failed", true]] as const)("drops a switch %s for a repository the row no longer shows", async (_, fails) => {
    const page = new Page();
    const other: GitRemote = new GitRemote("origin", "dev.azure.com", "fabrikam/web/_git/other", RemoteTransport.Https);
    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "fabrikam"], [lee, "fabrikam"]));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson(), answer.toJson());
    page.requests.answer(AzureDevOpsNames.readRepositoryAccountMethod, new RepositoryAccount(2).toJson(), new RepositoryAccount(2).toJson());
    const fail = fails ? page.requests.holdFailure(AzureDevOpsNames.pickAccountMethod) : null;
    const release = fails ? null : page.requests.hold(AzureDevOpsNames.pickAccountMethod);
    await page.openAsync(signedIn);
    await page.clickAsync("Switch account");
    await page.untilAsync(() => menuRows().length === 2);
    document.querySelectorAll<HTMLElement>("button[nol-menu-item]")[0]?.click();
    while (!page.requests.methods.includes(AzureDevOpsNames.pickAccountMethod))
      await page.requests.askedAsync(page.requests.answered.length + 1);

    page.fixture?.componentRef.setInput("remote", other);
    while (page.requests.methods.filter(t => t === AzureDevOpsNames.readRepositoryAccountMethod).length < 2)
      await page.requests.askedAsync(page.requests.answered.length + 1);
    await page.requests.answered[page.requests.methods.lastIndexOf(AzureDevOpsNames.readRepositoryAccountMethod)];
    fail?.(new WindowFailure("Not connected."));
    release?.(new RepositoryAccount(1).toJson());
    await Promise.allSettled(page.requests.answered);
    await page.settleAsync();

    expect([page.texts(".account .notice-text"), page.element.querySelector("[role=alert]"),
      page.requests.methods.filter(t => t === AzureDevOpsNames.readBranchPullRequestMethod).length]).toEqual([["Account: lee@example.com"], null, 2]);
  });

  it("logs an account read that fails and names no account, and passes on a failure that isn't the window's", async () => {
    const page = new Page();
    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "fabrikam"], [lee, "fabrikam"]));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    page.requests.fail(AzureDevOpsNames.readRepositoryAccountMethod, new WindowFailure("Not connected."));
    await page.openAsync(signedIn);
    const failed = [page.element.querySelector(".account"), page.logs];
    TestBed.resetTestingModule();
    const unexpected = new TypeError("Unexpected.");
    const second = new Page();
    AzureDevOpsAccountList.show(second.context, accountsOf([signedIn, "fabrikam"], [lee, "fabrikam"]));
    second.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    second.requests.fail(AzureDevOpsNames.readRepositoryAccountMethod, unexpected);
    const rejected = UnhandledRejections.nextAsync();
    await second.openAsync(signedIn);

    expect(failed).toEqual([null, [`The Azure DevOps module's ${AzureDevOpsNames.readRepositoryAccountMethod} request failed: WindowFailure: Not connected.`]]);
    expect(await rejected).toBe(unexpected);
  });

  it("posts an error notification titled Switch account saying Azure DevOps didn't switch it, and logs why, when the pick fails, and passes on a failure that isn't the window's", async () => {
    const page = new Page();
    page.context.answer("postNotificationAsync", async () => await Promise.resolve(new NotificationHandle("n1", () => undefined)));
    AzureDevOpsAccountList.show(page.context, accountsOf([signedIn, "fabrikam"], [lee, "fabrikam"]));
    page.requests.answer(AzureDevOpsNames.readBranchPullRequestMethod, answer.toJson());
    page.requests.answer(AzureDevOpsNames.readRepositoryAccountMethod, new RepositoryAccount(2).toJson());
    page.requests.fail(AzureDevOpsNames.pickAccountMethod, new WindowFailure("Not connected."));
    const unexpected = new TypeError("Unexpected.");
    page.requests.fail(AzureDevOpsNames.pickAccountMethod, unexpected);
    await page.openAsync(signedIn);
    const pick = async (): Promise<void> => {
      await page.clickAsync("Switch account");
      await page.untilAsync(() => menuRows().length === 2);
      document.querySelectorAll<HTMLElement>("button[nol-menu-item]")[0]?.click();
      await page.settleAsync();
    };

    await pick();
    const failed = [page.context.callsOf("postNotificationAsync"), page.element.querySelector("[role=alert]"), page.logs];
    const rejected = UnhandledRejections.nextAsync();
    await pick();

    expect(failed).toEqual([[[new NotificationPost(QualifiedName.parse("git-azure-devops.actionFailed"), null, "Switch account",
      "Azure DevOps didn't switch the account. Try again.", NotificationSeverity.Error, null, [], null)]], null,
    [`The Azure DevOps module's ${AzureDevOpsNames.pickAccountMethod} request failed: WindowFailure: Not connected.`]]);
    expect(await rejected).toBe(unexpected);
    expect(page.context.callsOf("postNotificationAsync")).toHaveLength(1);
  });
});
