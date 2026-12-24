/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { describe, expect, it } from "vitest";

import { RunPages } from "../../../src/app/services/run-pages.ts";
import { RunSamples } from "../../fixtures/run-samples.fixture.ts";

describe("RunPages", () => {
  it("opens the run a check's link names on the repository's own server, and remembers the job", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.answer("openDocument", () => undefined);

    expect(RunPages.open(context, `${RunSamples.page}/job/3`, null, "Windows x64")).toBe(true);
    expect([context.callsOf("openDocument"), RunPages.chosenIn(context)()?.job]).toEqual([[["git-github.run", RunSamples.instance, "Windows x64"]], "3"]);
  });

  it("opens nothing for another page or a run on another server", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();

    expect([RunPages.open(context, RunSamples.page, null, "Build"), RunPages.open(context, `${RunSamples.page}/job/3`, "ghe.example.com", "Build"),
      RunPages.open(context, "https://ghe.example.com/octocat/hello-world/actions/runs/7/job/3", null, "Build"), context.callsOf("openDocument"), RunPages.chosenIn(context)()])
      .toEqual([false, false, false, [], null]);
  });
});
