/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class PushedCommit {
  public readonly id: string;
  public readonly message: string;

  public constructor(id: string, message: string) {
    this.id = id;
    this.message = message;
  }
}
