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

export class GitVisibleParams {
  private static readonly FIELDS: readonly string[] = [Resources.visibleField];

  public readonly visible: boolean;

  public constructor(visible: boolean) {
    this.visible = visible;
  }

  public static fromJson(value: unknown, path?: string): GitVisibleParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitVisibleParams.FIELDS);
    return new GitVisibleParams(reader.readBoolean(Resources.visibleField));
  }

  public toJson(): JsonObject {
    return { [Resources.visibleField]: this.visible };
  }
}
