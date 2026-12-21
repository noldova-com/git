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
import { HostReference } from "./host-reference.ts";

export class HostReferenceList {
  public static readonly maximumReferences: number = Resources.maximumReferences;

  private static readonly FIELDS: readonly string[] = [Resources.referencesField];

  public readonly references: readonly HostReference[];

  public constructor(references: readonly HostReference[], reader?: JsonReader) {
    if (references.length > Resources.maximumReferences)
      FieldCheck.fail(Resources.referencesField, Resources.referencesExpected, reader);

    this.references = [...references];
  }

  public static fromJson(value: unknown, path?: string): HostReferenceList {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostReferenceList.FIELDS);
    return new HostReferenceList(reader.readObjectArray(Resources.referencesField).map(t => HostReference.fromJson(t.toJson(), t.path)), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.referencesField]: this.references.map(t => t.toJson()) };
  }
}
