/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { HostItem } from "@noldova/git.hosting.protocol";

export interface IGitHubReferences {
  readAsync(host: string, path: string, number: number, signal: AbortSignal): Promise<HostItem | null>;
  canReadAsync(host: string, path: string, signal: AbortSignal): Promise<boolean>;
}
