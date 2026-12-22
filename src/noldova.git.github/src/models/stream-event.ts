/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class StreamEvent {
  public readonly name: string;
  public readonly data: string;

  public constructor(name: string, data: string) {
    this.name = name;
    this.data = data;
  }
}
