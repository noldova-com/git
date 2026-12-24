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

export class HostActivityReference {
  private static readonly FIELDS: readonly string[] = [Resources.hostField, Resources.ownerField, Resources.repositoryField, Resources.kindField, Resources.idField,
    Resources.placeField];
  private static readonly KINDS: readonly ReferenceKind[] = [ReferenceKind.Run, ReferenceKind.Commit, ReferenceKind.Branch];

  public readonly host: string;
  public readonly owner: string;
  public readonly repository: string;
  public readonly kind: ReferenceKind;
  public readonly id: string;
  public readonly place: string | null;

  public constructor(host: string, owner: string, repository: string, kind: ReferenceKind, id: string, reader?: JsonReader, place: string | null = null) {
    FieldCheck.requireText(host, Resources.hostField, reader);
    FieldCheck.requirePath(owner, Resources.ownerField, reader);
    FieldCheck.requireName(repository, Resources.repositoryField, reader);
    if (!HostActivityReference.KINDS.includes(kind))
      FieldCheck.fail(Resources.kindField, Resources.activityKindExpected, reader);
    if (kind === ReferenceKind.Run && !Resources.runIdPattern.test(id))
      FieldCheck.fail(Resources.idField, Resources.runIdExpected, reader);
    if (kind === ReferenceKind.Commit && !Resources.commitIdPattern.test(id))
      FieldCheck.fail(Resources.idField, Resources.commitIdExpected, reader);
    if (kind === ReferenceKind.Branch && !Resources.branchIdPattern.test(id))
      FieldCheck.fail(Resources.idField, Resources.branchIdExpected, reader);
    if (!Object.isNull(place))
      FieldCheck.requirePlace(place, Resources.placeField, reader);

    this.host = host;
    this.owner = owner;
    this.repository = repository;
    this.kind = kind;
    this.id = id;
    this.place = place;
  }

  public get text(): string {
    if (this.kind === ReferenceKind.Branch)
      return Resources.formatBranchReference(this.owner, this.repository, this.id);
    return this.kind === ReferenceKind.Run ? Resources.formatRunReference(this.owner, this.repository, this.id)
      : Resources.formatCommitReference(this.owner, this.repository, this.id.slice(0, Resources.shortCommitLength));
  }

  public static fromJson(value: unknown, path?: string): HostActivityReference {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostActivityReference.FIELDS);
    return new HostActivityReference(
      reader.readString(Resources.hostField),
      reader.readString(Resources.ownerField),
      reader.readString(Resources.repositoryField),
      reader.readOneOf(Resources.kindField, HostActivityReference.KINDS),
      reader.readString(Resources.idField),
      reader,
      reader.hasField(Resources.placeField) ? reader.readNullableString(Resources.placeField) : null);
  }

  public toJson(): JsonObject {
    return {
      [Resources.hostField]: this.host,
      [Resources.ownerField]: this.owner,
      [Resources.repositoryField]: this.repository,
      [Resources.kindField]: this.kind,
      [Resources.idField]: this.id,
      ...(Object.isNull(this.place) ? {} : { [Resources.placeField]: this.place })
    };
  }
}
