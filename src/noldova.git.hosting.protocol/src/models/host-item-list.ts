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
import { HostItem } from "./host-item.ts";

export class HostItemList {
  private static readonly FIELDS: readonly string[] = [Resources.itemsField];

  public readonly items: readonly HostItem[];

  public constructor(items: readonly HostItem[], reader?: JsonReader) {
    if (items.length > Resources.maximumReferences)
      FieldCheck.fail(Resources.itemsField, Resources.itemsExpected, reader);

    this.items = [...items];
  }

  public static fromJson(value: unknown, path?: string): HostItemList {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostItemList.FIELDS);
    return new HostItemList(reader.readObjectArray(Resources.itemsField).map(t => HostItem.fromJson(t.toJson(), t.path)), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.itemsField]: this.items.map(t => t.toJson()) };
  }
}
