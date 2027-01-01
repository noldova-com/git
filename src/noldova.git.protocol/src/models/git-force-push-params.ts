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

export class GitForcePushParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.expectedField, Resources.basedOnField, Resources.destinationField];

  public readonly folder: string;
  public readonly expected: string;
  public readonly basedOn: string;
  public readonly destination: string | null;

  public constructor(folder: string, expected: string, basedOn: string, reader?: JsonReader, destination: string | null = null) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    FieldCheck.requireObjectId(expected, Resources.expectedField, reader);
    FieldCheck.requireText(basedOn, Resources.basedOnField, reader);
    if (!Object.isNull(destination))
      FieldCheck.requireText(destination, Resources.destinationField, reader);

    this.folder = folder;
    this.expected = expected;
    this.basedOn = basedOn;
    this.destination = destination;
  }

  public static fromJson(value: unknown, path?: string): GitForcePushParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitForcePushParams.FIELDS);
    return new GitForcePushParams(reader.readString(Resources.folderField), reader.readString(Resources.expectedField), reader.readString(Resources.basedOnField), reader,
      reader.hasField(Resources.destinationField) ? reader.readString(Resources.destinationField) : null);
  }

  public toJson(): JsonObject {
    return {
      [Resources.folderField]: this.folder, [Resources.expectedField]: this.expected, [Resources.basedOnField]: this.basedOn,
      ...(Object.isNull(this.destination) ? {} : { [Resources.destinationField]: this.destination })
    };
  }
}
