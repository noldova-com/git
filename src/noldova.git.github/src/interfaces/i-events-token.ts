/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export interface IEventsToken {
  readAsync(signal: AbortSignal): Promise<string | null>;
  recheck(token: string): void;
}
