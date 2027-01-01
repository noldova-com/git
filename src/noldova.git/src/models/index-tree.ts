/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The tree of an index, or null for one in conflict, which has none, with the mark of that index.
export class IndexTree {
  public readonly tree: string | null;
  public readonly mark: string | null;

  public constructor(tree: string | null, mark: string | null) {
    this.tree = tree;
    this.mark = mark;
  }
}
