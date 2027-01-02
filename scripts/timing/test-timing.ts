/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { ScriptException } from "../exceptions/script.exception.ts";
import { TimingFactorInvalidException } from "../exceptions/timing-factor-invalid.exception.ts";
import { TimingSelection } from "../models/timing-selection.ts";
import { Resources } from "../resources.ts";
import { ProcessRunner } from "../services/process-runner.ts";
import { TimingCheck } from "../services/timing-check.ts";

class TestTiming {
  private static readonly root: string = path.dirname(path.dirname(import.meta.dirname));

  public async runAsync(): Promise<number> {
    const workflow = process.env[Resources.actionsVariable] === Resources.enabledValue ? await readFile(path.join(TestTiming.root, Resources.timingWorkflow), Resources.encoding) : "";
    const selection = TimingSelection.from(process.argv.slice(2), process.env, workflow);
    const factor = TestTiming.parseFactor(process.env[Resources.timingFactorVariable]);
    return await new TimingCheck(TestTiming.root, new ProcessRunner()).runAsync(selection, factor);
  }

  private static parseFactor(value: string | undefined): number {
    if (Object.isUndefined(value) || value === "")
      return Resources.defaultTimingFactor;
    const factor = Number(value);
    if (!Number.isFinite(factor) || factor < 1)
      throw new TimingFactorInvalidException(value);
    return factor;
  }
}

try {
  process.exitCode = await new TestTiming().runAsync();
}
catch (error) {
  if (!(error instanceof ScriptException))
    throw error;
  console.error(error.message);
  process.exitCode = Resources.failureExitCode;
}
