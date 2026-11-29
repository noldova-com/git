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

export class GitCloneParams {
  private static readonly FIELDS: readonly string[] = [Resources.urlField, Resources.folderField, Resources.progressField];

  public readonly url: string;
  public readonly folder: string;
  public readonly progress: string | null;

  public constructor(url: string, folder: string, progress: string | null = null, reader?: JsonReader) {
    FieldCheck.requireText(url, Resources.urlField, reader);
    FieldCheck.requireLine(url, Resources.urlField, reader);
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    if (progress !== null) {
      FieldCheck.requireText(progress, Resources.progressField, reader);
      FieldCheck.requireLine(progress, Resources.progressField, reader);
    }

    this.url = url;
    this.folder = folder;
    this.progress = progress;
  }

  public static fromJson(value: unknown, path?: string): GitCloneParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitCloneParams.FIELDS);
    return new GitCloneParams(reader.readString(Resources.urlField), reader.readString(Resources.folderField),
      reader.hasField(Resources.progressField) ? reader.readString(Resources.progressField) : null, reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.urlField]: this.url,
      [Resources.folderField]: this.folder,
      ...this.progress === null ? {} : { [Resources.progressField]: this.progress }
    };
  }
}
