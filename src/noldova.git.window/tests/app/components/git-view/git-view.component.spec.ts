/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ApplicationRef, computed, ErrorHandler } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { CommandRun, DatePattern, FailureCode as DesktopCode, NotificationAction, QualifiedName } from "@noldova/desktop.protocol";
import { RuntimeRequestException, WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import type { JsonValue } from "@noldova/context.json";
import {
  ConflictKind, FailureCode, FileState, GitCode, GitJournal, GitJournalEntry, GitOperation, GitRemote, GitRepositoryScan, type GitStatus, OperationKind, RemoteTransport, ScanEnd, StatusUpstream,
  GitFailure, GitPathsParams, GitUndoParams, type StatusEntry, UndoMode
} from "@noldova/git.protocol";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { GitViewComponent } from "../../../../src/app/components/git-view/git-view.component.ts";
import { GitPart } from "../../../../src/app/enums/git-part.ts";
import { GitViewPhase } from "../../../../src/app/enums/git-view-phase.ts";
import { GitDiffTarget } from "../../../../src/app/models/git-diff-target.ts";
import { GitForcePushOffer } from "../../../../src/app/models/git-force-push-offer.ts";
import { GitFolder } from "../../../../src/app/services/git-folder.ts";
import { GitRecentRepositories } from "../../../../src/app/services/git-recent-repositories.ts";
import { GitResolving } from "../../../../src/app/services/git-resolving.ts";
import { GitViewCommands } from "../../../../src/app/services/git-view-commands.ts";
import { GitActionNotices } from "../../../../src/app/services/git-action-notices.ts";
import { GitViewOptions } from "../../../../src/app/services/git-view-options.ts";
import { Resources } from "../../../../src/resources.ts";
import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../../fixtures/git-held-requests.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import { UnhandledRejections } from "../../../fixtures/unhandled-rejections.fixture.ts";
import { WindowFailure } from "../../../fixtures/window-failure.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitViewComponent", () => {
  const clickAsync = async (view: GitViewFixture, button: string): Promise<void> => {
    await view.untilAsync(() => !view.find<HTMLButtonElement>(`.banner .${button}`).disabled);
    view.find<HTMLButtonElement>(`.banner .${button}`).click();
  };

  it("says there is no folder until the app gives one", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    view.folder.set(null);
    await view.waitForAsync(".empty");

    expect(view.texts(".empty-icon, .heading, .text")).toEqual(["folder_off", "No folder", "Open a folder to see its Git state."]);
    expect(view.all(".actions")).toHaveLength(0);
  });

  it("shows the kit's spinner while a folder's first status read runs, hidden for the kit's delay so a fast read never flashes it, then the changes in its place", async () => {
    const answers: Readonly<Record<string, JsonValue>> = { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers);
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.status"], answers);

    view.folder.set("/work/other");
    await view.waitForAsync(".loading > nol-spinner");
    const spinner: HTMLElement = view.find(".loading > nol-spinner");
    const pending: boolean = spinner.classList.contains("nol-reveal-pending");
    await view.untilAsync(() => !spinner.classList.contains("nol-reveal-pending"));
    const shown: readonly unknown[] = [spinner.getAttribute("role"), (spinner.textContent ?? "").trim(), view.state.phase()];
    await held.answerAsync("git.status", answers["git.status"] ?? null);
    await view.waitForAsync("nol-git-commit-card");

    expect([pending, shown, view.all(".loading > nol-spinner").length]).toEqual([true, ["status", "Reading the repository", GitViewPhase.Loading], 0]);
  });

  it("says the app's folder couldn't be read, with the provider's failure and no action", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    onTestFinished(GitFolder.provide(context, computed((): string => {
      throw new Error("No chat is shown.");
    })));
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
    const fixture: ComponentFixture<GitViewComponent> = TestBed.createComponent(GitViewComponent);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    await fixture.whenStable();

    expect([...element.querySelectorAll(".empty-icon, .heading, .text")].map(t => (t.textContent ?? "").trim()))
      .toEqual(["error", "The app's folder couldn't be read", "No chat is shown."]);
    expect(element.querySelectorAll(".show-details").length).toBe(0);
    expect([element.querySelectorAll(".actions").length, context.callsOf("requestAsync")]).toEqual([0, []]);
  });

  it("says the folder isn't a repository, looks once under it and offers what it finds, opening each ticked one in a tab of its own and never the folder", async () => {
    onTestFinished(() => GitRecentRepositories.forget(new Set(["/work/project", "/work/project/api"])));
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.NotRepository),
      "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, ["/work/project/api"]).toJson() }, ".empty");
    const dialogs = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("nol-git-repository-scan-dialog")];
    await Wait.until(() => dialogs().length === 1);
    TestBed.inject(ApplicationRef).tick();
    dialogs()[0]?.querySelector<HTMLButtonElement>(".open")?.click();
    await Wait.until(() => dialogs().length === 0);
    await view.state.refreshAsync();
    await Wait.until(() => view.context.callsOf("openDocument").length === 1);
    view.fixture.detectChanges();
    const scans: number = view.context.callsOf("requestAsync").filter(t => t[0] === "git.scanRepositories").length;

    expect([view.texts(".heading, .text"), scans, GitRecentRepositories.recent().filter(t => t.startsWith("/work/project")), view.context.callsOf("openDocument").map(t => [t[0], t[1]])])
      .toEqual([["Not a Git repository", "This folder, /work/project, isn't inside a Git repository. Choose from the repositories under it."], 1, ["/work/project/api"],
        [[Resources.historyDocumentName, "/work/project/api"]]]);
  });

  it("never looks under a folder that isn't a repository while the app doesn't take History, which is where the found repositories would open, and offers only Initialize", async () => {
    GitViewOptions.parts.set([GitPart.View]);
    onTestFinished(() => GitViewOptions.parts.set(null));
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.NotRepository),
      "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, ["/work/project/api"]).toJson() }, ".empty");
    view.fixture.detectChanges();
    const scans: number = view.context.callsOf("requestAsync").filter(t => t[0] === "git.scanRepositories").length;

    expect([view.texts(".heading, .text"), view.texts(".empty button"), scans, document.querySelectorAll("nol-git-repository-scan-dialog").length])
      .toEqual([["Not a Git repository", "This folder, /work/project, isn't inside a Git repository. Open a folder inside a repository, or initialize one here."],
        ["Initialize repository"], 0, 0]);
  });

  it("offers the repositories found again from the empty state once the dialog was cancelled, with no second look, less one removed since", async () => {
    const answers = { ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.NotRepository), "git.branches": GitFixtures.branches("main", ["main"]).toJson(),
      "git.scanRepositories": new GitRepositoryScan(ScanEnd.FolderLimit, ["/work/project/api", "/work/project/site"]).toJson() };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers, ".empty");
    const dialogs = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("nol-git-repository-scan-dialog")];
    await Wait.until(() => dialogs().length === 1);
    TestBed.inject(ApplicationRef).tick();
    dialogs()[0]?.querySelector<HTMLButtonElement>(".cancel")?.click();
    await Wait.until(() => dialogs().length === 0);
    await view.untilAsync(() => view.all(".open-found").length === 1);
    view.context.answer("requestAsync", async (method: string, params: unknown) => {
      if (method === "git.branches" && Object.isObject(params) && "folder" in params && params.folder === "/work/project/api")
        throw GitFixtures.failure(FailureCode.NotRepository);
      return GitFixtures.answerFor(answers, method);
    });
    view.find(".open-found").click();
    await Wait.until(() => dialogs().length === 1);
    TestBed.inject(ApplicationRef).tick();
    const listed: readonly string[] = [...(dialogs()[0]?.querySelectorAll(".repositories .name") ?? [])].map(t => (t.textContent ?? "").trim());
    dialogs()[0]?.querySelector<HTMLButtonElement>(".cancel")?.click();
    await Wait.until(() => dialogs().length === 0);
    const scans: number = view.context.callsOf("requestAsync").filter(t => t[0] === "git.scanRepositories").length;

    expect([view.texts(".open-found"), listed, scans, view.context.callsOf("openDocument").length]).toEqual([["Open the repositories found…"], ["site"], 1, 0]);
  });

  it("initializes the folder from its Not a Git repository state, once however often it's clicked, then watches it and shows its changes", async () => {
    let initialized: boolean = false;
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, []).toJson(),
      "git.watch": () => initialized ? null : GitFixtures.failure(FailureCode.NotRepository),
      "git.status": () => initialized ? GitFixtures.status().toJson() : GitFixtures.failure(FailureCode.NotRepository), "git.init": () => {
        initialized = true;
        return null;
      } }, ".empty");
    await view.untilAsync(() => view.all(".init-here").length === 1);
    const label: readonly string[] = view.texts(".init-here");
    view.find(".init-here").click();
    view.find(".init-here").click();
    await view.untilAsync(() => view.all(".body").length === 1);
    const callsOf = (method: string): readonly unknown[] => view.context.callsOf("requestAsync").filter(t => t[0] === method).map(t => t[1]);

    expect([label, callsOf("git.init"), callsOf("git.watch"), view.all(".empty").length])
      .toEqual([["Initialize repository"], [{ folder: GitFixtures.folder }], [{ folder: GitFixtures.folder }, { folder: GitFixtures.folder }], 0]);
  });

  it("watches the folder once when a window focus watched it while the init ran, so leaving it unwatches every watch", async () => {
    let watchable: boolean = false;
    let initialized: boolean = false;
    const answers = { ...GitFixtures.watching, "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, []).toJson(),
      "git.watch": () => watchable ? null : GitFixtures.failure(FailureCode.NotRepository),
      "git.status": () => initialized ? GitFixtures.status().toJson() : GitFixtures.failure(FailureCode.NotRepository) };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers, ".empty");
    await view.untilAsync(() => view.all(".init-here").length === 1);
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.init"], answers);
    const count = (method: string): number => view.context.callsOf("requestAsync").filter(t => t[0] === method).length;
    view.find(".init-here").click();
    await view.untilAsync(() => count("git.init") === 1);
    watchable = true;
    window.dispatchEvent(new Event("focus"));
    await view.untilAsync(() => count("git.watch") === 2 && count("git.status") === 2);
    initialized = true;
    await held.answerAsync("git.init", null);
    await view.untilAsync(() => view.state.phase() === GitViewPhase.Ready);
    view.folder.set(null);
    await view.untilAsync(() => count("git.unwatch") === 1);

    expect([count("git.watch"), count("git.unwatch")]).toEqual([2, 1]);
  });

  it("watches the folder again after the init when the watch a window focus sent during it is refused, so it follows the new repository", async () => {
    let initialized: boolean = false;
    const answers = { ...GitFixtures.watching, "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, []).toJson(),
      "git.watch": GitFixtures.failure(FailureCode.NotRepository),
      "git.status": () => initialized ? GitFixtures.status().toJson() : GitFixtures.failure(FailureCode.NotRepository) };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers, ".empty");
    await view.untilAsync(() => view.all(".init-here").length === 1);
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.init", "git.watch"], answers);
    const count = (method: string): number => view.context.callsOf("requestAsync").filter(t => t[0] === method).length;
    view.find(".init-here").click();
    await view.untilAsync(() => count("git.init") === 1);
    window.dispatchEvent(new Event("focus"));
    await view.untilAsync(() => count("git.watch") === 2);
    initialized = true;
    await held.answerAsync("git.init", null);
    await held.answerAsync("git.watch", GitFixtures.failure(FailureCode.NotRepository));
    await held.answerAsync("git.watch", null);
    await view.untilAsync(() => view.state.phase() === GitViewPhase.Ready);
    view.folder.set(null);
    await view.untilAsync(() => count("git.unwatch") === 1);

    expect([count("git.watch"), count("git.unwatch"), view.state.watchFailure()]).toEqual([3, 1, null]);
  });

  it.each([
    ["accepted", null],
    ["refused", GitFixtures.failure(FailureCode.NotRepository)]
  ])("watches the folder no more once it was left while the init's watch waited on the window focus's, which is then %s", async (_name, answer) => {
    const answers = { ...GitFixtures.watching, "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, []).toJson(),
      "git.watch": GitFixtures.failure(FailureCode.NotRepository), "git.status": GitFixtures.failure(FailureCode.NotRepository) };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers, ".empty");
    await view.untilAsync(() => view.all(".init-here").length === 1);
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.init", "git.watch"], answers);
    const count = (method: string): number => view.context.callsOf("requestAsync").filter(t => t[0] === method).length;
    view.find(".init-here").click();
    await view.untilAsync(() => count("git.init") === 1);
    window.dispatchEvent(new Event("focus"));
    await view.untilAsync(() => count("git.watch") === 2);
    await held.answerAsync("git.init", null);
    await Wait.drainedAsync();
    view.folder.set(null);
    await view.untilAsync(() => count("git.unwatch") === 1);
    await held.answerAsync("git.watch", answer);
    await Wait.drainedAsync();

    expect([count("git.watch"), count("git.unwatch")]).toEqual([2, 1]);
  });

  it("shows Initialize busy while git starts the repository, and reports a failed init, keeping the state", async () => {
    const answers = { ...GitFixtures.watching, "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, []).toJson(), "git.status": GitFixtures.failure(FailureCode.NotRepository) };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers, ".empty");
    await view.untilAsync(() => view.all(".init-here").length === 1);
    let fail: (error: unknown) => void = () => undefined;
    view.context.answer("requestAsync", async (method: string) => method === "git.init"
      ? await new Promise<JsonValue>((_resolve, reject) => {
        fail = reject;
      })
      : GitFixtures.answerFor(answers, method));
    const handled: string[] = [];
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(String(error)));
    const button = (): HTMLButtonElement => view.find<HTMLButtonElement>(".init-here");
    button().click();
    await view.untilAsync(() => button().getAttribute("aria-busy") === "true");
    const busy: readonly unknown[] = [button().getAttribute("aria-disabled"), button().disabled];
    fail(GitFixtures.failure(FailureCode.Git, null, "It broke."));
    await view.untilAsync(() => button().getAttribute("aria-busy") === "false");

    expect([busy, handled.map(t => t.includes("It broke.")), view.texts(".heading")]).toEqual([["true", false], [true], ["Not a Git repository"]]);
  });

  describe("while it checks the repositories found again", () => {
    const answers = { ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.NotRepository), "git.branches": GitFixtures.branches("main", ["main"]).toJson(),
      "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, ["/work/project/api", "/work/project/site"]).toJson() };
    const dialogs = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("nol-git-repository-scan-dialog")];

    class CheckingView {
      public readonly view: GitViewFixture;
      public answered: number = 0;

      private readonly waiting: (() => void)[] = [];

      private constructor(view: GitViewFixture) {
        this.view = view;
        view.context.answer("requestAsync", async (method: string) => {
          if (method === "git.branches") {
            await new Promise<void>(resolve => this.waiting.push(resolve));
            this.answered++;
          }
          return GitFixtures.answerFor(answers, method);
        });
      }

      public static async renderAsync(): Promise<CheckingView> {
        const view: GitViewFixture = await GitViewFixture.renderAsync(answers, ".empty");
        await Wait.until(() => dialogs().length === 1);
        TestBed.inject(ApplicationRef).tick();
        dialogs()[0]?.querySelector<HTMLButtonElement>(".cancel")?.click();
        await Wait.until(() => dialogs().length === 0);
        await view.untilAsync(() => view.all(".open-found").length === 1);
        return new CheckingView(view);
      }

      public async releaseAsync(): Promise<void> {
        for (const open of this.waiting.splice(0))
          open();
        await Wait.until(() => this.answered === 2);
        await Wait.drainedAsync();
      }
    }

    it("shows the button busy, keeping the focus on it, opens one dialog however often it's clicked, and gives the focus back to it", async () => {
      const checking: CheckingView = await CheckingView.renderAsync();
      const view: GitViewFixture = checking.view;
      const button = (): HTMLButtonElement => view.find<HTMLButtonElement>(".open-found");
      button().focus();
      button().click();
      button().click();
      await view.untilAsync(() => button().getAttribute("aria-busy") === "true");
      const busy: readonly unknown[] = [button().getAttribute("aria-disabled"), button().disabled, document.activeElement === button(),
        view.context.callsOf("requestAsync").filter(t => t[0] === "git.branches").length];
      await checking.releaseAsync();
      await Wait.until(() => dialogs().length === 1);
      await view.untilAsync(() => button().getAttribute("aria-busy") === "false");
      TestBed.inject(ApplicationRef).tick();
      dialogs()[0]?.querySelector<HTMLButtonElement>(".cancel")?.click();
      await Wait.until(() => dialogs().length === 0 && document.activeElement === button());

      expect([...busy, button().getAttribute("aria-disabled"), document.activeElement === button()]).toEqual(["true", false, true, 2, "false", true]);
    });

    it("opens no dialog once the view moved off the folder before the check answered", async () => {
      const checking: CheckingView = await CheckingView.renderAsync();
      const view: GitViewFixture = checking.view;
      view.find(".open-found").click();
      await view.untilAsync(() => view.find(".open-found").getAttribute("aria-busy") === "true");
      view.folder.set(null);
      await view.untilAsync(() => view.all(".open-found").length === 0);
      await checking.releaseAsync();

      expect([dialogs().length, view.context.callsOf("openDocument").length]).toEqual([0, 0]);
    });
  });

  it("offers only Initialize repository from the empty state of a folder with no repository under it", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.NotRepository),
      "git.scanRepositories": new GitRepositoryScan(ScanEnd.Complete, []).toJson() }, ".empty");
    await view.untilAsync(() => view.texts(".text")[0]?.includes("no folder under it holds one") === true);

    expect([view.texts(".actions button"), document.querySelectorAll("nol-git-repository-scan-dialog").length]).toEqual([["Initialize repository"], 0]);
  });

  it.each([
    ["a runtime failure, unreported", GitFixtures.failure(FailureCode.Git, null, "It broke."), []],
    ["any other failure, reported", new TypeError("broken"), ["TypeError: broken"]]
  ])("says how to open a repository when the look under a folder that isn't one fails with %s", async (_name, failure, reported) => {
    let status: JsonValue | Error = GitFixtures.status().toJson();
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": () => status, "git.scanRepositories": () => failure });
    const handled: string[] = [];
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(String(error)));
    status = GitFixtures.failure(FailureCode.NotRepository);
    await view.state.refreshAsync();
    await view.untilAsync(() => view.texts(".text")[0] === Resources.formatScanFailedBelow(GitFixtures.folder));

    expect([view.texts(".heading"), handled]).toEqual([["Not a Git repository"], reported]);
  });

  it("says the folder can't be read, naming it, and offers no Git", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.Unavailable, GitCode.FolderUnreadable) }, ".empty");

    expect(view.texts(".empty-icon, .heading, .text"))
      .toEqual(["lock", "Can't read this folder", "Your account doesn't have permission to open this folder, /work/project."]);
    expect(view.element.querySelectorAll(".actions").length).toBe(0);
  });

  it.each([
    [GitCode.GitMissing, "error", "Git isn't installed", "The Git view uses the Git on your computer. Install Git 2.39 or newer, then select Check again."],
    [GitCode.GitTooOld, "warning", "Your Git is too old", "The Git view needs Git 2.39 or newer. Update the Git on your computer, then select Check again."]
  ])("offers Git and a new check when %s", async (code, icon, heading, text) => {
    let answer: JsonValue | Error = GitFixtures.failure(FailureCode.Unavailable, code);
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": () => answer }, ".empty");

    view.context.answer("openLinkAsync", async () => undefined);
    const shown: readonly string[] = view.texts(".empty-icon, .heading, .text, .actions .nol-button-label");
    await view.clickAsync(".actions button:first-child");
    answer = GitFixtures.status().toJson();
    await view.clickAsync(".actions button:last-child");
    await view.waitForAsync(".body");

    expect(shown).toEqual([icon, heading, text, "Get Git", "Check again"]);
    expect(view.context.callsOf("openLinkAsync")).toEqual([["https://git-scm.com/downloads"]]);
  });

  it("logs a Get Git page that couldn't be opened and says so under the buttons until Get Git is pressed again, and leaves any other failure unhandled", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.Unavailable, GitCode.GitMissing) }, ".empty");
    const broken: TypeError = new TypeError("broken");
    let failure: Error = new WindowFailure("No browser.");
    view.context.answer("openLinkAsync", async () => {
      throw failure;
    });

    await view.clickAsync(".actions button:first-child");
    await view.waitForAsync(".link-failed");
    const shown: readonly string[] = view.texts(".link-failed > *");
    view.context.answer("openLinkAsync", async () => undefined);
    await view.clickAsync(".actions button:first-child");
    await view.untilAsync(() => view.all(".link-failed").length === 0);
    failure = broken;
    view.context.answer("openLinkAsync", async () => {
      throw failure;
    });
    const rejection: Promise<unknown> = UnhandledRejections.nextAsync();
    await view.clickAsync(".actions button:first-child");

    expect(shown).toEqual(["error", "The page couldn't be opened; the app's log has the details."]);
    expect([await rejection, view.context.callsOf("log"), view.all(".link-failed").length])
      .toEqual([broken, [["The Git view couldn't open https://git-scm.com/downloads: WindowFailure: No browser."]], 0]);
  });

  it("names the version of a Git that is too old", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.Unavailable, GitCode.GitTooOld, "Git is too old.", "2.34.1") }, ".empty");

    expect(view.texts(".heading")).toEqual(["Git 2.34.1 is too old"]);
  });

  it("shows any other failure's message", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.Git, GitCode.UnsafeRepository, "The folder is owned by another user.") },
      ".empty");

    expect(view.texts(".heading, .text")).toEqual(["Git couldn't read this folder", "The folder is owned by another user."]);
    expect(view.all(".show-details").length).toBe(0);
  });

  it("leaves out a failure's sentence that only repeats the heading, and keeps its Show details", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.failure(FailureCode.Unavailable, null, GitFailure.readFailedMessage, null, "c1") },
      ".empty");

    expect(view.texts(".heading, .text, .show-details")).toEqual(["Git couldn't read this folder", "Show details"]);
  });

  it("shows the branch, the remote, the merge in progress, the file groups and the commit card, in that order", async () => {
    const status = GitFixtures.status([
      GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified),
      GitFixtures.entry("b.ts", FileState.Modified, FileState.Unmodified)
    ], null, {
      operation: new GitOperation(OperationKind.Merge, "c0ffee0123456789abcdef0123456789abcdef01", "Merge branch 'main'"),
      remote: new GitRemote("nas", "nas.home", "notes", RemoteTransport.Ssh),
      truncated: true,
      branch: "feature"
    });
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson() });

    expect([...view.find(".body").children].map(t => t.localName === "div" ? t.className : t.localName)).toEqual([
      "nol-git-branch-card", "nol-git-host-row", "banner", "nol-git-file-group", "nol-git-file-group", "p", "nol-git-commit-card"
    ]);
    expect(view.texts(".banner .strong, .banner .muted, p.quiet")).toEqual([
      "Merging main into feature", "One file has conflicts. Resolve it, or abort.", "Git listed only part of this folder's changes."
    ]);
  });

  it("aborts the operation from its banner, with a button named for it at the banner's end, and reports an abort that fails outside Git", async () => {
    const status: GitStatus = GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified)], null,
      { operation: new GitOperation(OperationKind.CherryPick, "c".repeat(40), "Pick it") });
    let abort: JsonValue | Error = new Error("abort broke");
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson(), "git.abortOperation": () => abort });
    const handled: string[] = [];
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(String(error)));
    const button: HTMLButtonElement = view.find<HTMLButtonElement>(".banner .abort-operation");
    const banner: DOMRect = view.find(".banner").getBoundingClientRect();

    expect([button.textContent?.trim(), Math.round(banner.right - button.getBoundingClientRect().right) >= 0]).toEqual(["Abort cherry-pick", true]);
    button.click();
    await Wait.until(() => handled.length === 1);
    expect(handled).toEqual(["Error: abort broke"]);

    abort = null;
    button.click();
    await view.untilAsync(() => view.requested("git.abortOperation").length === 2);
    expect(view.requested("git.abortOperation")).toEqual([1, 2].map(() => ({ folder: GitFixtures.folder, basedOn: status.fingerprint })));
  });

  it("opens the folder's conflict screen at a conflicted file when its row's name is clicked", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified)], null,
        { operation: new GitOperation(OperationKind.Merge, "main", "Merge branch 'main'") }).toJson()
    });
    view.context.allow("openDocument");
    onTestFinished(() => GitResolving.opened.set(new Map()));

    view.find<HTMLButtonElement>("nol-git-file-group .file .name").click();

    expect(view.context.callsOf("openDocument")).toEqual([["git.conflicts", GitFixtures.folder, "Conflicts: project"]]);
    expect(GitResolving.pathOf(GitFixtures.folder)).toBe("src/a.ts");
  });

  it("opens a changed or staged file's diff document, one per file and side, when its row's name is clicked, leaving its inline diff closed", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Modified, FileState.Modified)]).toJson()
    });
    view.context.allow("openDocument");

    view.find<HTMLButtonElement>("nol-git-file-group:nth-of-type(1) .file .name").click();
    view.find<HTMLButtonElement>("nol-git-file-group:nth-of-type(2) .file .name").click();

    expect(view.context.callsOf("openDocument")).toEqual([
      ["git.diffDocument", new GitDiffTarget(GitFixtures.folder, "src/a.ts", true).toInstance(), "a.ts (Index)", { preview: true }],
      ["git.diffDocument", new GitDiffTarget(GitFixtures.folder, "src/a.ts", false).toInstance(), "a.ts (Working Tree)", { preview: true }]
    ]);
    expect([view.all(".diff").length, view.all(".file .name[aria-expanded]").length]).toEqual([0, 0]);
  });

  it.each([
    ["stages", "Changes", "Staged", "collapsed"],
    ["stages", "Changes", "Staged", "expanded"],
    ["unstages", "Staged", "Changes", "collapsed"],
    ["unstages", "Staged", "Changes", "expanded"]
  ])("%s the file whose diff is open from %s into a %s group %s by a pointer, leaving no row chosen in the list it left"
    + " and the diff as it was", async (_, from, to, fold) => {
    const paths: readonly string[] = ["a.ts", "b.ts", "c.ts"];
    const entryOf = (group: string, path: string): StatusEntry => group === "Staged" ? GitFileRows.staged(path) : GitFileRows.changed(path);
    let entries: readonly StatusEntry[] = [...paths.map(t => entryOf(from, t)), entryOf(to, "z.ts")];
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.stage": null, "git.unstage": null,
      "git.status": () => GitFixtures.status(entries).toJson() });
    view.context.allow("openDocument");
    const rows: GitFileRows = new GitFileRows(view);
    const groupOf = (title: string): HTMLElement | undefined =>
      view.all("nol-git-file-group").find(t => t.querySelector(".nol-section-header-label")?.textContent === title);
    const pathsIn = (title: string): readonly string[] => [...groupOf(title)?.querySelectorAll(".file .path") ?? []].map(t => t.textContent ?? "");
    if (fold === "collapsed") {
      groupOf(to)?.querySelector<HTMLElement>(".nol-section-header-toggle")?.click();
      await view.untilAsync(() => pathsIn(to).length === 0);
    }
    const name: HTMLButtonElement | null | undefined = rows.rowOf("a.ts")?.querySelector<HTMLButtonElement>(".name");
    name?.focus();
    name?.click();
    const opened: readonly unknown[] = [...view.context.callsOf("openDocument")];

    entries = [...paths.slice(1).map(t => entryOf(from, t)), entryOf(to, "a.ts"), entryOf(to, "z.ts")];
    await rows.pointAsync(rows.rowOf("a.ts")?.querySelector(".move"), () => !pathsIn(from).includes("a.ts"));
    const left: HTMLElement | undefined = groupOf(from);

    expect([pathsIn(from), pathsIn(to).length, opened.length]).toEqual([["b.ts", "c.ts"], fold === "collapsed" ? 0 : 2, 1]);
    expect([left?.querySelector(".segments")?.getAttribute("role"), left?.querySelector(".segments")?.getAttribute("aria-label")]).toEqual(["group", from]);
    expect([document.activeElement === left?.querySelector(".segments"), view.all(":is(.file, .folder-row):focus-within").length,
      [...left?.querySelectorAll<HTMLElement>(".file") ?? []].map(t => [GitFileRows.actionsShownOf(t), t.matches(":focus-within, .open")])])
      .toEqual([true, 0, [[false, false], [false, false]]]);
    expect(view.context.callsOf("openDocument")).toEqual(opened);
  });

  it("keeps a pane scrolled near its top where it is on every frame while a pointer stages a file, the rows above the pressed one staying in place",
    async () => {
    const paths: readonly string[] = Array.from({ length: 40 }, (_, i) => `f${String(i).padStart(2, "0")}.ts`);
    let entries: readonly StatusEntry[] = [GitFileRows.staged("s.ts"), ...paths.map(t => GitFileRows.changed(t))];
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.stage": null,
      "git.status": () => GitFixtures.status(entries).toJson() });
    const rows: GitFileRows = new GitFileRows(view);
    const pane: HTMLElement = view.element;
    pane.style.height = "24rem";
    const groupOf = (title: string): HTMLElement | undefined =>
      view.all("nol-git-file-group").find(t => t.querySelector(".nol-section-header-label")?.textContent === title);
    groupOf("Staged")?.querySelector<HTMLElement>(".nol-section-header-toggle")?.click();
    await Wait.until(() => !Object.isNullOrUndefined(groupOf("Changes")?.querySelector(".more")));
    groupOf("Changes")?.querySelector<HTMLElement>(".more")?.click();
    await Wait.until(() => Object.isUndefined(rows.rowOf("s.ts")) && !Object.isUndefined(rows.rowOf("f39.ts")));
    pane.scrollTop = 24;
    const header: HTMLElement | null | undefined = groupOf("Changes")?.querySelector<HTMLElement>("nol-section-header");
    const above: HTMLElement | undefined = rows.rowOf("f03.ts");
    const placeOf = (): string => [pane.scrollTop, header?.getBoundingClientRect().top, above?.getBoundingClientRect().top].join();
    const before: string = placeOf();
    const frames: string[] = [];
    const watch = (): void => {
      frames.push(placeOf());
      frame = requestAnimationFrame(watch);
    };
    let frame: number = requestAnimationFrame(watch);
    try {
      entries = [GitFileRows.staged("s.ts"), GitFileRows.staged("f04.ts"), ...paths.filter(t => t !== "f04.ts").map(t => GitFileRows.changed(t))];
      rows.rowOf("f04.ts")?.querySelector<HTMLElement>(".name")?.focus();
      await rows.pointAsync(rows.rowOf("f04.ts")?.querySelector(".move"), () => Object.isUndefined(rows.rowOf("f04.ts")));
      await Wait.until(() => frames.length >= 10);
      const settled: number = frames.length;
      await Wait.until(() => frames.length >= settled + 5);
    } finally {
      cancelAnimationFrame(frame);
    }

    expect([pane.scrollTop > 0, frames.filter(t => t !== before), document.activeElement === groupOf("Changes")?.querySelector(".segments")])
      .toEqual([true, [], true]);
  });

  it("stages file after file from the keyboard, Enter on a row's Stage moving the focus to the next row's Stage", async () => {
    const paths: readonly string[] = ["a.ts", "b.ts", "c.ts"];
    let entries: readonly StatusEntry[] = paths.map(t => GitFileRows.changed(t));
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.stage": null,
      "git.status": () => GitFixtures.status(entries).toJson() });
    const rows: GitFileRows = new GitFileRows(view);
    const groupOf = (path: string): string | null | undefined =>
      rows.rowOf(path)?.closest("nol-git-file-group")?.querySelector(".nol-section-header-label")?.textContent;
    const move: HTMLElement | null | undefined = rows.rowOf("a.ts")?.querySelector<HTMLElement>(".move");
    await view.untilAsync(() => !(move?.matches(":disabled") ?? true));
    rows.rowOf("a.ts")?.querySelector<HTMLElement>(".name")?.focus();
    move?.focus();
    entries = [GitFileRows.staged("a.ts"), ...paths.slice(1).map(t => GitFileRows.changed(t))];
    await userEvent.keyboard("{Enter}");
    await view.untilAsync(() => document.activeElement === rows.rowOf("b.ts")?.querySelector(".move"));

    expect([groupOf("a.ts"), groupOf("b.ts"), document.activeElement === rows.rowOf("b.ts")?.querySelector(".move")]).toEqual(["Staged", "Changes", true]);
  });

  it("opens the conflict screen at the first conflicted file from the banner's Resolve conflicts, before Abort, and drops it once every conflict is resolved", async () => {
    const conflicted: GitStatus = GitFixtures.status([
      GitFixtures.entry("b.ts", FileState.Modified, FileState.Unmodified),
      GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified),
      GitFixtures.entry("src/c.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified)
    ], null, { operation: new GitOperation(OperationKind.Merge, "main", "Merge branch 'main'") });
    let status: GitStatus = conflicted;
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": () => status.toJson() });
    view.context.allow("openDocument");
    onTestFinished(() => GitResolving.opened.set(new Map()));

    expect(view.texts(".banner .banner-action")).toEqual(["Resolve conflicts", "Commit the merge", "Abort merge"]);
    expect(view.find<HTMLButtonElement>(".banner .continue-operation").disabled).toBe(true);
    view.find<HTMLButtonElement>(".banner .resolve-conflicts").click();

    expect(view.context.callsOf("openDocument")).toEqual([["git.conflicts", GitFixtures.folder, "Conflicts: project"]]);
    expect(GitResolving.pathOf(GitFixtures.folder)).toBe("src/a.ts");

    status = GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Modified, FileState.Unmodified)], null,
      { operation: new GitOperation(OperationKind.Merge, "main", "Merge branch 'main'") });
    await view.state.refreshAsync();
    await view.untilAsync(() => view.all(".banner .resolve-conflicts").length === 0);

    expect(view.texts(".banner .muted, .banner .banner-action")).toEqual(["Nothing is in conflict. Commit the merge when you're ready.", "Commit the merge", "Abort merge"]);
    expect(view.find<HTMLButtonElement>(".banner .continue-operation").disabled).toBe(false);
  });

  it("offers Continue and Abort but no Skip at a rebase's edit stop, whose commit is already made, sends Continue for the status it shows, and reports one that fails outside Git",
    async () => {
      const status: GitStatus = GitFixtures.status([], null, { operation: new GitOperation(OperationKind.Rebase, "c".repeat(40), null, undefined, true) });
      let answer: JsonValue | Error = new Error("continue broke");
      const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson(), "git.continueOperation": () => answer });
      const handled: string[] = [];
      vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(String(error)));

      expect(view.texts(".banner .muted, .banner .banner-action")).toEqual(["Nothing is in conflict. Continue the rebase when you're ready.", "Continue the rebase", "Abort rebase"]);
      expect(view.all(".banner .banner-action").map(t => t instanceof HTMLButtonElement && t.disabled)).toEqual([false, false]);
      await clickAsync(view, "continue-operation");
      await Wait.until(() => handled.length === 1);
      answer = null;
      await clickAsync(view, "continue-operation");
      await view.untilAsync(() => view.requested("git.continueOperation").length === 2);

      expect([handled, view.requested("git.continueOperation")]).toEqual([["Error: continue broke"], [1, 2].map(() => ({ folder: GitFixtures.folder, basedOn: status.fingerprint }))]);
    });

  it("offers Skip for a rebase stopped at a commit it hasn't made yet, sends it for the status it shows, and reports one that fails outside Git", async () => {
    const status: GitStatus = GitFixtures.status([], null, { operation: new GitOperation(OperationKind.Rebase, "c".repeat(40), null) });
    let answer: JsonValue | Error = new Error("skip broke");
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": status.toJson(), "git.skipOperation": () => answer });
    const handled: string[] = [];
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(String(error)));

    expect(view.texts(".banner .banner-action")).toEqual(["Continue the rebase", "Skip this commit", "Abort rebase"]);
    await clickAsync(view, "skip-operation");
    await Wait.until(() => handled.length === 1);
    answer = null;
    await clickAsync(view, "skip-operation");
    await view.untilAsync(() => view.requested("git.skipOperation").length === 2);

    expect([handled, view.requested("git.skipOperation")]).toEqual([["Error: skip broke"], [1, 2].map(() => ({ folder: GitFixtures.folder, basedOn: status.fingerprint }))]);
  });

  it("points at Skip and holds Continue for a cherry-pick or a revert with nothing left to commit, which git wouldn't continue, and leaves a merge's Continue on", async () => {
    let kind: OperationKind = OperationKind.CherryPick;
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": () => GitFixtures.status([], null, { operation: new GitOperation(kind, "c".repeat(40), "Do it") }).toJson()
    });
    const text: string = "Nothing is in conflict, and nothing is left to commit. Skip this commit, or stage a change.";
    const shown: unknown[] = [];

    for (kind of [OperationKind.CherryPick, OperationKind.Revert, OperationKind.Merge]) {
      await view.state.refreshAsync();
      await view.fixture.whenStable();
      shown.push([view.texts(".banner .muted")[0], view.all(".banner .banner-action").map(t => t instanceof HTMLButtonElement && !t.disabled)]);
    }

    expect(shown).toEqual([[text, [false, true, true]], [text, [false, true, true]], ["Nothing is in conflict. Commit the merge when you're ready.", [true, true]]]);
  });

  it.each([OperationKind.CherryPick, OperationKind.Revert, OperationKind.Rebase])("doesn't call a %s emptied while the status is cut short, which can leave out a staged path", async kind => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)], null,
        { operation: new GitOperation(kind, "c".repeat(40), "Do it"), truncated: true }).toJson()
    });
    const buttons: readonly HTMLElement[] = view.all(".banner .banner-action");

    expect(buttons.map(t => [t instanceof HTMLButtonElement && !t.disabled, t.classList.contains("nol-button-secondary")])).toEqual([[true, false], [true, true], [true, true]]);
    expect([view.texts(".banner .muted").filter(t => t.includes("nothing is left")), view.texts(".hint").filter(t => t.includes("Nothing is staged"))]).toEqual([[], []]);
  });

  it("holds Continue and Skip while a write runs", async () => {
    const answers: Readonly<Record<string, JsonValue>> = {
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("a.ts", FileState.Modified, FileState.Unmodified)], null,
        { operation: new GitOperation(OperationKind.CherryPick, "c".repeat(40), "Pick it") }).toJson()
    };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers);
    const requests: GitHeldRequests = new GitHeldRequests(view.context, ["git.continueOperation"], answers);

    const continuing: Promise<boolean> = view.state.continueOperationAsync();
    await view.untilAsync(() => view.find<HTMLButtonElement>(".banner .continue-operation").disabled);
    expect(view.all(".banner .continue-operation, .banner .skip-operation").map(t => t instanceof HTMLButtonElement && t.disabled)).toEqual([true, true]);
    await requests.answerAsync("git.continueOperation", null);
    await continuing;
    await view.untilAsync(() => !view.find<HTMLButtonElement>(".banner .continue-operation").disabled);
  });

  it("says how many Git LFS files the runtime couldn't check, after the files", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("a.bin", FileState.Unmodified, FileState.Modified)], null, { uncheckedLfsFiles: 3 }).toJson()
    });

    expect(view.texts(".lfs-unchecked")).toEqual(["Three Git LFS files weren't checked against their pointers, so they may show as changed when they aren't."]);
    expect([...view.find(".body").children].map(t => t.localName === "p" ? t.className : t.localName))
      .toEqual(["nol-git-branch-card", "nol-git-file-group", "quiet lfs-unchecked", "nol-git-commit-card"]);
  });

  it("says one unchecked Git LFS file in the singular", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status([], null, { uncheckedLfsFiles: 1 }).toJson() });

    expect(view.texts(".lfs-unchecked")).toEqual(["One Git LFS file wasn't checked against its pointer, so it may show as changed when it isn't."]);
  });

  it("titles the changes with the branch in place of the branch card when the app turns the card off", async () => {
    GitViewOptions.showsBranch.set(false);
    onTestFinished(() => GitViewOptions.showsBranch.set(true));
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });

    expect([...view.find(".body").children].map(t => t.localName === "div" ? t.className : t.localName)).toEqual(["title", "p", "nol-git-commit-card"]);
    expect(view.texts(".title > span")).toEqual(["Changes", "on main"]);
  });

  it("titles the changes with the target branch while Git switches, then the old branch, posting Git's reason as an error notification when Git refuses", async () => {
    GitViewOptions.showsBranch.set(false);
    onTestFinished(() => GitViewOptions.showsBranch.set(true));
    const answers: Readonly<Record<string, JsonValue>> = { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers);
    const requests: GitHeldRequests = new GitHeldRequests(view.context, ["git.switchBranch"], answers);

    const switching: Promise<void> = view.state.switchBranchAsync("feature");
    await view.untilAsync(() => view.texts(".title > *")[1] === "on feature");
    await requests.answerAsync("git.switchBranch",
      GitFixtures.failure(FailureCode.Git, GitCode.ChangesInTheWay, "Your local changes to package-lock.json would be overwritten by checkout."));
    await switching;
    await view.untilAsync(() => view.texts(".title > span")[1] === "on main");

    expect([view.texts(".title > span"), view.all("[role=alert]").length]).toEqual([["Changes", "on main"], 0]);
    expect(view.context.callsOf("postNotificationAsync")).toEqual([[GitFixtures.failedNotice("Switch branch",
      "Your local changes to package-lock.json would be overwritten by checkout.")]]);
  });

  it("says there are no changes in a clean folder", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });

    expect(view.texts("p.quiet")).toEqual(["No changes"]);
    expect(view.all("nol-git-host-row, .banner")).toHaveLength(0);
  });

  it("shows a watch the runtime refuses as a notice, and watches and reads again on Check again", async () => {
    let watchFails: boolean = true;
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.watch": () => watchFails ? GitFixtures.lost("no watch") : null });

    await view.waitForAsync("[role=status]");
    const notice: readonly string[] = view.texts("[role=status] > :not(nol-git-show-details)");
    const reads: number = view.uncountedReads();
    watchFails = false;
    const follows = vi.spyOn(view.state, "followAgainAsync");
    await view.clickAsync("[role=status] .banner-action");
    await follows.mock.results[0]?.value;
    await view.fixture.whenStable();

    expect(notice).toEqual(["sync_problem", "Changes made outside the Git view aren't followed, since the folder couldn't be watched: no watch", "Check again"]);
    expect([view.requested("git.watch").length, view.uncountedReads()]).toEqual([2, reads + 1]);
    expect(view.all("[role=status]")).toHaveLength(0);
  });

  it("shows a notice over a status git took too long to read again, and reads it on Check again", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    await view.untilAsync(() => view.state.phase() === GitViewPhase.Ready);
    view.context.raiseEvent("git.statusStopped", { folder: GitFixtures.folder });
    await view.waitForAsync(".status-old");
    const notice: readonly string[] = view.texts(".status-old > *");
    const reads: number = view.uncountedReads();

    await view.clickAsync(".status-old .banner-action");
    await view.untilAsync(() => view.all(".status-old").length === 0);

    expect(notice).toEqual(["history", "Git took too long to read the changes, so these may be old.", "Check again"]);
    expect(view.uncountedReads()).toBe(reads + 1);
  });

  it("offers to undo a discard kept in a checkpoint until it is undone, dismissed or another write starts", async () => {
    const discard = (paths: readonly string[]): GitJournalEntry =>
      new GitJournalEntry("7", "git.discard", "2026-11-22T20:15:00Z", "main", "main", [], UndoMode.Checkpoint, null, null, "c-1", paths);
    const discards: GitJournalEntry[] = [discard(["b.ts"]), discard(["a.ts", "b.ts"])];
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.discard": () => discards.shift()?.toJson() ?? null, "git.undo": null, "git.stage": null,
      "git.status": GitFixtures.status([GitFixtures.entry("b.ts", FileState.Unmodified, FileState.Modified)]).toJson()
    });
    const banner = (): readonly string[] => view.texts(".discarded > *");

    await view.state.discardAsync(["b.ts"]);
    await view.fixture.whenStable();
    const one: readonly string[] = banner();
    const role: string | null = view.find(".discarded").getAttribute("role");
    await view.clickAsync(".discarded .undo");
    await view.untilAsync(() => view.requested("git.undo").length === 1);
    const undone: readonly string[] = banner();
    await view.state.discardAsync(["a.ts", "b.ts"]);
    await view.fixture.whenStable();
    const two: readonly string[] = banner();
    await view.clickAsync(".discarded .dismiss");
    const dismissed: readonly string[] = banner();
    await view.state.discardAsync(["b.ts"]);
    await view.fixture.whenStable();
    const unkept: readonly string[] = banner();

    expect([one, two]).toEqual([["restore_page", "Discarded the changes to b.ts.", "Undo", "Dismiss"], ["restore_page", "Discarded the changes to two files.", "Undo", "Dismiss"]]);
    expect([undone, dismissed, unkept, role]).toEqual([[], [], [], "status"]);
    expect(view.requested("git.undo")).toEqual([{ folder: GitFixtures.folder, id: "7", basedOn: "f1", progress: expect.any(String) }]);
  });

  it("offers to undo only the discard this window made, whatever else the journal holds, and not in a repository shown since", async () => {
    const discard = (id: string, path: string): GitJournalEntry =>
      new GitJournalEntry(id, "git.discard", "2026-11-22T20:15:00Z", "main", "main", [], UndoMode.Checkpoint, null, null, `c-${id}`, [path]);
    const answers: Readonly<Record<string, JsonValue>> = {
      ...GitFixtures.watching, "git.undo": null, "git.journal": new GitJournal([discard("7", "b.ts"), discard("8", "other.ts")], true).toJson(),
      "git.status": GitFixtures.status([GitFixtures.entry("b.ts", FileState.Unmodified, FileState.Modified)]).toJson()
    };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers);
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.discard"], answers);
    const banner = (): readonly string[] => view.texts(".discarded .banner-text");

    const first: Promise<unknown> = view.state.discardAsync(["b.ts"]);
    await held.answerAsync("git.discard", discard("7", "b.ts").toJson());
    await first;
    await view.fixture.whenStable();
    const own: readonly string[] = banner();
    const second: Promise<unknown> = view.state.discardAsync(["b.ts"]);
    const settle: (answer: JsonValue | Error) => void = await held.nextAsync("git.discard");
    view.folder.set("/work/other");
    await view.untilAsync(() => view.requested("git.watch").length === 2);
    settle(discard("9", "b.ts").toJson());
    await second;
    await view.fixture.whenStable();

    expect([own, banner(), view.state.discarded()]).toEqual([["Discarded the changes to b.ts."], [], null]);
  });

  it("shows a running undo with a Cancel that stops it while it checks, posting nothing for the cancel, and turns Cancel off once the undo writes", async () => {
    const discard: GitJournalEntry = new GitJournalEntry("7", "git.discard", "2026-11-22T20:15:00Z", "main", "main", [], UndoMode.Checkpoint, null, null, "c-1", ["b.ts"]);
    const cancels: (JsonValue | Error)[] = [new RuntimeRequestException(DesktopCode.Unavailable, "The runtime is restarting.")];
    const answers: Readonly<Record<string, JsonValue | Error | (() => JsonValue | Error)>> = {
      ...GitFixtures.watching, "git.discard": discard.toJson(), "git.cancelUndo": () => cancels.shift() ?? null,
      "git.status": GitFixtures.status([GitFixtures.entry("b.ts", FileState.Unmodified, FileState.Modified)]).toJson()
    };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers);
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.undo"], answers);
    const banner = (): readonly string[] => view.texts(".undoing > *");
    const startAsync = async (): Promise<(answer: JsonValue | Error) => void> => {
      await view.state.discardAsync(["b.ts"]);
      await view.fixture.whenStable();
      await view.clickAsync(".discarded .undo");
      const settle: (answer: JsonValue | Error) => void = await held.nextAsync("git.undo");
      await view.waitForAsync(".undoing");
      return settle;
    };
    const progressOf = (index: number): string | null => GitUndoParams.fromJson(view.requested("git.undo")[index]).progress;

    const cancelled: (answer: JsonValue | Error) => void = await startAsync();
    const checking: readonly unknown[] = [banner(), view.find<HTMLButtonElement>(".undoing .cancel-undo").disabled, view.find(".undoing").getAttribute("role")];
    await view.clickAsync(".undoing .cancel-undo");
    await view.untilAsync(() => view.context.callsOf("log").length === 1);
    await view.clickAsync(".undoing .cancel-undo");
    await view.untilAsync(() => view.requested("git.cancelUndo").length === 2);
    cancelled(new RuntimeRequestException(DesktopCode.Cancelled, "The undo was cancelled before it changed anything."));
    await view.untilAsync(() => banner().length === 0);

    const undone: (answer: JsonValue | Error) => void = await startAsync();
    view.context.raiseEvent("git.undoProgress", { progress: "another" });
    await view.fixture.whenStable();
    const otherProgress: boolean = view.find<HTMLButtonElement>(".undoing .cancel-undo").disabled;
    view.context.raiseEvent("git.undoProgress", { progress: progressOf(1) });
    await view.fixture.whenStable();
    const writing: readonly unknown[] = [banner(), view.find<HTMLButtonElement>(".undoing .cancel-undo").disabled];
    view.state.cancelUndo();
    undone(null);
    await view.untilAsync(() => banner().length === 0);
    view.state.cancelUndo();

    expect(checking).toEqual([["progress_activity", "Undoing. Cancel stops it before it changes anything.", "Cancel"], false, "status"]);
    expect([otherProgress, writing]).toEqual([false, [["progress_activity", "Undoing. It's changing the repository now, so it can't be cancelled.", "Cancel"], true]]);
    expect(view.requested("git.cancelUndo")).toEqual([{ progress: progressOf(0) }, { progress: progressOf(0) }]);
    expect([progressOf(0) === progressOf(1), view.context.callsOf("log"), view.context.callsOf("postNotificationAsync")])
      .toEqual([false, [["The Git view couldn't cancel the undo: The runtime is restarting."]], []]);
  });

  it("shows a stage's progress only once it has run for a second, follows its own id's events, ignoring others and unreadable ones, cancels it once, and hides it when it ends", async () => {
    const cancels: (JsonValue | Error)[] = [new RuntimeRequestException(DesktopCode.Unavailable, "The runtime is restarting.")];
    const answers: Readonly<Record<string, JsonValue | Error | (() => JsonValue | Error)>> = {
      ...GitFixtures.watching, "git.stage": null, "git.cancelStage": () => cancels.shift() ?? null, "git.status": GitFixtures.status([GitFixtures.entry("b.ts", FileState.Unmodified, FileState.Modified)]).toJson()
    };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers);
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.stage"], answers);
    const banner = (): readonly string[] => view.texts(".staging > *");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });

    const quick: Promise<boolean> = view.state.stageAsync(["b.ts"]);
    await held.answerAsync("git.stage", null);
    await quick;
    vi.advanceTimersByTime(1_000);
    const afterQuick: unknown = view.state.staging();

    const staged: Promise<boolean> = view.state.stageAllAsync();
    const settle: (answer: JsonValue | Error) => void = await held.nextAsync("git.stage");
    const progress: string | null = GitPathsParams.fromJson(view.requested("git.stage")[1]).progress;
    view.context.raiseEvent("git.stageProgress", { progress, done: 100, total: 25_000 });
    vi.advanceTimersByTime(999);
    const early: unknown = view.state.staging();
    vi.advanceTimersByTime(1);
    vi.useRealTimers();
    await view.waitForAsync(".staging");
    const shown: readonly unknown[] = [banner(), view.find(".staging").getAttribute("role")];
    view.context.raiseEvent("git.stageProgress", { progress: "another", done: 5, total: 5 });
    view.context.raiseEvent("git.stageProgress", { progress, done: 30_000, total: 25_000 });
    view.context.raiseEvent("git.stageProgress", { progress, done: 2_500, total: 25_000 });
    await view.untilAsync(() => banner().includes("Staging 2,500 of 25,000 files."));
    await view.clickAsync(".staging .cancel-stage");
    await view.untilAsync(() => view.context.callsOf("log").length === 2 && !view.find<HTMLButtonElement>(".staging .cancel-stage").disabled);
    const afterFailedCancel: readonly string[] = banner();
    await view.clickAsync(".staging .cancel-stage");
    await view.untilAsync(() => banner().includes("Stopping once git has staged the files it is adding now."));
    const stopping: boolean = view.find<HTMLButtonElement>(".staging .cancel-stage").disabled;
    view.state.cancelStage();
    settle(null);
    const result: boolean = await staged;
    await view.untilAsync(() => banner().length === 0);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const uncounted: Promise<boolean> = view.state.stageAllAsync();
    const settleUncounted: (answer: JsonValue | Error) => void = await held.nextAsync("git.stage");
    vi.advanceTimersByTime(1_000);
    vi.useRealTimers();
    await view.waitForAsync(".staging");
    const beforeCounts: readonly string[] = banner();
    settleUncounted(null);
    await uncounted;

    view.state.cancelStage();

    expect([afterQuick, early, shown, result, beforeCounts]).toEqual([null, null, [["progress_activity", "Staging 100 of 25,000 files.", "Cancel"], "status"], true,
      ["progress_activity", "Staging files.", "Cancel"]]);
    expect([afterFailedCancel, stopping, view.requested("git.cancelStage")])
      .toEqual([["progress_activity", "Staging 2,500 of 25,000 files.", "Cancel"], true, [{ progress }, { progress }]]);
    expect([GitPathsParams.fromJson(view.requested("git.stage")[0]).progress === progress, view.context.callsOf("log")])
      .toEqual([false, [[expect.stringMatching(/^The Git view ignored a stage's progress event it could not read: /)], ["The Git view couldn't cancel the stage: The runtime is restarting."]]]);
  });

  it("names the repository a running stage began in once the view shows another one", async () => {
    const answers: Readonly<Record<string, JsonValue>> = {
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("b.ts", FileState.Unmodified, FileState.Modified)]).toJson()
    };
    const view: GitViewFixture = await GitViewFixture.renderAsync(answers);
    const held: GitHeldRequests = new GitHeldRequests(view.context, ["git.stage"], answers);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });

    const staged: Promise<boolean> = view.state.stageAllAsync();
    const settle: (answer: JsonValue | Error) => void = await held.nextAsync("git.stage");
    vi.advanceTimersByTime(1_000);
    vi.useRealTimers();
    await view.waitForAsync(".staging");
    const own: readonly string[] = view.texts(".staging .banner-text");
    view.folder.set("/work/other");
    await view.untilAsync(() => view.texts(".staging .banner-text").includes("project: Staging files."));
    settle(null);
    await staged;
    await view.untilAsync(() => view.all(".staging").length === 0);

    expect([own, view.all(".staging")]).toEqual([["Staging files."], []]);
  });

  it("passes an undo of a discard that fails outside Git to the window's error handler", async () => {
    const discard: GitJournalEntry = new GitJournalEntry("7", "git.discard", "2026-11-22T20:15:00Z", "main", "main", [], UndoMode.Checkpoint, null, null, "c-1", ["b.ts"]);
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.discard": discard.toJson(), "git.undo": () => new Error("undo broke"),
      "git.status": GitFixtures.status([GitFixtures.entry("b.ts", FileState.Unmodified, FileState.Modified)]).toJson()
    });
    const handled: string[] = [];
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(String(error)));

    await view.state.discardAsync(["b.ts"]);
    await view.fixture.whenStable();
    await view.clickAsync(".discarded .undo");
    await Wait.until(() => handled.length === 1);

    expect(handled).toEqual(["Error: undo broke"]);
  });

  it("posts a refused write as an error notification titled by its action, with no alert in the view", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("b.ts", FileState.Modified, FileState.Unmodified)]).toJson(),
      "git.unstage": GitFixtures.failure(FailureCode.Git, GitCode.IndexLocked, "The index is locked.")
    });
    const noticed: Promise<void> = GitFixtures.noticedAsync(view.context, 1);

    await view.clickAsync(".move");
    await noticed;
    await view.fixture.whenStable();

    expect([view.context.callsOf("postNotificationAsync"), view.all("[role=alert]").length]).toEqual([[[GitFixtures.failedNotice("Unstage", "The index is locked.")]], 0]);
  });

  it("posts a stage refused before sending, as its request would pass the frame, as an error notification saying so", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.stage": null, "git.status": GitFixtures.status([GitFixtures.entry("b.ts", FileState.Unmodified, FileState.Modified)]).toJson()
    });
    const noticed: Promise<void> = GitFixtures.noticedAsync(view.context, 1);

    await view.state.stageAsync(Array.from({ length: 20_000 }, (_, index) => `${index}`.padStart(260, "\u0001")));
    await noticed;

    expect([view.context.callsOf("postNotificationAsync"), view.requested("git.stage")])
      .toEqual([[[GitFixtures.failedNotice("Stage", "These files' names are too long to send together. Choose fewer files.")]], []]);
  });

  it("shows a failed read as an alert, and moves the focus to the control after it once it is dismissed, never to the page", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([GitFixtures.entry("b.ts", FileState.Modified, FileState.Unmodified)]).toJson(),
      "git.branches": GitFixtures.failure(FailureCode.Git, GitCode.IndexLocked, "The index is locked.", null, "c1")
    });
    await view.state.loadBranchesAsync();
    await view.waitForAsync("[role=alert]");
    const alert: readonly string[] = view.texts("[role=alert] > *");
    const dismiss: HTMLElement = view.find("[role=alert] .banner-action");
    const controls: readonly HTMLElement[] = view.all("button:not(:disabled), a[href], input:not(:disabled)");
    const next: HTMLElement | undefined = controls[controls.indexOf(dismiss) + 1];

    dismiss.focus();
    await view.clickAsync("[role=alert] .banner-action");

    expect([alert, view.all("[role=alert]").length, !Object.isUndefined(next) && document.activeElement === next]).toEqual([["error", "The index is locked.", "Show details", "Dismiss"], 0, true]);
  });

  it.each([
    [GitCode.NoUpstream, "This branch has no upstream to pull from, or its upstream is gone. Publish it first."],
    [GitCode.Conflict, "Finish the merge or other operation in progress, and resolve and stage its conflicts, before pulling."],
    [GitCode.Diverged, "This branch and its upstream each have commits the other doesn't, so a pull can't fast-forward it. Merge or rebase it: in History, drag the upstream onto the branch."]
  ])("posts a pull refused as %s as an error notification titled Pull, with no alert in the view, and pulls again on Pull", async (code, message) => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 1, 2, false)).toJson(),
      "git.pull": GitFixtures.failure(FailureCode.Git, code, message)
    });
    const noticed: Promise<void> = GitFixtures.noticedAsync(view.context, 2);

    await view.clickAsync(".pull");
    await view.untilAsync(() => view.context.callsOf("postNotificationAsync").length === 1 && !view.find<HTMLButtonElement>(".pull").disabled);
    const alerts: number = view.all("[role=alert]").length;
    await view.clickAsync(".pull");
    await noticed;

    expect([alerts, view.context.callsOf("postNotificationAsync")]).toEqual([0, [[GitFixtures.failedNotice("Pull", message)], [GitFixtures.failedNotice("Pull", message)]]]);
    expect(view.requested("git.pull")).toHaveLength(2);
  });

  it("posts a push refused as behind with a Force push action whose offer asks first, naming the commit the lease holds, and force pushes only on Force push", async () => {
    const id: string = "89abcdef0123456789abcdef0123456789abcdef";
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.forcePush": null, "git.push": GitFixtures.failure(FailureCode.Git, GitCode.PushBehind, "The branch is behind its upstream."),
      "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 1, 2, false, id), { remote: new GitRemote("origin", "example.com", "team/project", RemoteTransport.Https) }).toJson()
    });
    const dialog = (): HTMLElement | null => document.querySelector("nol-git-force-push-dialog");
    const offer: GitForcePushOffer = new GitForcePushOffer(GitFixtures.folder, "main", "origin/main", id, "0123456789abcdef0123456789abcdef01234567", "f1", "to");
    let offering: Promise<void> = Promise.resolve();
    const askAsync = async (): Promise<string> => {
      offering = view.state.offerForcePushAsync(offer);
      await view.untilAsync(() => (dialog()?.querySelector(".text")?.textContent ?? "") !== "");
      return [dialog()?.querySelector(".nol-dialog-title")?.textContent, dialog()?.querySelector(".text")?.textContent].join("|");
    };
    const answerAsync = async (selector: string): Promise<void> => {
      dialog()?.querySelector<HTMLElement>(selector)?.click();
      await view.untilAsync(() => Object.isNull(dialog()));
      await view.fixture.whenStable();
    };

    await view.state.pushAsync();
    await view.fixture.whenStable();
    const alerts: number = view.all("[role=alert]").length;
    const asked: string = await askAsync();
    const focused: boolean = document.activeElement?.matches("nol-git-force-push-dialog .cancel") ?? false;
    await answerAsync(".cancel");
    await offering;
    const cancelled: number = view.requested("git.forcePush").length;
    await askAsync();
    await answerAsync(".force");
    await offering;

    expect([alerts, view.context.callsOf("postNotificationAsync")]).toEqual([0, [[GitFixtures.failedNotice("Push: project", "The branch is behind its upstream.",
      [new NotificationAction("Force push\u2026", new CommandRun(QualifiedName.parse("git.forcePushChanges"), offer.toJson()))])]]]);
    expect([asked, focused, cancelled]).toEqual([
      "Force push with lease?|This replaces the commits origin/main has that main doesn't with main's, only while origin/main still points at 89abcde, "
      + "as the last fetch saw it. If anyone pushed since, the remote refuses it and nothing changes.", true, 0
    ]);
    expect(view.requested("git.forcePush")).toEqual([{ folder: GitFixtures.folder, expected: id, basedOn: "f1", destination: "to" }]);
  });

  it("posts a Fetch action, not a Force push, for a push the remote refused for commits the last fetch hadn't seen, and fetches on its command", async () => {
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.fetch": null, "git.push": GitFixtures.failure(FailureCode.Git, GitCode.PushBehind, "The remote has commits this branch doesn't."),
      "git.status": GitFixtures.status([], new StatusUpstream("origin/main", 1, 0, false, "89abcdef0123456789abcdef0123456789abcdef")).toJson()
    });

    await view.state.pushAsync();
    await view.fixture.whenStable();
    const alerts: number = view.all("[role=alert]").length;
    await GitViewCommands.contributions(new GitActionNotices(view.context, "git")).find(t => t.name === "git.fetchChanges")?.runAsync(null);

    expect([alerts, view.context.callsOf("postNotificationAsync")]).toEqual([0, [[GitFixtures.failedNotice("Push: project", "The remote has commits this branch doesn't.",
      [new NotificationAction("Fetch", new CommandRun(QualifiedName.parse("git.fetchChanges"), { folder: GitFixtures.folder }))])]]]);
    expect(view.requested("git.fetch")).toEqual([{ folder: GitFixtures.folder, basedOn: "f1" }]);
  });

  it("lists the recent actions newest first with their times when the Undo menu opens, and undoes only one that can be undone", async () => {
    GitViewOptions.showsBranch.set(false);
    onTestFinished(() => GitViewOptions.showsBranch.set(true));
    const tree: string = "0123456789abcdef0123456789abcdef01234567";
    const at: string = "2026-11-22T20:15:00Z";
    const entries: readonly GitJournalEntry[] = [
      new GitJournalEntry("6", "git.stage", at, "main", "main", [], UndoMode.Index, tree, tree),
      new GitJournalEntry("7", "git.push", at, "main", "main", [], UndoMode.None, null, null),
      new GitJournalEntry("8", "git.example", at, null, null, [], UndoMode.None, null, null)
    ];
    const journals: GitJournal[] = [new GitJournal([]), new GitJournal(entries)];
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching, "git.undo": null, "git.journal": () => journals.shift()?.toJson() ?? new GitJournal(entries).toJson(),
      "git.status": GitFixtures.status().toJson()
    });
    const rows = (): readonly HTMLElement[] => [...document.querySelectorAll<HTMLElement>("button[nol-menu-item]")];
    const time: string = DatePattern.format(new Date(at), "MMM d, h:mm a");
    const openAsync = async (count: number): Promise<readonly (readonly unknown[])[]> => {
      await view.clickAsync(".title-undo .recent");
      await view.untilAsync(() => rows().length === count);
      const parts = (row: HTMLElement): string => [...row.querySelectorAll("*")].filter(t => t.children.length === 0).map(t => (t.textContent ?? "").trim()).filter(t => t !== "").join("|");
      return rows().map(t => [parts(t), t.getAttribute("aria-disabled") === "true"] as const);
    };

    const empty: readonly (readonly unknown[])[] = await openAsync(1);
    await userEvent.keyboard("{Escape}");
    await view.untilAsync(() => rows().length === 0);
    const listed: readonly (readonly unknown[])[] = await openAsync(3);
    await userEvent.keyboard("{Escape}");
    await view.untilAsync(() => rows().length === 0);
    await view.chooseAsync(".title-undo .recent", "Stage on main");

    expect(empty).toEqual([["No actions yet", true]]);
    expect(listed.map(t => t[1])).toEqual([true, true, false]);
    expect(listed.map(t => t[0])).toEqual([`git.example|${time}`, `Push on main|${time}`, `Stage on main|${time}|Undo`]);
    expect(view.requested("git.undo")).toEqual([{ folder: GitFixtures.folder, id: "6", basedOn: "f1", progress: expect.any(String) }]);
  });

  it("passes a recent-actions read that fails outside Git to the error handler, and keeps the menu open", async () => {
    const broken: Error = new Error("The runtime went away.");
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.journal": broken, "git.status": GitFixtures.status().toJson() });
    const handled: unknown[] = [];
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(error));

    await view.clickAsync("nol-git-branch-card .recent-actions .recent");
    await view.untilAsync(() => handled.length > 0);

    expect([handled, [...document.querySelectorAll("button[nol-menu-item]")].map(t => t.textContent?.trim())]).toEqual([[broken], ["No actions yet"]]);
  });
});
