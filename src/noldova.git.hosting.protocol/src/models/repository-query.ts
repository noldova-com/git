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

export class RepositoryQuery {
  private static readonly FIELDS: readonly string[] = [Resources.hostField, Resources.pathField, Resources.isQuietField];

  public readonly host: string;
  public readonly path: string;
  public readonly isQuiet: boolean;

  public constructor(host: string, path: string, reader?: JsonReader, isQuiet: boolean = false) {
    FieldCheck.requireText(host, Resources.hostField, reader);
    FieldCheck.requirePath(path, Resources.pathField, reader);

    this.host = host;
    this.path = path;
    this.isQuiet = isQuiet;
  }

  public static fromJson(value: unknown, path?: string): RepositoryQuery {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, RepositoryQuery.FIELDS);
    return new RepositoryQuery(reader.readString(Resources.hostField), reader.readString(Resources.pathField), reader,
      reader.hasField(Resources.isQuietField) && reader.readBoolean(Resources.isQuietField));
  }

  public toJson(): JsonObject {
    const json: JsonObject = { [Resources.hostField]: this.host, [Resources.pathField]: this.path };
    return this.isQuiet ? { ...json, [Resources.isQuietField]: true } : json;
  }
}
