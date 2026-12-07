/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import assert from "node:assert/strict";
import { describe, it } from "vitest";

import { ProcessStartFailedException } from "../exceptions/process-start-failed.exception.ts";
import { BrowserSessionStages } from "../models/browser-session-stages.ts";
import { ProcessRunner } from "../services/process-runner.ts";

const first = "397f7ded-963d-4253-aaef-4eef1763e177";
const second = "cf5081ee-9d59-4d53-809e-333e7376638b";
const third = "5e0c1a77-2b8d-4f0e-9a61-0d3c7f4b9e21";
const failure = "Error: Failed to connect to the browser session \"397f7ded-963d-4253-aaef-4eef1763e177\" [window (chromium)] within the timeout.";
const header = "A browser session of this window part didn't connect within Vitest's connect timeout.";
const opening = `browser page is created, opening http://localhost:63315/__vitest_test__/?sessionId=${first}`;
const command = `2026-12-07T20:50:28.002Z vitest:browser:api [${first}] Triggering command "__vitest_click"`;
const namespaces = "vitest:browser:playwright,vitest:browser:api,vite:deps";
const hostLimitMilliseconds = 600_000;

class DebugLines {
  public static provider(message: string): string {
    return `2026-12-07T20:50:28.165Z vitest:browser:playwright ${message}`;
  }

  public static api(message: string): string {
    return `2026-12-07T20:50:28.371Z vitest:browser:api ${message}`;
  }

  public static reportOf(lines: readonly string[]): readonly string[] {
    const stages = new BrowserSessionStages();
    for (const t of lines)
      stages.read(t);

    return stages.report();
  }
}

class ReadingRun {
  public readonly program: string;
  public readonly parameters: readonly string[];
  public readonly folder: string;
  public readonly environment: NodeJS.ProcessEnv;
  public readonly kept: readonly boolean[];

  public constructor(program: string, parameters: readonly string[], folder: string, environment: NodeJS.ProcessEnv, kept: readonly boolean[]) {
    this.program = program;
    this.parameters = parameters;
    this.folder = folder;
    this.environment = environment;
    this.kept = kept;
  }
}

class LinesRunner extends ProcessRunner {
  public readonly runs: ReadingRun[] = [];
  private readonly lines: readonly string[];

  public constructor(lines: readonly string[]) {
    super();
    this.lines = lines;
  }

  public override runReadingLinesAsync(program: string, parameters: readonly string[], folder: string, environment: NodeJS.ProcessEnv,
    read: (line: string) => boolean): Promise<number> {
    this.runs.push(new ReadingRun(program, parameters, folder, environment, this.lines.map(read)));

    return Promise.resolve(5);
  }
}

describe("BrowserSessionStages", () => {
  it("reports nothing when no session failed to connect, whatever stages it read", () => {
    assert.deepEqual(DebugLines.reportOf([DebugLines.provider("[chromium] prewarming the browser"), DebugLines.provider(`[${first}][chromium] the page is ready`),
      DebugLines.api(`[${first}] Browser API connected to orchestrator`)]), []);
  });

  it("names the browser's last stage, and each session's last provider stage and what its orchestrator did, when a session failed to connect", () => {
    assert.deepEqual(DebugLines.reportOf([
      DebugLines.provider("[chromium] prewarming the browser"),
      DebugLines.provider(`[${first}][chromium] creating the browser page for http://localhost:63315/__vitest_test__/?sessionId=${first}`),
      DebugLines.provider(`[${second}][chromium] the page is ready`),
      DebugLines.provider("[chromium] adopting the prewarmed browser"),
      DebugLines.provider(`[${first}][chromium] ${opening}`),
      DebugLines.api(`[${first}] Browser API connected to orchestrator`),
      DebugLines.api(`[${first}] Browser API disconnected from orchestrator`),
      DebugLines.api(`[${first}] ignoring the orchestrator connection of a closed session`),
      DebugLines.api(`[${third}] Browser API connected to orchestrator`),
      DebugLines.api(`[${third}] orchestrator did not respond to 3 heartbeat pings, terminating the connection`),
      DebugLines.api("[a1b2c3] Browser API connected to tester"),
      failure
    ]), [
      `${header} The browser's last stage: adopting the prewarmed browser.`,
      `Session ${first}: last provider stage "${opening}"; its orchestrator connected, then disconnected, then refused, its session closed.`,
      `Session ${second}: last provider stage "the page is ready"; its orchestrator never connected.`,
      `Session ${third}: no provider stage; its orchestrator connected, then stopped answering pings.`
    ]);
  });

  it("reads lines with color codes and a carriage return as their text", () => {
    assert.deepEqual(DebugLines.reportOf([`\u001b[31m${DebugLines.provider(`[${first}][chromium] the context is ready`)}\u001b[39m\r`, `\u001b[31m${failure}\u001b[39m`]), [
      `${header} The browser's last stage: no line from the Playwright provider.`,
      `Session ${first}: last provider stage "the context is ready"; its orchestrator never connected.`
    ]);
  });

  it("says no session reached the provider when the window part wrote none of its lines", () => {
    assert.deepEqual(DebugLines.reportOf([failure]), [`${header} The browser's last stage: no line from the Playwright provider.`, "No session reached the Playwright provider."]);
  });

  it("leaves the browser API's per-command lines out of the log and keeps every other line", () => {
    const stages = new BrowserSessionStages();

    assert.deepEqual([command, `\u001b[90m${command}\u001b[39m`, DebugLines.api(`[${first}] Browser API connected to orchestrator`), DebugLines.provider("[chromium] prewarming the browser"), " ✓ a test"]
      .map(t => stages.read(t)), [false, false, true, true, true]);
  });

  it("adds its namespaces to the DEBUG the environment names, or names them alone", () => {
    assert.deepEqual([BrowserSessionStages.debugOf(undefined), BrowserSessionStages.debugOf(""), BrowserSessionStages.debugOf("vite:config")],
      [namespaces, namespaces, `vite:config,${namespaces}`]);
  });

  it("runs a test run with its namespaces added to the environment's DEBUG, reads its lines into the stages, and returns its exit code", async () => {
    const stages = new BrowserSessionStages();
    const runner = new LinesRunner([DebugLines.provider(`[${first}][chromium] ${opening}`), command, failure]);

    const exitCode = await stages.runAsync(runner, "ng", ["test"], "src/noldova.git.window", { PATH: "bin", DEBUG: "vite:config" });

    assert.deepEqual([exitCode, runner.runs, stages.report()], [5, [new ReadingRun("ng", ["test"], "src/noldova.git.window", { PATH: "bin", DEBUG: `vite:config,${namespaces}` }, [true, false, true])],
      DebugLines.reportOf([DebugLines.provider(`[${first}][chromium] ${opening}`), failure])]);
  });
});

describe("ProcessRunner.runReadingLinesAsync", () => {
  it("hands each whole line of the output and the error output to its reader, a line split across writes and the last unended ones included, and returns the exit code", async () => {
    const lines: string[] = [];
    const script = "process.stdout.write('out\\nsp', () => process.stderr.write('one\\ntw', () => process.stdout.write('lit\\nlast', () => process.stderr.write('o\\nthree', () => process.exit(3)))));";

    const exitCode = await new ProcessRunner().runReadingLinesAsync(process.execPath, ["-e", script], process.cwd(), process.env, t => lines.push(t) < 0);

    assert.deepEqual([exitCode, [...lines].sort()], [3, ["last", "one", "out", "split", "three", "two"]]);
  });

  it("shows each stream's kept lines on that stream, and leaves out the lines its reader drops", async () => {
    const runner = new URL("../services/process-runner.ts", import.meta.url).href;
    const part = [
      `process.stderr.write(${JSON.stringify(`${DebugLines.provider(`[${first}][chromium] ${opening}`)}\n${command}\n`)});`,
      `process.stdout.write(${JSON.stringify(`${command}\n ✓ a test\n${failure}\n`)});`
    ].join(" ");
    const host = [
      `import { ProcessRunner } from ${JSON.stringify(runner)};`,
      `await new ProcessRunner().runReadingLinesAsync(process.execPath, ["-e", ${JSON.stringify(part)}], process.cwd(), process.env, t => !t.includes("Triggering command"));`
    ].join("\n");

    const result = await new ProcessRunner().captureAsync(process.execPath, ["--input-type=module", "-e", host], process.cwd(), hostLimitMilliseconds);

    assert.deepEqual([result.exitCode, result.output.split("\n"), result.errorOutput.split("\n")],
      [0, [" ✓ a test", failure, ""], [DebugLines.provider(`[${first}][chromium] ${opening}`), ""]]);
  });

  it("gives the signal's exit code when a signal ends the program", async () => {
    const exitCode = await new ProcessRunner().runReadingLinesAsync(process.execPath, ["-e", "process.kill(process.pid, 'SIGKILL');"], process.cwd(), process.env, () => true);

    assert.equal(exitCode, process.platform === "win32" ? 1 : 128);
  });

  it("fails naming the program when it can't start", async () => {
    await assert.rejects(new ProcessRunner().runReadingLinesAsync("noldova-no-such-program", [], process.cwd(), process.env, () => true),
      (error: unknown) => error instanceof ProcessStartFailedException && error.command === "noldova-no-such-program");
  });
});
