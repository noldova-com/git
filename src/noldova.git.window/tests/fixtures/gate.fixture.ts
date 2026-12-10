/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// A promise the test opens, to hold an answer until the test has looked at what shows meanwhile.
export class Gate {
  public readonly promise: Promise<void>;
  public readonly open: () => void;

  private constructor(promise: Promise<void>, open: () => void) {
    this.promise = promise;
    this.open = open;
  }

  public static closed(): Gate {
    let open: () => void = () => undefined;
    const promise: Promise<void> = new Promise<void>(resolve => {
      open = resolve;
    });
    return new Gate(promise, () => open());
  }
}
