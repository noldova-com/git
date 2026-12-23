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

export class PullRequestFollow {
  private static readonly FIELDS: readonly string[] = [Resources.followerField, Resources.referencesField, Resources.isOpenedField];

  public readonly follower: string;
  public readonly references: readonly HostReference[];
  public readonly isOpened: boolean;

  public constructor(follower: string, references: readonly HostReference[], isOpened: boolean = false, reader?: JsonReader) {
    FieldCheck.requireText(follower, Resources.followerField, reader);
    if (references.length > Resources.maximumReferences)
      FieldCheck.fail(Resources.referencesField, Resources.referencesExpected, reader);

    this.follower = follower;
    this.references = [...references];
    this.isOpened = isOpened;
  }

  public static fromJson(value: unknown, path?: string): PullRequestFollow {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, PullRequestFollow.FIELDS);
    return new PullRequestFollow(reader.readString(Resources.followerField),
      reader.readObjectArray(Resources.referencesField).map(t => HostReference.fromJson(t.toJson(), t.path)),
      reader.hasField(Resources.isOpenedField) && reader.readBoolean(Resources.isOpenedField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.followerField]: this.follower, [Resources.referencesField]: this.references.map(t => t.toJson()), [Resources.isOpenedField]: this.isOpened };
  }
}
