/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class PagePoint {
  public readonly node: Node;
  public readonly offset: number;

  public constructor(node: Node, offset: number) {
    this.node = node;
    this.offset = offset;
  }

  public isAt(other: PagePoint): boolean {
    return this.node === other.node && this.offset === other.offset;
  }
}
