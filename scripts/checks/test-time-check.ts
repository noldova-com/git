/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { Writable } from "node:stream";

import { ScriptException } from "../exceptions/script.exception.ts";
import { RepositoryModule } from "../models/repository-module.ts";
import { TestTimes } from "../models/test-times.ts";
import { Resources } from "../resources.ts";

class TestTimeCheck {
  public async runAsync(output: Writable): Promise<void> {
    const root = process.cwd();
    const times = await TestTimes.readAsync(root, Resources.testTimesFile);
    const listed = await TestTimes.readListedAsync(root);
    for (const [file, milliseconds] of times) {
      const allowed = listed.get(file);
      if (Object.isUndefined(allowed) && milliseconds > Resources.fileBudgetMilliseconds)
        output.write(Resources.formatUnlistedSlowFile(file, milliseconds));
      else if (!Object.isUndefined(allowed))
        output.write(Resources.formatListedSlowFile(file, milliseconds, allowed));
    }
    for (const file of [...listed.keys()].filter(t => !times.has(t) && TestTimeCheck.isRootSuiteFile(t)))
      output.write(Resources.formatListedFileMissing(file));
  }

  // A window part's specs run in its own Angular test run, so the root suite's report never holds them.
  private static isRootSuiteFile(file: string): boolean {
    return !RepositoryModule.all.some(t => file.startsWith(`${t.windowFolder}${Resources.pathSeparator}`));
  }
}

try {
  await new TestTimeCheck().runAsync(process.stderr);
}
catch (error) {
  if (!(error instanceof ScriptException))
    throw error;
  console.error(error.message);
  process.exitCode = Resources.failureExitCode;
}
