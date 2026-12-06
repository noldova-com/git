/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonReader } from "@noldova/context.json";

import { Resources } from "../../resources.ts";

export class GitDiffTarget {
  public readonly folder: string;
  public readonly path: string;
  public readonly staged: boolean;

  public constructor(folder: string, path: string, staged: boolean) {
    this.folder = folder;
    this.path = path;
    this.staged = staged;
  }

  public get title(): string {
    return Resources.formatDiffTitle(this.path, this.staged);
  }

  public static fromInstance(instance: string): GitDiffTarget {
    const value: unknown = JSON.parse(instance);
    const reader: JsonReader = JsonReader.fromValue(value);
    return new GitDiffTarget(reader.readString(Resources.diffFolderField), reader.readString(Resources.diffPathField), reader.readBoolean(Resources.diffStagedField));
  }

  public toInstance(): string {
    return JSON.stringify({ [Resources.diffFolderField]: this.folder, [Resources.diffPathField]: this.path, [Resources.diffStagedField]: this.staged });
  }
}
