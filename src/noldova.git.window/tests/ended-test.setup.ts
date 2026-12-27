/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { afterEach, beforeEach } from "vitest";

import { RealMouse } from "./fixtures/real-mouse.fixture.ts";
import { Wait } from "./fixtures/wait.fixture.ts";

beforeEach(({ task }) => {
  Wait.beginTest(task.timeout);
});

afterEach(async () => {
  Wait.endTest();
  await RealMouse.leaveAsync();
});
