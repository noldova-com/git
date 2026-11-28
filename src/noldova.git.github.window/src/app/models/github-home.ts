/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

export class GitHubHome {
  public readonly path: string;
  public readonly place: string | null;

  public constructor(path: string, place: string | null = null) {
    this.path = path;
    this.place = place;
  }

  public get key(): string {
    return Object.isNull(this.place) ? this.path : `${this.place}/${this.path}`;
  }
}
