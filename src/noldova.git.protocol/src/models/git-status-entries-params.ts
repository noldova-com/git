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

export class GitStatusEntriesParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.fingerprintField, Resources.skipField];

  public readonly folder: string;
  public readonly fingerprint: string;
  public readonly skip: number;

  public constructor(folder: string, fingerprint: string, skip: number, reader?: JsonReader) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    FieldCheck.requireText(fingerprint, Resources.fingerprintField, reader);
    if (!Number.isSafeInteger(skip) || skip < 0)
      FieldCheck.fail(Resources.skipField, Resources.skipExpected, reader);

    this.folder = folder;
    this.fingerprint = fingerprint;
    this.skip = skip;
  }

  public static fromJson(value: unknown, path?: string): GitStatusEntriesParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitStatusEntriesParams.FIELDS);

    return new GitStatusEntriesParams(reader.readString(Resources.folderField), reader.readString(Resources.fingerprintField), reader.readInteger(Resources.skipField),
      reader);
  }

  public toJson(): JsonObject {
    return { [Resources.folderField]: this.folder, [Resources.fingerprintField]: this.fingerprint, [Resources.skipField]: this.skip };
  }
}
