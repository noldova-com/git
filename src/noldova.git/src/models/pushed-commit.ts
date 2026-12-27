/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

export class PushedCommit {
  public readonly id: string;
  public readonly content: string;

  public constructor(id: string, content: string) {
    this.id = id;
    this.content = content;
  }

  public get message(): string {
    return this.content.slice(this.content.indexOf(Resources.lineFeed) + 1);
  }
}
