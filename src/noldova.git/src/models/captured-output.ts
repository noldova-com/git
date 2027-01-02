/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

export class CapturedOutput {
  public readonly bytes: Buffer;
  public readonly isTruncated: boolean;

  public constructor(bytes: Buffer, isTruncated: boolean) {
    this.bytes = bytes;
    this.isTruncated = isTruncated;
  }

  // The bytes up to the last whole line when the limit cut them, with a line that says so: half an address may not show where its password ends.
  public get lines(): Buffer {
    return this.isTruncated ? Buffer.concat([this.bytes.subarray(0, this.bytes.lastIndexOf(Resources.lineEnd) + 1), Buffer.from(Resources.cutLine)]) : this.bytes;
  }
}
