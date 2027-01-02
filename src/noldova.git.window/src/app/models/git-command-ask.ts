/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { type JsonObject, JsonReader } from "@noldova/context.json";
import { GitFolderParams } from "@noldova/git.protocol";

import { Resources } from "../../resources.ts";

// Which command log is asked for, by its folder, and at which failed command, if any.
export class GitCommandAsk {
  public readonly folder: string;
  public readonly commandId: string | null;

  public constructor(folder: string, commandId: string | null) {
    this.folder = folder;
    this.commandId = commandId;
  }

  public static fromJson(value: unknown): GitCommandAsk {
    const reader: JsonReader = JsonReader.fromValue(value);
    return new GitCommandAsk(new GitFolderParams(reader.readString(Resources.commandLogFolderField)).folder, reader.readOptionalString(Resources.commandLogCommandField) ?? null);
  }

  public toJson(): JsonObject {
    return { [Resources.commandLogFolderField]: this.folder, [Resources.commandLogCommandField]: this.commandId };
  }
}
