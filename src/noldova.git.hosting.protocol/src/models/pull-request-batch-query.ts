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
import { RepositoryBranch } from "./repository-branch.ts";

export class PullRequestBatchQuery {
  public static readonly maximumCount: number = Resources.maximumPullRequestBatch;

  private static readonly FIELDS: readonly string[] = [Resources.referencesField, Resources.branchesField];

  public readonly references: readonly HostReference[];
  public readonly branches: readonly RepositoryBranch[];

  public constructor(references: readonly HostReference[], branches: readonly RepositoryBranch[], reader?: JsonReader) {
    if (references.length + branches.length > Resources.maximumPullRequestBatch)
      FieldCheck.fail(Resources.referencesField, Resources.pullRequestBatchExpected, reader);

    this.references = [...references];
    this.branches = [...branches];
  }

  public static fromJson(value: unknown, path?: string): PullRequestBatchQuery {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, PullRequestBatchQuery.FIELDS);
    return new PullRequestBatchQuery(
      reader.readObjectArray(Resources.referencesField).map(t => HostReference.fromJson(t.toJson(), t.path)),
      reader.readObjectArray(Resources.branchesField).map(t => RepositoryBranch.fromJson(t.toJson(), t.path)),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.referencesField]: this.references.map(t => t.toJson()),
      [Resources.branchesField]: this.branches.map(t => t.toJson())
    };
  }
}
