/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../../resources.ts";
import { GitFolderKeys } from "./git-folder-keys.ts";

export class GitHistoryTabTitles {
  public static namesakesOf(folder: string, open: readonly string[]): readonly string[] {
    const name: string = Resources.formatHistoryTitle(folder);
    return open.filter(t => t !== folder && GitFolderKeys.ofWindow.isSame(Resources.formatHistoryTitle(t), name));
  }

  // Tabs of one name take their folder names from the same level: two levels could give two of them the same one.
  public static titleOf(folder: string, open: readonly string[]): string {
    const namesakes: readonly string[] = GitHistoryTabTitles.namesakesOf(folder, open);
    if (namesakes.length === 0)
      return Resources.formatHistoryTabTitle(folder);
    const own: readonly string[] = GitHistoryTabTitles.foldersAbove(folder);
    const all: readonly (readonly string[])[] = [own, ...namesakes.map(t => GitHistoryTabTitles.foldersAbove(t))];
    const place: string | undefined = own.find((_, level) => GitHistoryTabTitles.isToldApartAt(level, all));
    return Resources.formatHistoryTabTitleIn(folder, place ?? Resources.formatParentFolder(folder));
  }

  private static isToldApartAt(level: number, all: readonly (readonly string[])[]): boolean {
    const names: readonly string[] = all.flatMap(t => t.slice(level, level + 1));
    return names.length === all.length && new Set(names.map(t => GitFolderKeys.ofWindow.keyOf(t))).size === all.length;
  }

  private static foldersAbove(folder: string): readonly string[] {
    return GitFolderKeys.trimmed(folder).split(Resources.folderSeparatorPattern).slice(0, -1).reverse();
  }
}
