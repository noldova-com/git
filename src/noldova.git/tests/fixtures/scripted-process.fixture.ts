/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { PassThrough, Readable, type Writable } from "node:stream";

import { ProcessExit } from "@noldova/desktop.runtime";

import type { IRunningProgram } from "../../src/interfaces/i-running-program.ts";

// What a program that never ran wrote, and how it ended.
export class ScriptedProcess implements IRunningProgram {
  public readonly input: Writable = new PassThrough();
  public readonly output: Readable;
  public readonly errors: Readable;
  public readonly exited: Promise<ProcessExit>;

  private constructor(code: number, output: Readable, errors: Readable) {
    this.output = output;
    this.errors = errors;
    this.exited = Promise.resolve(new ProcessExit(code, null));
  }

  public static succeed(output: string = ""): ScriptedProcess {
    return new ScriptedProcess(0, ScriptedProcess.streamOf(output), ScriptedProcess.streamOf(""));
  }

  public static fail(errors: string = ""): ScriptedProcess {
    return new ScriptedProcess(1, ScriptedProcess.streamOf(""), ScriptedProcess.streamOf(errors));
  }

  // One that ends well, but whose output or errors break off once they are being read.
  public static breakOff(broken: "output" | "errors"): ScriptedProcess {
    const stream = new PassThrough();
    setImmediate(() => stream.destroy(new Error("The stream broke off.")));
    return broken === "output"
      ? new ScriptedProcess(0, stream, ScriptedProcess.streamOf(""))
      : new ScriptedProcess(0, ScriptedProcess.streamOf(""), stream);
  }

  private static streamOf(text: string): Readable {
    return Readable.from([Buffer.from(text)]);
  }
}
