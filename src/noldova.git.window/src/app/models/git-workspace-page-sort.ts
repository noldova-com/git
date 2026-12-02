/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonReader, type JsonValue } from "@noldova/context.json";

import { GitWorkspaceColumn } from "../enums/git-workspace-column.ts";
import { GitWorkspaceSort } from "./git-workspace-sort.ts";

// The order a page was last sorted in, kept in the window's storage under its page: a workspace's id, or the Dashboard's.
export class GitWorkspacePageSort {
  public readonly page: string;
  public readonly sort: GitWorkspaceSort;

  public constructor(page: string, sort: GitWorkspaceSort) {
    this.page = page;
    this.sort = sort;
  }

  // Null for a column this version doesn't have.
  public static fromJson(reader: JsonReader): GitWorkspacePageSort | null {
    const name: string = reader.readString("column");
    const column: GitWorkspaceColumn | undefined = Object.values(GitWorkspaceColumn).find(t => t === name);
    if (Object.isUndefined(column))
      return null;
    return new GitWorkspacePageSort(reader.readNonBlankString("page"), new GitWorkspaceSort(column, reader.readBoolean("isDescending")));
  }

  public toJson(): JsonValue {
    return { page: this.page, column: this.sort.column, isDescending: this.sort.isDescending };
  }
}
