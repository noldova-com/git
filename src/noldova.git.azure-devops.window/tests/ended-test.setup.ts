/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { afterEach, beforeEach } from "vitest";

import { Wait } from "./fixtures/wait.fixture.ts";

beforeEach(({ task }) => {
  Wait.beginTest(task.timeout);
});

afterEach(() => {
  Wait.endTest();
});
