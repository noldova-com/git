/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { JsonReader } from "@noldova/context.json";

import { ProtocolFieldException } from "../exceptions/protocol-field.exception.ts";
import { Resources } from "../resources.ts";

export class FieldCheck {
  public static fail(field: string, expectation: string, reader?: JsonReader, index?: number): never {
    throw new ProtocolFieldException(FieldCheck.pathOf(field, reader, index), expectation);
  }

  public static refuseUnknownFields(reader: JsonReader, known: readonly string[]): void {
    for (const field of Object.keys(reader.toJson()))
      if (!known.includes(field))
        FieldCheck.fail(field, Resources.unknownField, reader);
  }

  public static readNullableMember<T extends string>(reader: JsonReader, field: string, members: readonly T[]): T | null {
    return Object.isNull(reader.readValue(field)) ? null : reader.readOneOf(field, members);
  }

  public static readNullableModel<T>(reader: JsonReader, field: string, fromReader: (reader: JsonReader) => T): T | null {
    const child: JsonReader | null = reader.readNullableObject(field);
    return Object.isNull(child) ? null : fromReader(child);
  }

  public static readOptionalModel<T>(reader: JsonReader, field: string, fromReader: (reader: JsonReader) => T): T | null {
    return reader.hasField(field) ? FieldCheck.readNullableModel(reader, field, fromReader) : null;
  }

  public static readModel<T>(reader: JsonReader, field: string, fromReader: (reader: JsonReader) => T): T {
    return fromReader(reader.readObject(field));
  }

  public static readModels<T>(reader: JsonReader, field: string, fromReader: (reader: JsonReader) => T): readonly T[] {
    return reader.readObjectArray(field).map(t => fromReader(t));
  }

  public static requireText(value: string, field: string, reader?: JsonReader, index?: number): void {
    if (value.length === 0)
      FieldCheck.fail(field, Resources.nonEmptyTextExpected, reader, index);
  }

  public static requireCount(value: number, field: string, reader?: JsonReader, index?: number): void {
    if (!Number.isSafeInteger(value) || value < 0)
      FieldCheck.fail(field, Resources.countExpected, reader, index);
  }

  public static requirePercent(value: number, field: string, reader?: JsonReader): void {
    if (!Number.isSafeInteger(value) || value < 0 || value > Resources.maximumPercent)
      FieldCheck.fail(field, Resources.percentExpected, reader);
  }

  public static requirePositive(value: number | null, field: string, reader?: JsonReader): void {
    if (Object.isNull(value) || !Number.isSafeInteger(value) || value < 1)
      FieldCheck.fail(field, Resources.positiveExpected, reader);
  }

  public static requireObjectId(value: string, field: string, reader?: JsonReader, index?: number): void {
    if (!Resources.objectIdPattern.test(value))
      FieldCheck.fail(field, Resources.objectIdExpected, reader, index);
  }

  public static requirePathBytes(value: string | undefined, field: string, reader?: JsonReader, index?: number): void {
    if (!Object.isUndefined(value) && (value.length === 0 || !Resources.base64Pattern.test(value)))
      FieldCheck.fail(field, Resources.pathBytesExpected, reader, index);
  }

  public static requireMode(value: string | null, field: string, reader?: JsonReader): void {
    if (!Object.isNull(value) && !Resources.modePattern.test(value))
      FieldCheck.fail(field, Resources.modeExpected, reader);
  }

  public static requireFolder(value: string, field: string, reader?: JsonReader, index?: number): void {
    if (value.length > Resources.maximumPathLength || !Resources.absolutePathPattern.test(value))
      FieldCheck.fail(field, Resources.folderExpected, reader, index);
  }

  public static requireRelativePath(value: string, field: string, reader?: JsonReader, index?: number): void {
    if (value.length === 0
      || value.length > Resources.maximumPathLength
      || Resources.absolutePathPattern.test(value)
      || Resources.refusedPathStartPattern.test(value)
      || value.includes(Resources.nulCharacter)
      || value.split(Resources.pathSeparatorPattern).includes(Resources.parentSegment))
      FieldCheck.fail(field, Resources.relativePathExpected, reader, index);
  }

  public static requireBranchName(value: string, field: string, reader?: JsonReader, index?: number): void {
    if (!FieldCheck.isBranchName(value))
      FieldCheck.fail(field, Resources.branchNameExpected, reader, index);
  }

  public static isBranchName(value: string): boolean {
    return value.length > 0
      && value.length <= Resources.maximumBranchNameLength
      && !value.startsWith(Resources.optionPrefix)
      && value !== Resources.headShorthand
      && value !== Resources.headName
      && !Resources.refusedBranchPattern.test(value)
      && value.split(Resources.branchSegmentSeparator).every(t => t.length > 0 && !t.startsWith(Resources.hiddenPrefix) && !t.endsWith(Resources.lockSuffix));
  }

  public static requireNoNul(value: string, field: string, reader?: JsonReader): void {
    if (value.includes(Resources.nulCharacter))
      FieldCheck.fail(field, Resources.noNulExpected, reader);
  }

  public static requireLine(value: string, field: string, reader?: JsonReader): void {
    if (value.length > Resources.maximumLineLength || Resources.controlCharacterPattern.test(value))
      FieldCheck.fail(field, Resources.lineExpected, reader);
  }

  public static requireNull(value: unknown, field: string, reader?: JsonReader): void {
    if (!Object.isNull(value))
      FieldCheck.fail(field, Resources.nullExpected, reader);
  }

  public static requireAbsent(value: unknown, field: string, reader?: JsonReader): void {
    if (!Object.isUndefined(value))
      FieldCheck.fail(field, Resources.absentExpected, reader);
  }

  private static pathOf(field: string, reader?: JsonReader, index?: number): string {
    const path: string = Object.isUndefined(reader) ? field : JsonReader.formatKeyPath(reader.path, field);
    return Object.isUndefined(index) ? path : Resources.formatItemPath(path, index);
  }
}
