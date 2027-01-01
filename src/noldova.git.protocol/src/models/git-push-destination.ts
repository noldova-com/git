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

export class GitPushDestination {
  private static readonly FIELDS: readonly string[] = [Resources.idField, Resources.placesField];

  public readonly id: string;
  public readonly places: readonly string[];

  public constructor(id: string, reader?: JsonReader, places: readonly string[] = []) {
    FieldCheck.requireText(id, Resources.idField, reader);

    this.id = id;
    this.places = places;
  }

  public static fromJson(value: unknown, path?: string): GitPushDestination {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitPushDestination.FIELDS);
    return new GitPushDestination(reader.readString(Resources.idField), reader,
      reader.hasField(Resources.placesField) ? reader.readStringArray(Resources.placesField) : []);
  }

  public toJson(): JsonObject {
    return { [Resources.idField]: this.id, ...this.places.length === 0 ? {} : { [Resources.placesField]: [...this.places] } };
  }
}
