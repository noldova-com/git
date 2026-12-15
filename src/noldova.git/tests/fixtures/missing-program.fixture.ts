/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IRuntimePartContext, OwnedProcess } from "@noldova/desktop.runtime";

// A system that has none of the programs asked for.
export class MissingProgram implements Pick<IRuntimePartContext, "startProcessAsync"> {
  public startProcessAsync(): Promise<OwnedProcess> {
    return Promise.reject(new Error("There is no such program."));
  }
}
