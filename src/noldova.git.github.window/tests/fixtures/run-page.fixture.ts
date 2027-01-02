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
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostAccount, HostAccountEntry, HostAccountList, type HostRunDetail, HostSignIn, HostStepLog, StepLogOutcome } from "@noldova/git.hosting.protocol";
import { vi } from "vitest";

import { GitHubRunComponent } from "../../src/app/components/github-run/github-run.component.ts";
import { GitHubAccountList } from "../../src/app/services/github-account-list.ts";
import { RequestAnswers } from "./request-answers.fixture.ts";
import { RunSamples } from "./run-samples.fixture.ts";

export class RunPage {
  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public readonly requests: RequestAnswers = new RequestAnswers(this.context);
  public readonly shown: WritableSignal<boolean> = signal<boolean>(true);
  public fixture: ComponentFixture<GitHubRunComponent> | null = null;

  public constructor() {
    this.context.answer("openLinkAsync", async () => undefined);
    this.context.answer("openDocument", () => undefined);
    this.context.answer("runCommandAsync", async () => null);
    this.requests.setAside(GitHubNames.readStepLogMethod, new HostStepLog(StepLogOutcome.Read, "one\ntwo").toJson());
    this.signIn("monalisa");
  }

  public get element(): HTMLElement {
    const element: unknown = this.fixture?.nativeElement;
    if (!(element instanceof HTMLElement))
      throw new Error("The page isn't open.");
    return element;
  }

  public get links(): readonly unknown[] {
    return this.context.callsOf("openLinkAsync").map(t => t[0]);
  }

  public get logs(): readonly unknown[] {
    return this.context.callsOf("log").map(t => t[0]);
  }

  public get logReads(): number {
    return this.context.callsOf("requestAsync").filter(t => t[0] === GitHubNames.readStepLogMethod).length;
  }

  public signIn(...logins: string[]): void {
    GitHubAccountList.change(this.context, new HostAccountList(logins.length === 0 ? [new HostAccountEntry(1, HostSignIn.signedOut())]
      : logins.map((t, index) => new HostAccountEntry(index + 1, HostSignIn.signedIn(new HostAccount(t, null, null, ["repo"]))))));
  }

  public create(instance: string = RunSamples.instance): void {
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: this.context }, { provide: WindowPartTokens.shown, useValue: this.shown }] });
    this.fixture = TestBed.createComponent(GitHubRunComponent);
    this.fixture.componentRef.setInput("instance", instance);
    this.fixture.autoDetectChanges();
  }

  public async openAsync(...answers: (HostRunDetail | null)[]): Promise<this> {
    this.requests.answer(GitHubNames.readRunDetailMethod, ...answers.map(t => t?.toJson() ?? null));
    this.create();
    await this.settleAsync();
    return this;
  }

  public async settleAsync(): Promise<void> {
    await this.fixture?.whenStable();
    this.fixture?.detectChanges();
    await this.fixture?.whenStable();
  }

  public async passAsync(milliseconds: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(milliseconds);
    await this.settleAsync();
  }

  public texts(selector: string): string[] {
    return [...this.element.querySelectorAll(selector)].map(t => RunPage.wordsOf(t));
  }

  public async clickAsync(selector: string, label: string): Promise<void> {
    const found: HTMLElement | undefined = [...this.element.querySelectorAll<HTMLElement>(selector)].find(t => (t.textContent ?? "").includes(label));
    if (Object.isUndefined(found))
      throw new Error(`Nothing at ${selector} reads ${label}.`);
    found.click();
    await this.settleAsync();
  }

  public get changes(): readonly unknown[] {
    return this.context.callsOf("requestAsync").filter(t => t[0] === GitHubNames.changeRunMethod).map(t => t[1]);
  }

  public get action(): HTMLElement {
    const found: HTMLElement | null = this.element.querySelector<HTMLElement>("button.change");
    if (Object.isNull(found))
      throw new Error("The page has no button to change the run.");
    return found;
  }

  public dialogTexts(selector: string): string[] {
    return [...document.querySelectorAll(`nol-git-github-run-question ${selector}`)].map(t => RunPage.wordsOf(t));
  }

  public menuLabels(): string[] {
    return [...document.querySelectorAll("nol-menu button")].map(t => RunPage.wordsOf(t));
  }

  public async pressAsync(selector: string, label: string = ""): Promise<void> {
    const found: HTMLElement | undefined = [...document.querySelectorAll<HTMLElement>(selector)].find(t => (t.textContent ?? "").includes(label));
    if (Object.isUndefined(found))
      throw new Error(`Nothing at ${selector} reads ${label}.`);
    found.click();
    await this.settleAsync();
  }

  public async askRerunAsync(label: string): Promise<void> {
    this.action.click();
    await this.settleAsync();
    await this.pressAsync("nol-menu button", label);
  }

  private static wordsOf(node: Node): string {
    const words: string[] = [];
    const walker: TreeWalker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); !Object.isNull(text); text = walker.nextNode())
      words.push((text.textContent ?? "").trim());
    return words.filter(t => t.length > 0).join(" ");
  }
}
