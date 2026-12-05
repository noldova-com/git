/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { WorkItem } from "@noldova/desktop.runtime";
import { FakeRuntimePartContext } from "@noldova/desktop.runtime/testing";

import { WriteWork } from "../../src/services/write-work.ts";

export class WriteWorks {
  public static unreported(): WriteWork {
    const context: FakeRuntimePartContext = new FakeRuntimePartContext();
    context.answer("beginWork", t => new WorkItem(t, () => undefined));
    return new WriteWork(context);
  }
}
