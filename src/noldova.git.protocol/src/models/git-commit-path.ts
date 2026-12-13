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

export class GitCommitPath {
  private static readonly FIELDS: readonly string[] = [Resources.idField, Resources.pathsField];

  public readonly id: string;
  public readonly paths: readonly string[];

  public constructor(id: string, paths: readonly string[], reader?: JsonReader) {
    FieldCheck.requireObjectId(id, Resources.idField, reader);
    if (paths.length > Resources.maximumPathCount)
      FieldCheck.fail(Resources.pathsField, Resources.diffPathCountExpected, reader);
    paths.forEach((path, index) => FieldCheck.requireRelativePath(path, Resources.formatItemField(Resources.pathsField, index), reader));

    this.id = id;
    this.paths = [...paths];
  }

  public static fromJson(value: unknown, path?: string): GitCommitPath {
    return GitCommitPath.fromReader(JsonReader.fromValue(value, path));
  }

  public static fromReader(reader: JsonReader): GitCommitPath {
    FieldCheck.refuseUnknownFields(reader, GitCommitPath.FIELDS);
    return new GitCommitPath(reader.readString(Resources.idField), reader.readStringArray(Resources.pathsField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.idField]: this.id, [Resources.pathsField]: [...this.paths] };
  }
}
