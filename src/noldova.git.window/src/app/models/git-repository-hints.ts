/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../../resources.ts";

export class GitRepositoryHints {
  private static readonly folders: number = 2;

  public static of(folders: readonly string[]): ReadonlyMap<string, string> {
    const twins: Map<string, string[]> = new Map();
    for (const folder of folders) {
      const name: string = Resources.formatHistoryTitle(folder).toLowerCase();
      twins.set(name, [...twins.get(name) ?? [], folder]);
    }
    const hints: Map<string, string> = new Map();
    for (const group of twins.values())
      if (group.length > 1)
        for (const folder of group) {
          const parent: string = Resources.formatParentFolder(folder);
          const hint: string = parent.slice([...parent.matchAll(/[^\\/]+/gu)].at(-GitRepositoryHints.folders)?.index ?? 0);
          if (hint !== "")
            hints.set(folder, hint);
        }
    return hints;
  }
}
