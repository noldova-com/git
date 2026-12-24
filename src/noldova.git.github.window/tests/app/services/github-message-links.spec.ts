/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Component, computed, input, type InputSignal, type Signal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { GitHubNames } from "@noldova/git.github.protocol";
import { CheckState, HostAccount, HostAccountEntry, HostAccountList, HostActivityReference, HostBranch, HostCommit, HostItem, HostReference, HostRun, HostSignIn,
  ReferenceKind, ReferenceState } from "@noldova/git.hosting.protocol";
import { GitNames, GitRemote, GitStatus, RemoteTransport } from "@noldova/git.protocol";
import { GitLinkReferences } from "@noldova/git.window";
import { type ILinkReferenceSource, MessageAuthor, MessageAuthorKind, MessageComponent, MessageText } from "@noldova/ui.components.angular";
import { provideMarkdown } from "@noldova/ui.components.angular/markdown";
import { describe, expect, it, onTestFinished } from "vitest";

import { GitHubWindowPart } from "../../../src/app/services/github-window-part.ts";
import { ReferenceContext } from "../../fixtures/reference-context.fixture.ts";
import { Wait } from "../../fixtures/wait.fixture.ts";

@Component({
  selector: "nol-git-github-messages",
  imports: [MessageComponent],
  template: "@for (message of messages(); track $index) {<nol-message [author]=\"author\" [time]=\"time\" [blocks]=\"message\" [references]=\"references()\" />}"
})
class GitHubMessagesComponent {
  protected readonly author: MessageAuthor = new MessageAuthor("a1", "Ada", MessageAuthorKind.Agent);
  protected readonly time: Date = new Date("2026-11-01T09:30:00.000Z");
  protected readonly references: Signal<ILinkReferenceSource | null> = computed(() => GitLinkReferences.of(this.folder()));
  protected readonly messages: Signal<readonly (readonly MessageText[])[]> = computed(() => this.texts().map(t => [new MessageText(t)]));

  public readonly folder: InputSignal<string | null> = input.required<string | null>();
  public readonly texts: InputSignal<readonly string[]> = input.required<readonly string[]>();
}

const place: string = "https://github.com/octocat/hello-world";
const sha: string = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
const createdAt: number = Date.parse("2026-11-01T09:30:00.000Z");
const signedIn: HostSignIn = HostSignIn.signedIn(new HostAccount("monalisa", null, null, ["repo"]));
const urls: Readonly<Record<ReferenceKind, string>> = {
  [ReferenceKind.Issue]: `${place}/issues/1`,
  [ReferenceKind.PullRequest]: `${place}/pull/2`,
  [ReferenceKind.Run]: `${place}/actions/runs/30433642`,
  [ReferenceKind.Commit]: `${place}/commit/${sha}`,
  [ReferenceKind.Branch]: `${place}/tree/feature/greeting`
};
const chips: Readonly<Record<ReferenceKind, string>> = {
  [ReferenceKind.Issue]: "Item 1",
  [ReferenceKind.PullRequest]: "Item 2",
  [ReferenceKind.Run]: "CI · macOS x64",
  [ReferenceKind.Commit]: "Greet by name",
  [ReferenceKind.Branch]: "feature/greeting"
};
const forms: readonly (readonly [string, string, string])[] = [
  ...Object.values(ReferenceKind).map((t): readonly [string, string, string] => [t, urls[t], chips[t]]),
  ["job", `${urls[ReferenceKind.Run]}/job/85000000001`, chips[ReferenceKind.Run]],
  ["owner/repo#N", "octocat/hello-world#3", "Item 3"],
  ["owner/repo@sha", `octocat/hello-world@${sha}`, chips[ReferenceKind.Commit]],
  ["bare #N", "#4", "Item 4"]
];

function contextOf(): ReferenceContext {
  const activityOf = (kind: ReferenceKind, id: string): HostActivityReference => new HostActivityReference(GitHubNames.moduleId, "octocat", "hello-world", kind, id);
  return new ReferenceContext()
    .answerModule(GitHubNames.readAccountsMethod, () => new HostAccountList([new HostAccountEntry(1, signedIn)]).toJson())
    .answerModule(GitHubNames.readSignInMethod, () => signedIn.toJson())
    .answerModule(GitNames.statusMethod, () => new GitStatus("main", null, null, [], false, "f1", null,
      new GitRemote("origin", "github.com", "octocat/hello-world", RemoteTransport.Https)).toJson())
    .answerModule(GitHubNames.readReferenceMethod, t => {
      const reference = HostReference.fromJson(t);
      return new HostItem(reference, ReferenceKind.Issue, ReferenceState.Open, `Item ${String(reference.number)}`, `${place}/issues/${String(reference.number)}`, null,
        createdAt, null, 0, null).toJson();
    })
    .answerModule(GitHubNames.readRunMethod, () => new HostRun(activityOf(ReferenceKind.Run, "30433642"), chips[ReferenceKind.Run], CheckState.Succeeded,
      urls[ReferenceKind.Run], null, "main", sha, createdAt, createdAt + 60_000, 0, 1).toJson())
    .answerModule(GitHubNames.readCommitMethod, () => new HostCommit(activityOf(ReferenceKind.Commit, sha), sha, chips[ReferenceKind.Commit],
      urls[ReferenceKind.Commit], null, createdAt, 3, 2, 1).toJson())
    .answerModule(GitHubNames.readBranchMethod, () => new HostBranch(activityOf(ReferenceKind.Branch, "feature/greeting"), urls[ReferenceKind.Branch], sha,
      chips[ReferenceKind.Branch], null, createdAt, null).toJson());
}

async function openAsync(context: ReferenceContext, texts: readonly string[]): Promise<ComponentFixture<GitHubMessagesComponent>> {
  const part: GitHubWindowPart = new GitHubWindowPart();
  await part.activateAsync(context);
  onTestFinished(() => part.deactivateAsync());
  TestBed.configureTestingModule({ providers: [provideMarkdown()] });
  const fixture = TestBed.createComponent(GitHubMessagesComponent);
  fixture.componentRef.setInput("folder", "/work/site");
  fixture.componentRef.setInput("texts", texts);
  fixture.autoDetectChanges();
  await fixture.whenStable();
  return fixture;
}

function chipsOf(fixture: ComponentFixture<GitHubMessagesComponent>): readonly (readonly string[])[] {
  const root: HTMLElement = fixture.nativeElement;
  return [...root.querySelectorAll("nol-message")].map(t => [...t.querySelectorAll("a[nol-link-reference-chip]")].map(u => u.textContent.trim()));
}

describe("GitHub's links in a drawn message", () => {
  it.each(forms)("reads a link first drawn in a message while signed in, and shows it as its card's chip: %s", async (_name, text, title) => {
    const fixture = await openAsync(contextOf(), ["See octocat/hello-world#9 and #8."]);
    await Wait.until(() => expect(chipsOf(fixture)).toEqual([[expect.stringContaining("Item 9"), expect.stringContaining("Item 8")]]));

    fixture.componentRef.setInput("texts", ["See octocat/hello-world#9 and #8.", `It is in ${text} now.`]);

    await Wait.until(() => expect(chipsOf(fixture)[1]).toEqual([expect.stringContaining(title)]));
  });

  it("reads every kind of link of one message, drawn before the sign-in is known", async () => {
    const context = contextOf();
    const fixture = await openAsync(context, [forms.map(([, text]) => `- ${text}`).join("\n")]);

    await Wait.until(() => expect(chipsOf(fixture)).toEqual([forms.map(([, , title]) => expect.stringContaining(title))]));
    expect(context.lines).toEqual([]);
  });
});
