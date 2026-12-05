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
import type { GitRepositoryScan, GitStatus } from "@noldova/git.protocol";
import { onTestFinished } from "vitest";

import { GitRepositoryPickerComponent } from "../../src/app/components/git-repository-picker/git-repository-picker.component.ts";
import { GitFolder } from "../../src/app/services/git-folder.ts";
import { GitRootScans } from "./git-root-scans.fixture.ts";
import { Wait } from "./wait.fixture.ts";

export class GitPickerFixture {
  public readonly scans: GitRootScans;
  public readonly roots: WritableSignal<readonly string[]>;
  public readonly chosen: WritableSignal<string | null>;
  public readonly fixture: ComponentFixture<GitRepositoryPickerComponent>;
  public readonly element: HTMLElement;

  private constructor(scans: GitRootScans, roots: WritableSignal<readonly string[]>, chosen: WritableSignal<string | null>, fixture: ComponentFixture<GitRepositoryPickerComponent>) {
    this.scans = scans;
    this.roots = roots;
    this.chosen = chosen;
    this.fixture = fixture;
    this.element = fixture.nativeElement;
  }

  public static async renderAsync(roots: readonly string[], statuses: ReadonlyMap<string, GitStatus> = new Map(), chosen: string | null = null): Promise<GitPickerFixture> {
    const scans: GitRootScans = new GitRootScans(statuses);
    const shown: WritableSignal<readonly string[]> = signal(roots);
    const picked: WritableSignal<string | null> = signal(chosen);
    onTestFinished(GitFolder.provideRoots(scans.context, shown, picked));
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: scans.context }] });
    const fixture: ComponentFixture<GitRepositoryPickerComponent> = TestBed.createComponent(GitRepositoryPickerComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    return new GitPickerFixture(scans, shown, picked, fixture);
  }

  public button(): HTMLButtonElement | null {
    return this.element.querySelector<HTMLButtonElement>("button.repository");
  }

  public items(): readonly HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>("button[nol-menu-item]")];
  }

  public rows(): readonly string[] {
    return this.items().map(t => [...[...t.querySelectorAll("*")].filter(u => u.children.length === 0 && Object.isNull(u.closest("[aria-hidden=true]"))).map(u => (u.textContent ?? "").trim()).filter(u => u !== ""),
      t.getAttribute("aria-checked") === "true" ? "checked" : "unchecked"].join("|"));
  }

  public textOf(selector: string): string | null {
    return this.element.querySelector(selector)?.textContent?.trim() ?? null;
  }

  public async answerAsync(root: string, scan: GitRepositoryScan): Promise<void> {
    await this.scans.answerAsync(root, scan);
    await this.settleAsync();
  }

  public async openAsync(): Promise<void> {
    const button: HTMLButtonElement | null = this.button();
    if (Object.isNull(button))
      throw new Error("The picker shows no button.");
    button.click();
    await this.settleAsync();
  }

  public async settleAsync(): Promise<void> {
    await Wait.drainedAsync();
    await this.fixture.whenStable();
  }
}
