/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class SentEvent {
  public readonly name: string;
  public readonly connection: number | undefined;
  public readonly window: number | null | undefined;

  public constructor(name: string, connection: number | undefined, window: number | null | undefined) {
    this.name = name;
    this.connection = connection;
    this.window = window;
  }
}
