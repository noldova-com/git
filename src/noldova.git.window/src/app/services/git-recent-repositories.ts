/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";

import { Resources } from "../../resources.ts";
import { GitWindowStorage } from "./git-window-storage.ts";

export class GitRecentRepositories {
  private static readonly KEY: string = "git.recentRepositories";
  private static readonly OPENED_KEY: string = "git.openedRepositories";
  private static readonly LIMIT: number = 20;
  private static readonly folders: WritableSignal<readonly string[]> = signal<readonly string[]>([]);
  private static readonly openedFolders: WritableSignal<readonly string[]> = signal<readonly string[]>([]);

  public static readonly recent: Signal<readonly string[]> = GitRecentRepositories.folders.asReadonly();
  public static readonly opened: Signal<readonly string[]> = GitRecentRepositories.openedFolders.asReadonly();

  public static restore(): void {
    const recent: readonly string[] = GitRecentRepositories.read(GitRecentRepositories.KEY);
    const opened: readonly string[] = GitRecentRepositories.read(GitRecentRepositories.OPENED_KEY);
    GitRecentRepositories.folders.set(recent);
    GitRecentRepositories.openedFolders.set([...opened, ...recent.filter(t => !opened.includes(t))]);
  }

  public static remember(folder: string): void {
    GitRecentRepositories.save([folder, ...GitRecentRepositories.folders().filter(t => t !== folder)].slice(0, GitRecentRepositories.LIMIT),
      [folder, ...GitRecentRepositories.openedFolders().filter(t => t !== folder)]);
  }

  public static forget(folders: ReadonlySet<string>): void {
    GitRecentRepositories.save(GitRecentRepositories.folders().filter(t => !folders.has(t)), GitRecentRepositories.openedFolders().filter(t => !folders.has(t)));
  }

  public static nameOf(folder: string): string {
    return Resources.formatHistoryTitle(folder);
  }

  private static read(key: string): readonly string[] {
    return GitWindowStorage.readArray(key).filter(t => Object.isString(t));
  }

  private static save(recent: readonly string[], opened: readonly string[]): void {
    GitRecentRepositories.folders.set(recent);
    GitRecentRepositories.openedFolders.set(opened);
    GitWindowStorage.write(GitRecentRepositories.KEY, [...recent]);
    GitWindowStorage.write(GitRecentRepositories.OPENED_KEY, [...opened]);
  }
}
