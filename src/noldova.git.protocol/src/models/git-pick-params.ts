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
import { GitSeenRepository } from "./git-seen-repository.ts";

export class GitPickParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.idField, Resources.basedOnField, Resources.seenField];

  public readonly folder: string;
  public readonly id: string;
  public readonly basedOn: string;
  public readonly seen: GitSeenRepository | null;

  public constructor(folder: string, id: string, basedOn: string, reader?: JsonReader, seen: GitSeenRepository | null = null) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    FieldCheck.requireObjectId(id, Resources.idField, reader);
    FieldCheck.requireText(basedOn, Resources.basedOnField, reader);

    this.folder = folder;
    this.id = id;
    this.basedOn = basedOn;
    this.seen = seen;
  }

  public static fromJson(value: unknown, path?: string): GitPickParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitPickParams.FIELDS);
    return new GitPickParams(reader.readString(Resources.folderField), reader.readString(Resources.idField), reader.readString(Resources.basedOnField), reader,
      FieldCheck.readOptionalModel(reader, Resources.seenField, GitSeenRepository.fromReader));
  }

  public toJson(): JsonObject {
    return { [Resources.folderField]: this.folder, [Resources.idField]: this.id, [Resources.basedOnField]: this.basedOn,
      ...Object.isNull(this.seen) ? {} : { [Resources.seenField]: this.seen.toJson() } };
  }
}
