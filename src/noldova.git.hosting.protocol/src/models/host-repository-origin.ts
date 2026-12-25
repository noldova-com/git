/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class HostRepositoryOrigin {
  private static readonly FIELDS: readonly string[] = [Resources.pathField, Resources.originalPathField];

  public readonly path: string | null;
  public readonly originalPath: string | null;

  public constructor(path: string | null, originalPath: string | null, reader?: JsonReader) {
    if (!Object.isNull(path))
      FieldCheck.requirePath(path, Resources.pathField, reader);
    if (!Object.isNull(originalPath)) {
      FieldCheck.requirePath(originalPath, Resources.originalPathField, reader);
      if (Object.isNull(path))
        FieldCheck.fail(Resources.originalPathField, Resources.originalPathExpected, reader);
    }

    this.path = path;
    this.originalPath = originalPath;
  }

  public static unknown(): HostRepositoryOrigin {
    return new HostRepositoryOrigin(null, null);
  }

  public static fromJson(value: unknown, path?: string): HostRepositoryOrigin {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostRepositoryOrigin.FIELDS);
    return new HostRepositoryOrigin(reader.readNullableString(Resources.pathField), reader.readNullableString(Resources.originalPathField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.pathField]: this.path, [Resources.originalPathField]: this.originalPath };
  }
}
