/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class RelayWatch {
  private readonly ending: AbortController = new AbortController();

  public readonly path: string;
  public count: number = 1;
  public id: string | null = null;
  public isAsking: boolean = false;
  public tries: number = 0;

  public constructor(path: string) {
    this.path = path;
  }

  public get signal(): AbortSignal {
    return this.ending.signal;
  }

  public end(): void {
    this.ending.abort();
  }
}
