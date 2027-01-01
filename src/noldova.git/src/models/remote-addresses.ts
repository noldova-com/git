/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// A remote's addresses as git answers them, a line each, and the mark a status has of the same ones.
export class RemoteAddresses {
  public readonly fetches: Buffer;
  public readonly pushes: Buffer;
  public readonly location: string;

  public constructor(fetches: Buffer, pushes: Buffer, location: string) {
    this.fetches = fetches;
    this.pushes = pushes;
    this.location = location;
  }
}
