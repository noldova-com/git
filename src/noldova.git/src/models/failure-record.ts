/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
// What a failure is told with: the command whose output can be read, if any, and whether git failed at a read, so nothing the person asked for was tried.
export class FailureRecord {
  public readonly commandId: string | null;
  public readonly isRead: boolean;

  public constructor(commandId: string | null, isRead: boolean) {
    this.commandId = commandId;
    this.isRead = isRead;
  }
}
