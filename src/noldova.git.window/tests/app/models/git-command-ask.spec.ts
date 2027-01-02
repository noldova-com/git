/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { GitCommandAsk } from "../../../src/app/models/git-command-ask.ts";

describe("GitCommandAsk", () => {
  it("reads the folder alone, and the folder with its failed command, as it writes them", () => {
    const whole: GitCommandAsk = GitCommandAsk.fromJson({ folder: "/work/site" });
    const at: GitCommandAsk = GitCommandAsk.fromJson(new GitCommandAsk("/work/site", "c1").toJson());

    expect([[whole.folder, whole.commandId], [at.folder, at.commandId]]).toEqual([["/work/site", null], ["/work/site", "c1"]]);
  });

  it("refuses an ask without a folder", () => {
    expect(() => GitCommandAsk.fromJson({ commandId: "c1" })).toThrow();
    expect(() => GitCommandAsk.fromJson({ folder: " " })).toThrow();
  });
});
