/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// What can change in a file whose lines all read the same.
export enum GitFormatKind {
  LineEnds = "LineEnds",
  ByteOrderMark = "ByteOrderMark",
  Executable = "Executable"
}
