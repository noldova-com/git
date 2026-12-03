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

export class GitUndoCancelParams {
  private static readonly FIELDS: readonly string[] = [Resources.progressField];

  public readonly progress: string;

  public constructor(progress: string, reader?: JsonReader) {
    FieldCheck.requireText(progress, Resources.progressField, reader);
    FieldCheck.requireLine(progress, Resources.progressField, reader);

    this.progress = progress;
  }

  public static fromJson(value: unknown, path?: string): GitUndoCancelParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitUndoCancelParams.FIELDS);
    return new GitUndoCancelParams(reader.readString(Resources.progressField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.progressField]: this.progress };
  }
}
