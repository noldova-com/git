/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// A git command a scripted runner fails, and the exit code it fails with.
export class ScriptedFailure {
  public readonly command: string;
  public readonly code: number;

  public constructor(command: string, code: number) {
    this.command = command;
    this.code = code;
  }
}
