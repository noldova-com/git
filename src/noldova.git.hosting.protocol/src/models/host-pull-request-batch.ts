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
import { HostPullRequestBatchEntry } from "./host-pull-request-batch-entry.ts";

export class HostPullRequestBatch {
  private static readonly FIELDS: readonly string[] = [Resources.referencesField, Resources.branchesField];

  public readonly references: readonly HostPullRequestBatchEntry[];
  public readonly branches: readonly HostPullRequestBatchEntry[];

  public constructor(references: readonly HostPullRequestBatchEntry[], branches: readonly HostPullRequestBatchEntry[], reader?: JsonReader) {
    if (references.length + branches.length > Resources.maximumPullRequestBatch)
      FieldCheck.fail(Resources.referencesField, Resources.pullRequestBatchExpected, reader);

    this.references = [...references];
    this.branches = [...branches];
  }

  public static fromJson(value: unknown, path?: string): HostPullRequestBatch {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostPullRequestBatch.FIELDS);
    return new HostPullRequestBatch(
      reader.readObjectArray(Resources.referencesField).map(t => HostPullRequestBatchEntry.fromJson(t.toJson(), t.path)),
      reader.readObjectArray(Resources.branchesField).map(t => HostPullRequestBatchEntry.fromJson(t.toJson(), t.path)),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.referencesField]: this.references.map(t => t.toJson()),
      [Resources.branchesField]: this.branches.map(t => t.toJson())
    };
  }
}
