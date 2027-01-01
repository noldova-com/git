/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { GitRefMove, UndoMode } from "@noldova/git.protocol";

import { Resources } from "../resources.ts";

export class RefSnapshot {
  public readonly branch: string | null;
  public readonly head: string | null;
  public readonly refs: ReadonlyMap<string, string>;
  public readonly index: string | null;
  public readonly settings: ReadonlySet<string> | null;
  // The mark of the index the tree was read from, also of one in conflict, which has no tree; or null when it wasn't read.
  public readonly indexMark: string | null;

  public constructor(branch: string | null, head: string | null, refs: ReadonlyMap<string, string>, index: string | null, settings: ReadonlySet<string> | null = new Set(),
    indexMark: string | null = null) {
    this.branch = branch;
    this.head = head;
    this.refs = refs;
    this.index = index;
    this.settings = settings;
    this.indexMark = indexMark;
  }

  public valueOf(name: string): string | null {
    return name === Resources.headRevision ? this.head : this.refs.get(name) ?? null;
  }

  public static readsIndex(undo: UndoMode): boolean {
    return undo === UndoMode.Index || undo === UndoMode.StashApply;
  }

  public static madeBranchesOf(moves: readonly GitRefMove[]): string[] {
    return moves.filter(t => Object.isNull(t.before) && t.name.startsWith(Resources.branchRefsPrefix)).map(t => t.name.slice(Resources.branchRefsPrefix.length));
  }

  public static movesBetween(before: RefSnapshot, after: RefSnapshot): GitRefMove[] {
    const names = new Set([...before.refs.keys(), ...after.refs.keys()]);
    const moves = [...names].sort().filter(t => before.valueOf(t) !== after.valueOf(t)).map(t => new GitRefMove(t, before.valueOf(t), after.valueOf(t)));
    if ((Object.isNull(before.branch) || Object.isNull(after.branch)) && before.head !== after.head)
      moves.unshift(new GitRefMove(Resources.headRevision, before.head, after.head));
    return moves;
  }
}
