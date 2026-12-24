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
import { HostAccountEntry } from "./host-account-entry.ts";

export class HostAccountList {
  private static readonly FIELDS: readonly string[] = [Resources.accountsField, Resources.notKeptField];

  public readonly accounts: readonly HostAccountEntry[];
  public readonly notKept: string | null;

  public constructor(accounts: readonly HostAccountEntry[], reader?: JsonReader, notKept: string | null = null) {
    if (new Set(accounts.map(t => t.id)).size !== accounts.length)
      FieldCheck.fail(Resources.accountsField, Resources.accountIdsExpected, reader);

    this.accounts = [...accounts];
    this.notKept = notKept;
  }

  public static fromJson(value: unknown, path?: string): HostAccountList {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostAccountList.FIELDS);
    return new HostAccountList(reader.readObjectArray(Resources.accountsField).map(t => HostAccountEntry.fromJson(t.toJson(), t.path)), reader,
      reader.hasField(Resources.notKeptField) ? reader.readNullableString(Resources.notKeptField) : null);
  }

  public toJson(): JsonObject {
    return {
      [Resources.accountsField]: this.accounts.map(t => t.toJson()),
      ...Object.isNull(this.notKept) ? {} : { [Resources.notKeptField]: this.notKept }
    };
  }
}
