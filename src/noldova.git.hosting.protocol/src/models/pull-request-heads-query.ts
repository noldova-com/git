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

export class PullRequestHeadsQuery {
  private static readonly FIELDS: readonly string[] = [Resources.hostField, Resources.pathField, Resources.pageField];

  public readonly host: string;
  public readonly path: string;
  public readonly page: number;

  public constructor(host: string, path: string, page: number = 1, reader?: JsonReader) {
    FieldCheck.requireText(host, Resources.hostField, reader);
    FieldCheck.requirePath(path, Resources.pathField, reader);
    FieldCheck.requirePositive(page, Resources.pageField, reader);

    this.host = host;
    this.path = path;
    this.page = page;
  }

  public static fromJson(value: unknown, path?: string): PullRequestHeadsQuery {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, PullRequestHeadsQuery.FIELDS);
    return new PullRequestHeadsQuery(reader.readString(Resources.hostField), reader.readString(Resources.pathField),
      reader.hasField(Resources.pageField) ? reader.readInteger(Resources.pageField) : 1, reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.hostField]: this.host,
      [Resources.pathField]: this.path,
      ...this.page === 1 ? {} : { [Resources.pageField]: this.page }
    };
  }
}
