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
import { GitSeenRepository } from "./git-seen-repository.ts";

export class GitPushParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.basedOnField, Resources.destinationField, Resources.seenField];

  public readonly folder: string;
  public readonly basedOn: string;
  public readonly destination: string | null;
  public readonly seen: GitSeenRepository | null;

  public constructor(folder: string, basedOn: string, reader?: JsonReader, destination: string | null = null,
    seen: GitSeenRepository | null = null) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    FieldCheck.requireText(basedOn, Resources.basedOnField, reader);
    if (!Object.isNull(destination))
      FieldCheck.requireText(destination, Resources.destinationField, reader);

    this.folder = folder;
    this.basedOn = basedOn;
    this.destination = destination;
    this.seen = seen;
  }

  public static fromJson(value: unknown, path?: string): GitPushParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitPushParams.FIELDS);
    return new GitPushParams(reader.readString(Resources.folderField), reader.readString(Resources.basedOnField), reader,
      reader.hasField(Resources.destinationField) ? reader.readString(Resources.destinationField) : null, FieldCheck.readOptionalModel(reader, Resources.seenField, GitSeenRepository.fromReader));
  }

  public toJson(): JsonObject {
    return {
      [Resources.folderField]: this.folder,
      [Resources.basedOnField]: this.basedOn,
      ...(Object.isNull(this.destination) ? {} : { [Resources.destinationField]: this.destination }),
      ...Object.isNull(this.seen) ? {} : { [Resources.seenField]: this.seen.toJson() }
    };
  }
}
