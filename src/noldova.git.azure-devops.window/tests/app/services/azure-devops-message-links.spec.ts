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
import { AzureDevOpsNames } from "@noldova/git.azure-devops.protocol";
import { HostAccount, HostAccountEntry, HostAccountList, HostChanges, HostItem, HostReference, HostSignIn, HostWorkItem, HostWorkItemType, ReferenceKind,
  ReferenceState, WorkItemCategory, WorkItemQuery } from "@noldova/git.hosting.protocol";
import { GitNames, GitRemote, GitStatus, RemoteTransport } from "@noldova/git.protocol";
import { GitLinkReferences } from "@noldova/git.window";
import { type ILinkReferenceSource, MessageAuthor, MessageAuthorKind, MessageComponent, MessageText } from "@noldova/ui.components.angular";
import { provideMarkdown } from "@noldova/ui.components.angular/markdown";
import { describe, expect, it, onTestFinished } from "vitest";

import { AzureDevOpsWindowPart } from "../../../src/app/services/azure-devops-window-part.ts";
import { ReferenceContext } from "../../fixtures/reference-context.fixture.ts";
import { Wait } from "../../fixtures/wait.fixture.ts";

@Component({
  selector: "nol-git-azure-devops-messages",
  imports: [MessageComponent],
  template: "@for (message of messages(); track $index) {<nol-message [author]=\"author\" [time]=\"time\" [blocks]=\"message\" [references]=\"references()\" />}"
})
class AzureDevOpsMessagesComponent {
  protected readonly author: MessageAuthor = new MessageAuthor("a1", "Ada", MessageAuthorKind.Agent);
  protected readonly time: Date = new Date("2026-11-01T09:30:00.000Z");
  protected readonly references: Signal<ILinkReferenceSource | null> = computed(() => GitLinkReferences.of(this.folder()));
  protected readonly messages: Signal<readonly (readonly MessageText[])[]> = computed(() => this.texts().map(t => [new MessageText(t)]));

  public readonly folder: InputSignal<string | null> = input.required<string | null>();
  public readonly texts: InputSignal<readonly string[]> = input.required<readonly string[]>();
}

const place: string = "https://dev.azure.com/fabrikam/web";
const repository: string = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
const signedIn: HostSignIn = HostSignIn.signedIn(new HostAccount("monalisa@example.com", "Mona Lisa", null, []));
const forms: readonly (readonly [string, string, string])[] = [
  ["work item", `${place}/_workitems/edit/1`, "Work item 1"],
  ["pull request", `${place}/_git/${repository}/pullrequest/2`, "Pull request 2"],
  ["bare #N", "#3", "Work item 3"]
];

function contextOf(): ReferenceContext {
  return new ReferenceContext()
    .answerModule(AzureDevOpsNames.readAccountsMethod, () => new HostAccountList([new HostAccountEntry(1, signedIn, "dev.azure.com/fabrikam")]).toJson())
    .answerModule(AzureDevOpsNames.readSignInMethod, () => signedIn.toJson())
    .answerModule(GitNames.statusMethod, () => new GitStatus("main", null, null, [], false, "f1", null,
      new GitRemote("origin", "dev.azure.com", "fabrikam/web/_git/site", RemoteTransport.Https)).toJson())
    .answerModule(AzureDevOpsNames.readWorkItemMethod, t => {
      const id = WorkItemQuery.fromJson(t).id;
      return new HostWorkItem(AzureDevOpsNames.moduleId, "fabrikam", "web", id, new HostWorkItemType("Bug", "CC293D", "icon_insect"), `Work item ${String(id)}`, "Active",
        WorkItemCategory.InProgress, `${place}/_workitems/edit/${String(id)}`, null, null, null, null).toJson();
    })
    .answerModule(AzureDevOpsNames.readReferenceMethod, t => {
      const reference = HostReference.fromJson(t);
      return new HostItem(reference, ReferenceKind.PullRequest, ReferenceState.Open, `Pull request ${String(reference.number)}`,
        `${place}/_git/site/pullrequest/${String(reference.number)}`, null, Date.parse("2026-11-01T09:30:00.000Z"), null, 0,
        HostChanges.uncounted("feature/greeting", "main", "0123456789abcdef0123456789abcdef01234567")).toJson();
    });
}

async function openAsync(context: ReferenceContext, texts: readonly string[]): Promise<ComponentFixture<AzureDevOpsMessagesComponent>> {
  const part: AzureDevOpsWindowPart = new AzureDevOpsWindowPart();
  await part.activateAsync(context);
  onTestFinished(() => part.deactivateAsync());
  TestBed.configureTestingModule({ providers: [provideMarkdown()] });
  const fixture = TestBed.createComponent(AzureDevOpsMessagesComponent);
  fixture.componentRef.setInput("folder", "/work/site");
  fixture.componentRef.setInput("texts", texts);
  fixture.autoDetectChanges();
  await fixture.whenStable();
  return fixture;
}

function chipsOf(fixture: ComponentFixture<AzureDevOpsMessagesComponent>): readonly (readonly string[])[] {
  const root: HTMLElement = fixture.nativeElement;
  return [...root.querySelectorAll("nol-message")].map(t => [...t.querySelectorAll("a[nol-link-reference-chip]")].map(u => u.textContent.trim()));
}

describe("Azure DevOps' links in a drawn message", () => {
  it.each(forms)("reads a link first drawn in a message while signed in, and shows it as its card's chip: %s", async (_name, text, title) => {
    const fixture = await openAsync(contextOf(), ["See #9."]);
    await Wait.until(() => expect(chipsOf(fixture)).toEqual([[expect.stringContaining("Work item 9")]]));

    fixture.componentRef.setInput("texts", ["See #9.", `It is in ${text} now.`]);

    await Wait.until(() => expect(chipsOf(fixture)[1]).toEqual([expect.stringContaining(title)]));
  });

  it("reads every kind of link of one message, drawn before the sign-in is known", async () => {
    const context = contextOf();
    const fixture = await openAsync(context, [forms.map(([, text]) => `- ${text}`).join("\n")]);

    await Wait.until(() => expect(chipsOf(fixture)).toEqual([forms.map(([, , title]) => expect.stringContaining(title))]));
    expect(context.lines).toEqual([]);
  });
});
