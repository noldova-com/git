/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonReader, JsonValue } from "@noldova/context.json";

export class GitCommitDraft {
  public readonly folder: string;
  public readonly message: string;

  public constructor(folder: string, message: string) {
    this.folder = folder;
    this.message = message;
  }

  public static fromJson(reader: JsonReader): GitCommitDraft {
    return new GitCommitDraft(reader.readNonBlankString("folder"), reader.readNonBlankString("message"));
  }

  public toJson(): JsonValue {
    return { folder: this.folder, message: this.message };
  }
}
