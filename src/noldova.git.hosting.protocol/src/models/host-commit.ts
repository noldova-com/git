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

export class HostCommit {
  private static readonly FIELDS: readonly string[] = [Resources.referenceField, Resources.commitField, Resources.titleField, Resources.urlField,
    Resources.authorField, Resources.authoredAtField, Resources.additionsField, Resources.deletionsField, Resources.changedFilesField];

  public readonly reference: HostActivityReference;
  public readonly commit: string;
  public readonly title: string;
  public readonly url: string;
  public readonly author: HostPerson | null;
  public readonly authoredAt: number;
  public readonly additions: number;
  public readonly deletions: number;
  public readonly changedFiles: number | null;

  public constructor(reference: HostActivityReference, commit: string, title: string, url: string, author: HostPerson | null, authoredAt: number,
    additions: number, deletions: number, changedFiles: number | null, reader?: JsonReader) {
    if (reference.kind !== ReferenceKind.Commit)
      FieldCheck.fail(Resources.referenceField, Resources.commitReferenceExpected, reader);
    FieldCheck.requireCommit(commit, Resources.commitField, reader);
    FieldCheck.requireText(title, Resources.titleField, reader);
    FieldCheck.requireHttps(url, Resources.urlField, reader);
    FieldCheck.requirePositive(authoredAt, Resources.authoredAtField, reader);
    FieldCheck.requireCount(additions, Resources.additionsField, reader);
    FieldCheck.requireCount(deletions, Resources.deletionsField, reader);
    if (!Object.isNull(changedFiles))
      FieldCheck.requireCount(changedFiles, Resources.changedFilesField, reader);

    this.reference = reference;
    this.commit = commit;
    this.title = title;
    this.url = url;
    this.author = author;
    this.authoredAt = authoredAt;
    this.additions = additions;
    this.deletions = deletions;
    this.changedFiles = changedFiles;
  }

  public static fromJson(value: unknown, path?: string): HostCommit {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostCommit.FIELDS);
    const reference = reader.readObject(Resources.referenceField);
    return new HostCommit(
      HostActivityReference.fromJson(reference.toJson(), reference.path),
      reader.readString(Resources.commitField),
      reader.readString(Resources.titleField),
      reader.readString(Resources.urlField),
      FieldCheck.readNullableModel(reader, Resources.authorField, HostPerson.fromJson),
      reader.readInteger(Resources.authoredAtField),
      reader.readInteger(Resources.additionsField),
      reader.readInteger(Resources.deletionsField),
      reader.readNullableInteger(Resources.changedFilesField),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.referenceField]: this.reference.toJson(),
      [Resources.commitField]: this.commit,
      [Resources.titleField]: this.title,
      [Resources.urlField]: this.url,
      [Resources.authorField]: this.author?.toJson() ?? null,
      [Resources.authoredAtField]: this.authoredAt,
      [Resources.additionsField]: this.additions,
      [Resources.deletionsField]: this.deletions,
      [Resources.changedFilesField]: this.changedFiles
    };
  }
}
