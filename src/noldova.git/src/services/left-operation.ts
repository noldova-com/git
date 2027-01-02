/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { GitOperation } from "@noldova/git.protocol";

import { OperationLeftException } from "../exceptions/operation-left.exception.ts";
import type { IUntrustedText } from "../interfaces/i-untrusted-text.ts";
import { OperationReader } from "./operation.reader.ts";

// The operation that is in progress once a command failed. Nothing proves that the command began it rather than another program, so it is never aborted here:
// it stays, and the failure names it.
export class LeftOperation {
  // Fails when one is there, or when nothing tells whether one is.
  public static async requireNoneAsync(gitFolder: string, command: string, output: IUntrustedText, isEmpty: boolean = false): Promise<void> {
    let left: GitOperation | null;
    try {
      left = await OperationReader.readAsync(gitFolder);
    } catch {
      throw new OperationLeftException(command, output, null);
    }
    if (!Object.isNull(left))
      throw new OperationLeftException(command, output, left.kind, isEmpty);
  }
}
