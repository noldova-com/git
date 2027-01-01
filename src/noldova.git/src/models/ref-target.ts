/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

// What a ref names: its own object, such as a branch's commit or a tag's object, and for a tag with an object of its own also what that one is of.
export class RefTarget {
  public readonly ref: string;
  public readonly id: string;
  public readonly peeled: string | null;

  public constructor(ref: string, id: string, peeled: string | null) {
    this.ref = ref;
    this.id = id;
    this.peeled = peeled;
  }

  // The commit the lists show for the ref.
  public get shown(): string {
    return this.peeled ?? this.id;
  }

  // No ref now is the one of no ref then, as a branch that is still missing.
  public static areSame(one: RefTarget | null, other: RefTarget | null): boolean {
    return one?.ref === other?.ref && one?.id === other?.id;
  }
}
