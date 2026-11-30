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

export class RepositorySearch {
  private static readonly FIELDS: readonly string[] = [Resources.accountField, Resources.textField];

  public readonly account: number;
  public readonly text: string;

  public constructor(account: number, text: string, reader?: JsonReader) {
    FieldCheck.requirePositive(account, Resources.accountField, reader);
    FieldCheck.requireText(text, Resources.textField, reader);

    this.account = account;
    this.text = text;
  }

  public static fromJson(value: unknown, path?: string): RepositorySearch {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, RepositorySearch.FIELDS);
    return new RepositorySearch(reader.readInteger(Resources.accountField), reader.readString(Resources.textField), reader);
  }

  public matches(name: string): boolean {
    return name.toLowerCase().includes(this.text.trim().toLowerCase());
  }

  public toJson(): JsonObject {
    return { [Resources.accountField]: this.account, [Resources.textField]: this.text };
  }
}
