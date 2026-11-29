/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export interface INewRepositoryWrite {
  readonly method: string;
  readonly folder: string;

  runAsync(signal?: AbortSignal): Promise<void>;
}
