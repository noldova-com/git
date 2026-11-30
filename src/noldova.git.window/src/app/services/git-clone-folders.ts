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

export class GitCloneFolders {
  private static readonly KEY: string = "git.cloneParent";
  private static readonly chosen: WritableSignal<string | null> = signal<string | null>(null);

  public static readonly parent: Signal<string | null> = GitCloneFolders.chosen.asReadonly();

  public static restore(): void {
    const [parent] = GitWindowStorage.readArray(GitCloneFolders.KEY);
    GitCloneFolders.chosen.set(Object.isString(parent) ? parent : null);
  }

  public static remember(parent: string): void {
    GitCloneFolders.chosen.set(parent);
    GitWindowStorage.write(GitCloneFolders.KEY, [parent]);
  }

  public static nameOf(url: string): string {
    const text: string = url.trim().replace(Resources.cloneUrlEndPattern, "");
    return text.slice(Math.max(...Resources.cloneUrlSeparators.map(t => text.lastIndexOf(t))) + 1).replace(Resources.cloneGitSuffixPattern, "");
  }

  public static isName(name: string): boolean {
    return name.trim() === name && !Resources.cloneNameRefusedPattern.test(name) && name !== "." && name !== "..";
  }

  public static isFull(path: string): boolean {
    return Resources.clonePathFullPattern.test(path);
  }

  public static leafOf(path: string): string {
    const text: string = path.replace(Resources.clonePathEndPattern, "");
    return text.slice(Math.max(text.lastIndexOf("/"), text.lastIndexOf("\\")) + 1);
  }

  public static join(parent: string, name: string): string {
    const separator: string = parent.includes("\\") ? "\\" : "/";
    return parent.endsWith(separator) ? `${parent}${name}` : `${parent}${separator}${name}`;
  }
}
