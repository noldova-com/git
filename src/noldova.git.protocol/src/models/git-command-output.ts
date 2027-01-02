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
import { GitCommand } from "./git-command.ts";

export class GitCommandOutput {
  private static readonly FIELDS: readonly string[] = [Resources.commandField, Resources.outputField];

  public readonly command: GitCommand;
  public readonly output: string;

  public constructor(command: GitCommand, output: string, reader?: JsonReader) {
    FieldCheck.requireText(output, Resources.outputField, reader);
    if (output.length > Resources.maximumCommandOutput)
      FieldCheck.fail(Resources.outputField, Resources.commandOutputExpected, reader);

    this.command = command;
    this.output = output;
  }

  public static fromJson(value: unknown, path?: string): GitCommandOutput {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitCommandOutput.FIELDS);
    return new GitCommandOutput(FieldCheck.readModel(reader, Resources.commandField, GitCommand.fromReader), reader.readString(Resources.outputField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.commandField]: this.command.toJson(), [Resources.outputField]: this.output };
  }
}
