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
import { GitCommitPath } from "./git-commit-path.ts";

export class GitCommitPaths {
  private static readonly FIELDS: readonly string[] = [Resources.commitsField];

  public readonly commits: readonly GitCommitPath[];

  public constructor(commits: readonly GitCommitPath[], reader?: JsonReader) {
    if (commits.length > Resources.maximumGraphLimit)
      FieldCheck.fail(Resources.commitsField, Resources.graphCommitsExpected, reader);

    this.commits = [...commits];
  }

  public static fromJson(value: unknown, path?: string): GitCommitPaths {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitCommitPaths.FIELDS);
    return new GitCommitPaths(FieldCheck.readModels(reader, Resources.commitsField, GitCommitPath.fromReader), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.commitsField]: this.commits.map(t => t.toJson()) };
  }
}
