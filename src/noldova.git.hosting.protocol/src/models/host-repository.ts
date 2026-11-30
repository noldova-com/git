/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class HostRepository {
  private static readonly FIELDS: readonly string[] = [Resources.nameField, Resources.urlField, Resources.isPrivateField, Resources.pushedAtField,
    Resources.ownerField, Resources.isForkField];

  public readonly name: string;
  public readonly url: string;
  public readonly isPrivate: boolean;
  public readonly pushedAt: number | null;
  public readonly owner: string;
  public readonly isFork: boolean;

  public constructor(name: string, url: string, isPrivate: boolean, pushedAt: number | null, owner: string, isFork: boolean, reader?: JsonReader) {
    FieldCheck.requireText(name, Resources.nameField, reader);
    FieldCheck.requireHttps(url, Resources.urlField, reader);
    if (!Object.isNull(pushedAt))
      FieldCheck.requirePositive(pushedAt, Resources.pushedAtField, reader);
    FieldCheck.requireText(owner, Resources.ownerField, reader);

    this.name = name;
    this.url = url;
    this.isPrivate = isPrivate;
    this.pushedAt = pushedAt;
    this.owner = owner;
    this.isFork = isFork;
  }

  public static fromJson(value: unknown, path?: string): HostRepository {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostRepository.FIELDS);
    return new HostRepository(
      reader.readString(Resources.nameField),
      reader.readString(Resources.urlField),
      reader.readBoolean(Resources.isPrivateField),
      reader.readNullableInteger(Resources.pushedAtField),
      reader.readString(Resources.ownerField),
      reader.readBoolean(Resources.isForkField),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.nameField]: this.name,
      [Resources.urlField]: this.url,
      [Resources.isPrivateField]: this.isPrivate,
      [Resources.pushedAtField]: this.pushedAt,
      [Resources.ownerField]: this.owner,
      [Resources.isForkField]: this.isFork
    };
  }
}
