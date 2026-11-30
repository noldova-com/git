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

export class RepositoryListQuery {
  private static readonly FIELDS: readonly string[] = [Resources.accountField, Resources.isFreshField];

  public readonly account: number;
  public readonly isFresh: boolean;

  public constructor(account: number, isFresh: boolean, reader?: JsonReader) {
    FieldCheck.requirePositive(account, Resources.accountField, reader);

    this.account = account;
    this.isFresh = isFresh;
  }

  public static fromJson(value: unknown, path?: string): RepositoryListQuery {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, RepositoryListQuery.FIELDS);
    return new RepositoryListQuery(reader.readInteger(Resources.accountField),
      reader.hasField(Resources.isFreshField) && reader.readBoolean(Resources.isFreshField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.accountField]: this.account, [Resources.isFreshField]: this.isFresh };
  }
}
