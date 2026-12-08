/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type JsonObject, JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class GitStageProgress {
  private static readonly FIELDS: readonly string[] = [Resources.progressField, Resources.doneField, Resources.totalField];

  public readonly progress: string;
  public readonly done: number;
  public readonly total: number;

  public constructor(progress: string, done: number, total: number, reader?: JsonReader) {
    FieldCheck.requireText(progress, Resources.progressField, reader);
    FieldCheck.requireLine(progress, Resources.progressField, reader);
    FieldCheck.requireCount(total, Resources.totalField, reader);
    FieldCheck.requireCount(done, Resources.doneField, reader);
    if (done > total)
      FieldCheck.fail(Resources.doneField, Resources.doneExpected, reader);

    this.progress = progress;
    this.done = done;
    this.total = total;
  }

  public static fromJson(value: unknown, path?: string): GitStageProgress {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitStageProgress.FIELDS);

    return new GitStageProgress(reader.readString(Resources.progressField), reader.readInteger(Resources.doneField), reader.readInteger(Resources.totalField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.progressField]: this.progress, [Resources.doneField]: this.done, [Resources.totalField]: this.total };
  }
}
