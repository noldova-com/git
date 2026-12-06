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

import { GitFolderProvidedException } from "../exceptions/git-folder-provided.exception.ts";
import type { IGitFolderProvider } from "../interfaces/i-git-folder-provider.ts";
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

  public static readonly isOverridden: Signal<boolean> = computed(() => !Object.isUndefined(GitFolder.active()) || !Object.isNull(GitFolder.shown()));

  private static readonly provider: WritableSignal<IGitFolderProvider | null> = signal(null);
  private static readonly shown: WritableSignal<string | null> = signal<string | null>(null);
  private static readonly pages: WritableSignal<readonly GitFolderPage[]> = signal<readonly GitFolderPage[]>([]);
  private static readonly active: Signal<GitFolderPage | undefined> = computed(() => GitFolder.pages().find(t => t.active()));
  private static readonly lastActive: WritableSignal<GitFolderPage | undefined> = linkedSignal<GitFolderPage | undefined, GitFolderPage | undefined>({
    source: GitFolder.active,
    computation: (page, previous) => page ?? previous?.value
  });
  private static readonly appFolder: Signal<string | null> = computed(() => GitFolder.folderOf(GitFolder.provider()));
  private static readonly held: WritableSignal<string | null> = linkedSignal<readonly [string | null, string | null], string | null>({
    source: () => [GitFolder.appFolder(), GitFolder.active()?.folder() ?? null],
    computation: ([app, page], previous) => GitFolder.keeps(app, page, previous?.source[0] ?? null, previous?.value ?? null) ? previous?.value ?? null : null
  });
  private static readonly provided: Signal<GitFolderRead> = computed(() => GitFolder.read());

  public static provide(context: IWindowPartContext, folder: Signal<string | null>): () => void {
    return GitFolder.register(new GitProvidedFolder(context, folder));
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
    if (!GitFolder.isOverridden()) {
      GitFolder.lastActive.set(undefined);
      GitFolder.held.set(null);
    }
  }

  public static hold(folder: string): void {
    GitFolder.held.set(folder);
  }

  public static follow(folder: Signal<string>, active: Signal<boolean>): () => void {
    const page: GitFolderPage = new GitFolderPage(folder, active);
    GitFolder.pages.set([...GitFolder.pages(), page]);
    return () => {
      const isShown: boolean = GitFolder.lastActive() === page;
      const shown: string = page.folder();
      GitFolder.pages.set(GitFolder.pages().filter(t => t !== page));
      if (isShown)
        GitFolder.hold(shown);
    };
  }

  private static register(provider: IGitFolderProvider): () => void {
    if (!Object.isNull(GitFolder.provider()))
      throw new GitFolderProvidedException();
    GitFolder.provider.set(provider);
    return () => {
      if (GitFolder.provider() !== provider)
        return;
      GitFolder.provider.set(null);
      GitFolder.held.set(null);
    };
  }

  private static read(): GitFolderRead {
    const provider: IGitFolderProvider | null = GitFolder.provider();
    const held: string | null = GitFolder.held();
    const page: GitFolderPage | undefined = GitFolder.active();
    const last: GitFolderPage | undefined = GitFolder.lastActive();
    const kept: string | null = !Object.isUndefined(last) && GitFolder.pages().includes(last) ? last.folder() : null;
    const shown: string | null = page?.folder() ?? GitFolder.shown() ?? kept;
    if (Object.isNull(provider))
      return new GitFolderRead(null, null);
    let folder: string | null;
    try {
      folder = shown ?? provider.folder() ?? held;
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

  private static folderOf(provider: IGitFolderProvider | null): string | null {
    try {
      return provider?.folder() ?? null;
    }
    catch {
      return null;
    }
  }

  private static keeps(app: string | null, page: string | null, before: string | null, held: string | null): boolean {
    if (!Object.isNull(page))
      return false;
    return Object.isNull(app) ? Object.isNull(before) || before === held : app === held;
  }

  private static refuse(folder: string): string | null {
    if (folder.trim().length === 0)
      return Resources.blankFolder;
    if (folder.length > Resources.maximumPathLength)
      return Resources.formatFolderTooLong(Resources.maximumPathLength);
    return Resources.absolutePathPattern.test(folder) ? null : Resources.relativeFolder;
  }
}
