/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type JsonObject, JsonReader } from "@noldova/context.json";

import { ClonePhase } from "../enums/clone-phase.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class GitCloneProgress {
  private static readonly FIELDS: readonly string[] = [Resources.progressField, Resources.phaseField, Resources.percentField];

  public readonly progress: string;
  public readonly phase: ClonePhase;
  public readonly percent: number;

  public constructor(progress: string, phase: ClonePhase, percent: number, reader?: JsonReader) {
    FieldCheck.requireText(progress, Resources.progressField, reader);
    FieldCheck.requireLine(progress, Resources.progressField, reader);
    FieldCheck.requirePercent(percent, Resources.percentField, reader);

    this.progress = progress;
    this.phase = phase;
    this.percent = percent;
  }

  public static fromJson(value: unknown, path?: string): GitCloneProgress {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitCloneProgress.FIELDS);
    return new GitCloneProgress(reader.readString(Resources.progressField), reader.readOneOf(Resources.phaseField, Object.values(ClonePhase)),
      reader.readInteger(Resources.percentField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.progressField]: this.progress, [Resources.phaseField]: this.phase, [Resources.percentField]: this.percent };
  }
}
