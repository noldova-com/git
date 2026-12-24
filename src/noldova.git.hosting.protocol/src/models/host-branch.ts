/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { ReferenceKind } from "../enums/reference-kind.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";
import { HostActivityReference } from "./host-activity-reference.ts";
import { HostPerson } from "./host-person.ts";
import { HostPullRequestHead } from "./host-pull-request-head.ts";

export class HostBranch {
  private static readonly FIELDS: readonly string[] = [Resources.referenceField, Resources.urlField, Resources.commitField, Resources.titleField,
    Resources.authorField, Resources.authoredAtField, Resources.pullRequestField];

  public readonly reference: HostActivityReference;
  public readonly url: string;
  public readonly commit: string;
  public readonly title: string;
  public readonly author: HostPerson | null;
  public readonly authoredAt: number;
  public readonly pullRequest: HostPullRequestHead | null;

  public constructor(reference: HostActivityReference, url: string, commit: string, title: string, author: HostPerson | null, authoredAt: number,
    pullRequest: HostPullRequestHead | null, reader?: JsonReader) {
    if (reference.kind !== ReferenceKind.Branch)
      FieldCheck.fail(Resources.referenceField, Resources.branchReferenceExpected, reader);
    FieldCheck.requireHttps(url, Resources.urlField, reader);
    FieldCheck.requireCommit(commit, Resources.commitField, reader);
    FieldCheck.requirePositive(authoredAt, Resources.authoredAtField, reader);

    this.reference = reference;
    this.url = url;
    this.commit = commit;
    this.title = title;
    this.author = author;
    this.authoredAt = authoredAt;
    this.pullRequest = pullRequest;
  }

  public static fromJson(value: unknown, path?: string): HostBranch {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostBranch.FIELDS);
    const reference = reader.readObject(Resources.referenceField);
    return new HostBranch(
      HostActivityReference.fromJson(reference.toJson(), reference.path),
      reader.readString(Resources.urlField),
      reader.readString(Resources.commitField),
      reader.readString(Resources.titleField),
      FieldCheck.readNullableModel(reader, Resources.authorField, HostPerson.fromJson),
      reader.readInteger(Resources.authoredAtField),
      FieldCheck.readNullableModel(reader, Resources.pullRequestField, HostPullRequestHead.fromJson),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.referenceField]: this.reference.toJson(),
      [Resources.urlField]: this.url,
      [Resources.commitField]: this.commit,
      [Resources.titleField]: this.title,
      [Resources.authorField]: this.author?.toJson() ?? null,
      [Resources.authoredAtField]: this.authoredAt,
      [Resources.pullRequestField]: this.pullRequest?.toJson() ?? null
    };
  }
}
