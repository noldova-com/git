/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type Signal, signal, type WritableSignal } from "@angular/core";
import "@noldova/context.core";
import type { IWindowPartContext } from "@noldova/desktop.window";

import { Resources } from "../../resources.ts";
import { GitCommandAsk } from "../models/git-command-ask.ts";
import { GitWindowStorage } from "./git-window-storage.ts";

export class GitCommandLogs {
  private static readonly KEY: string = "git.commandLogs";
  private static folders: readonly string[] = [];
  private static readonly asked: WritableSignal<GitCommandAsk | null> = signal<GitCommandAsk | null>(null);

  // The failed command a log was last asked to show, until that log takes it.
  public static readonly ask: Signal<GitCommandAsk | null> = GitCommandLogs.asked.asReadonly();

  public static restore(context: IWindowPartContext): void {
    GitCommandLogs.folders = GitWindowStorage.readArray(GitCommandLogs.KEY).filter((t): t is string => Object.isString(t) && t.trim() !== "");
    context.onViewClosed(Resources.commandLogViewName, GitCommandLogs.forget);
    for (const folder of GitCommandLogs.folders)
      context.openView(Resources.commandLogViewName, folder, Resources.formatCommandLogTitle(folder));
  }

  public static open(context: IWindowPartContext, folder: string): void {
    context.openView(Resources.commandLogViewName, folder, Resources.formatCommandLogTitle(folder));
    if (!GitCommandLogs.folders.includes(folder))
      GitCommandLogs.save([...GitCommandLogs.folders, folder]);
  }

  // Opens the log at a failed command, with what git printed for it. A log opened only for this isn't opened again at the next start: its folder may hold no repository,
  // and the details are gone by then.
  public static openAt(context: IWindowPartContext, folder: string, commandId: string): void {
    GitCommandLogs.asked.set(new GitCommandAsk(folder, commandId));
    context.openView(Resources.commandLogViewName, folder, Resources.formatCommandLogTitle(folder));
  }

  public static take(ask: GitCommandAsk): void {
    GitCommandLogs.asked.update(t => t === ask ? null : t);
  }

  private static forget(folder: string): void {
    GitCommandLogs.save(GitCommandLogs.folders.filter(t => t !== folder));
  }

  private static save(folders: readonly string[]): void {
    GitCommandLogs.folders = folders;
    GitWindowStorage.write(GitCommandLogs.KEY, [...folders]);
  }
}
