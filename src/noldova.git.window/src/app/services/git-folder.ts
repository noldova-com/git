/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, linkedSignal, signal, type Signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import type { IWindowPartContext } from "@noldova/desktop.window";

import { GitAppPlace } from "../enums/git-app-place.ts";
import { GitFolderProvidedException } from "../exceptions/git-folder-provided.exception.ts";
import type { IGitFolderProvider } from "../interfaces/i-git-folder-provider.ts";
import { GitAppFolder } from "../models/git-app-folder.ts";
import { GitFolderPage } from "../models/git-folder-page.ts";
import { GitFolderRead } from "../models/git-folder-read.ts";
import { GitProvidedFolder } from "../models/git-provided-folder.ts";
import { Resources } from "../../resources.ts";
import { GitFolderRoots } from "./git-folder-roots.ts";

export class GitFolder {
  public static readonly folder: Signal<string | null> = computed(() => GitFolder.provided().folder);
  public static readonly failure: Signal<string | null> = computed(() => GitFolder.provided().failure);
  public static readonly roots: Signal<GitFolderRoots | null> = computed(() => {
    const provider: IGitFolderProvider | null = GitFolder.provider();
    return provider instanceof GitFolderRoots ? provider : null;
  });

  // Whether no repository shows only because the app's roots are still looked through.
  public static readonly isLooking: Signal<boolean> = computed(() => Object.isNull(GitFolder.folder()) && GitFolder.roots()?.isLooking() === true);

  public static readonly isOverridden: Signal<boolean> = computed(() => !Object.isUndefined(GitFolder.active()) || !Object.isNull(GitFolder.shown()));

  public static readonly isOpening: Signal<boolean> = computed(() => GitFolder.opening() && Object.isUndefined(GitFolder.active()));

  private static readonly provider: WritableSignal<IGitFolderProvider | null> = signal(null);
  private static readonly shown: WritableSignal<string | null> = signal<string | null>(null);
  private static readonly pages: WritableSignal<readonly GitFolderPage[]> = signal<readonly GitFolderPage[]>([]);
  private static readonly inFront: Signal<GitFolderPage | undefined> = computed(() => GitFolder.pages().find(t => t.active()));
  private static readonly dismissed: WritableSignal<GitFolderPage | undefined> = linkedSignal<GitFolderPage | undefined, GitFolderPage | undefined>({
    source: GitFolder.inFront,
    computation: () => undefined
  });
  private static readonly active: Signal<GitFolderPage | undefined> = computed(() => {
    const page: GitFolderPage | undefined = GitFolder.inFront();
    return page === GitFolder.dismissed() ? undefined : page;
  });
  // An app that gives roots gives them while a page with folders of its own is in view, so those take the place of the Git document that was in front before.
  private static readonly takenOver: Signal<boolean> = computed(() => Object.isUndefined(GitFolder.active()) && GitFolder.roots()?.isListed() === true);
  private static readonly lastActive: WritableSignal<GitFolderPage | undefined> = linkedSignal<GitFolderPage | boolean, GitFolderPage | undefined>({
    source: () => GitFolder.active() ?? GitFolder.takenOver(),
    computation: (page, previous) => page === true ? undefined : page === false ? previous?.value : page
  });
  private static readonly appFolder: Signal<GitAppFolder> = computed(() => GitFolder.answerOf(GitFolder.provider()));
  private static readonly lastAnswer: Signal<string | null> = linkedSignal<GitAppFolder, string | null>({
    source: GitFolder.appFolder,
    computation: (answer, previous) => answer.place === GitAppPlace.Away ? previous?.value ?? null : answer.folder
  });
  private static readonly opening: WritableSignal<boolean> = signal(false);
  private static readonly openedFrom: WritableSignal<string | null> = signal<string | null>(null);
  private static openedFromTimer: ReturnType<typeof setTimeout> | undefined;
  private static readonly provided: Signal<GitFolderRead> = computed(() => GitFolder.read());
  private static readonly visited: WritableSignal<readonly string[]> = linkedSignal<string | null, readonly string[]>({
    source: GitFolder.folder,
    computation: (folder, previous) => {
      const before: readonly string[] = previous?.value ?? [];
      return Object.isNull(folder) || before.includes(folder) ? before : [...before, folder];
    }
  });
  // The repositories the person may take one for another: those the view has shown, those its roots hold and those a Git document shows.
  public static readonly known: Signal<readonly string[]> = computed(() =>
    [...new Set([...GitFolder.visited(), ...GitFolder.roots()?.repositories() ?? [], ...GitFolder.pages().map(t => t.folder())])]);

  public static provide(context: IWindowPartContext, folder: Signal<string | null>, inFront?: Signal<boolean>): () => void {
    return GitFolder.register(new GitProvidedFolder(context, folder, inFront));
  }

  public static provideRoots(context: IWindowPartContext, roots: Signal<readonly string[]>, chosen: WritableSignal<string | null>): () => void {
    const provider: GitFolderRoots = new GitFolderRoots(context, roots, chosen);
    const release: () => void = GitFolder.register(provider);
    return () => {
      provider.stop();
      release();
    };
  }

  public static show(folder: string): () => void {
    GitFolder.shown.set(folder);
    return () => {
      if (GitFolder.shown() === folder)
        GitFolder.shown.set(null);
    };
  }

  public static releaseKept(): void {
    if (!GitFolder.isOverridden())
      GitFolder.lastActive.set(undefined);
  }

  public static releaseFront(): void {
    GitFolder.dismissed.set(GitFolder.inFront());
    GitFolder.expectNoDocument();
    GitFolder.releaseKept();
  }

  public static expectDocument(): void {
    GitFolder.openedFrom.set(GitFolder.folder());
    GitFolder.opening.set(true);
    clearTimeout(GitFolder.openedFromTimer);
    GitFolder.openedFromTimer = setTimeout(() => GitFolder.openedFrom.set(null), Resources.openingDiffHoldMilliseconds);
  }

  public static expectNoDocument(): void {
    GitFolder.opening.set(false);
    GitFolder.openedFrom.set(null);
    clearTimeout(GitFolder.openedFromTimer);
  }

  public static follow(folder: Signal<string>, active: Signal<boolean>): () => void {
    const page: GitFolderPage = new GitFolderPage(folder, active);
    GitFolder.pages.set([...GitFolder.pages(), page]);
    GitFolder.expectNoDocument();
    return () => GitFolder.pages.set(GitFolder.pages().filter(t => t !== page));
  }

  private static register(provider: IGitFolderProvider): () => void {
    if (!Object.isNull(GitFolder.provider()))
      throw new GitFolderProvidedException();
    GitFolder.provider.set(provider);
    return () => {
      if (GitFolder.provider() !== provider)
        return;
      GitFolder.provider.set(null);
      GitFolder.visited.set([]);
      GitFolder.expectNoDocument();
    };
  }

  private static read(): GitFolderRead {
    const provider: IGitFolderProvider | null = GitFolder.provider();
    const page: GitFolderPage | undefined = GitFolder.active();
    const last: GitFolderPage | undefined = GitFolder.lastActive();
    const kept: string | null = !Object.isUndefined(last) && GitFolder.pages().includes(last) ? last.folder() : null;
    const answer: GitAppFolder = GitFolder.appFolder();
    const lastAnswer: string | null = GitFolder.lastAnswer();
    const openedFrom: string | null = answer.place === GitAppPlace.Unknown ? GitFolder.openedFrom() : null;
    const shown: string | null = page?.folder() ?? GitFolder.shown() ?? openedFrom ?? (answer.place === GitAppPlace.Front ? null : GitFolder.heldIn(provider, kept));
    if (Object.isNull(provider))
      return new GitFolderRead(null, null);
    let folder: string | null;
    try {
      folder = shown ?? (answer.place === GitAppPlace.Away ? GitFolder.keptAnswer(lastAnswer) : provider.folder());
    }
    catch (error) {
      provider.context.log(Resources.formatFolderFailed(String(error)));
      return new GitFolderRead(null, error instanceof Error ? error.message : String(error));
    }
    if (!Object.isNull(folder)) {
      const refusal: string | null = GitFolder.refuse(folder);
      if (!Object.isNull(refusal)) {
        provider.context.log(Resources.formatFolderFailed(refusal));
        return new GitFolderRead(null, null);
      }
    }
    return new GitFolderRead(folder, null);
  }

  // While the app's roots are still looked through, a kept repository stays only when it is what they will give, so going back to its page doesn't empty the view
  // and nothing is written to a repository they may not hold.
  private static heldIn(provider: IGitFolderProvider | null, kept: string | null): string | null {
    if (!(provider instanceof GitFolderRoots) || !provider.hasRoots() || Object.isNull(kept))
      return kept;

    return provider.folder() ?? (provider.willGive(kept) ? kept : null);
  }

  private static answerOf(provider: IGitFolderProvider | null): GitAppFolder {
    if (!(provider instanceof GitProvidedFolder) || Object.isUndefined(provider.inFront))
      return new GitAppFolder(GitAppPlace.Unknown, GitFolder.folderOf(provider));
    return provider.inFront() ? new GitAppFolder(GitAppPlace.Front, GitFolder.folderOf(provider)) : new GitAppFolder(GitAppPlace.Away, null);
  }

  private static folderOf(provider: IGitFolderProvider | null): string | null {
    try {
      return provider?.folder() ?? null;
    }
    catch {
      return null;
    }
  }

  private static keptAnswer(lastAnswer: string | null): string | null {
    return GitFolder.pages().length > 0 || GitFolder.opening() ? lastAnswer : null;
  }

  private static refuse(folder: string): string | null {
    if (folder.trim().length === 0)
      return Resources.blankFolder;
    if (folder.length > Resources.maximumPathLength)
      return Resources.formatFolderTooLong(Resources.maximumPathLength);
    return Resources.absolutePathPattern.test(folder) ? null : Resources.relativeFolder;
  }
}
