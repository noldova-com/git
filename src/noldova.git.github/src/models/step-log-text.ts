/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { HostStepLog, StepLogOutcome } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";

export class StepLogText {
  public static of(raw: string, outcome: StepLogOutcome = StepLogOutcome.Read): HostStepLog {
    const read: string[] = raw.split(Resources.logLineBreakPattern);
    if (read.at(-1) === "")
      read.pop();
    const lines: string[] = [];
    const errors: number[] = [];
    for (const line of read.map(t => t.replace(Resources.logTimePattern, ""))) {
      const action: RegExpExecArray | null = Resources.logActionPattern.exec(line);
      const [mark, kind] = Resources.logMarkPattern.exec(line) ?? ["", null];
      if (!Object.isNull(action)) {
        const name: string = StepLogText.clean((action[1] ?? "").replace(Resources.logEscapePattern, t => decodeURIComponent(t)));
        if (name.trim().length > 0)
          lines.push(name);
        continue;
      }
      if (kind === Resources.logGroupEndMark && line === mark)
        continue;
      lines.push(StepLogText.clean(line.slice(mark.length)));
      if (kind === Resources.logErrorMark)
        errors.push(lines.length);
    }
    return new HostStepLog(outcome, lines.join(Resources.logLineSeparator), errors);
  }

  private static clean(line: string): string {
    return line.replace(Resources.escapeSequencePattern, "").replace(Resources.controlCharacterPattern, "");
  }
}
