/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// How one file's event came: in time, after the watch's wait, or unknown, as the test process stalled past the wait.
export class FileEventTry {
  public static readonly Seen: FileEventTry = new FileEventTry("Seen");
  public static readonly Late: FileEventTry = new FileEventTry("Late");
  public static readonly Stalled: FileEventTry = new FileEventTry("Stalled");

  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }
}
