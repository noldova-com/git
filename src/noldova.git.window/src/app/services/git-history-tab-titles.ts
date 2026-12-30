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
  // A folder's own name can read as another tab's with its place, such as "shop (work)", so the titles of all the open tabs are chosen together.
  public static of(open: readonly string[]): ReadonlyMap<string, string> {
    const names: readonly string[] = open.map(t => GitHistoryTabTitles.nameOf(t));
    const groups: readonly (readonly string[])[] = [...new Set(names)].map(name => open.filter(t => GitHistoryTabTitles.nameOf(t) === name));
    const titles: Map<string, string> = new Map(groups.filter(t => t.length === 1).flat().map(t => [t, Resources.formatHistoryTabTitle(t)]));
    for (const namesakes of groups.filter(t => t.length > 1))
      GitHistoryTabTitles.toldApart(namesakes, [...titles.values()]).forEach((title, folder) => titles.set(folder, title));
    return titles;
  }

  // Tabs of one name take their places from the same level: two levels could give two of them the same one.
  private static toldApart(namesakes: readonly string[], taken: readonly string[]): ReadonlyMap<string, string> {
    const levels: number = Math.min(...namesakes.map(t => GitHistoryTabTitles.foldersAbove(t).length));
    const places: readonly ((folder: string) => string)[] = [
      ...Array.from({ length: levels }, (_, level) => (folder: string) => GitHistoryTabTitles.foldersAbove(folder).slice(level, level + 1).join("")),
      Resources.formatParentFolder
    ];
    const titles: readonly ReadonlyMap<string, string>[] = places.map(t => GitHistoryTabTitles.titlesWith(t, namesakes));
    // Two spellings of one path, such as with a doubled separator, can have the same parent folder, but never the same whole path.
    return titles.find(t => GitHistoryTabTitles.areFree([...t.values()], taken)) ?? GitHistoryTabTitles.titlesWith(folder => folder, namesakes);
  }

  private static titlesWith(placeOf: (folder: string) => string, namesakes: readonly string[]): ReadonlyMap<string, string> {
    return new Map(namesakes.map(t => [t, Resources.formatHistoryTabTitleIn(t, placeOf(t))]));
  }

  private static areFree(titles: readonly string[], taken: readonly string[]): boolean {
    const keys: ReadonlySet<string> = new Set(titles.map(t => GitFolderKeys.ofWindow.keyOf(t)));
    return keys.size === titles.length && !taken.some(t => keys.has(GitFolderKeys.ofWindow.keyOf(t)));
  }

  private static nameOf(folder: string): string {
    return GitFolderKeys.ofWindow.keyOf(Resources.formatHistoryTitle(folder));
  }

  // Only the first part may be empty, for the root; one further in comes from a doubled separator.
  private static foldersAbove(folder: string): readonly string[] {
    return GitFolderKeys.trimmed(folder).split(Resources.folderSeparatorPattern).filter((t, at) => at === 0 || t.length > 0).slice(0, -1).reverse();
  }
}
