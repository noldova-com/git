/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { ConfiguredHooks } from "../../src/models/configured-hooks.ts";

describe("ConfiguredHooks", () => {
  const parse = (...settings: readonly string[]): ConfiguredHooks => ConfiguredHooks.parse(settings.map(t => `${t}\0`).join(""));
  const at = (hooks: ConfiguredHooks): string[] => ["pre-commit", "post-commit"].filter(t => hooks.runsAt(t));

  test("run at each event they name, in a hook's settings or several", () => {
    assert.deepEqual(at(parse("hook.a.event\npre-commit", "hook.a.command\nrun")), ["pre-commit"]);
    assert.deepEqual(at(parse("hook.a.event\npre-commit", "hook.a.event\npost-commit")), ["pre-commit", "post-commit"]);
    assert.deepEqual(at(parse("hook..event\npre-commit", "hook.b.c.event\npost-commit")), ["pre-commit", "post-commit"]);
    assert.deepEqual(at(parse()), []);
  });

  test("lose their earlier events to an empty one, and only their own", () => {
    assert.deepEqual(at(parse("hook.a.event\npre-commit", "hook.b.event\npost-commit", "hook.a.event\n")), ["post-commit"]);
  });

  test("don't run while the last word on them is that they are disabled, in any form git takes for false", () => {
    for (const off of ["false", "No", "OFF", "0", ""])
      assert.deepEqual(at(parse("hook.a.event\npre-commit", `hook.a.enabled\n${off}`)), [], off);
    assert.deepEqual(at(parse("hook.a.event\npre-commit", "hook.a.enabled\nfalse", "hook.a.enabled\ntrue")), ["pre-commit"]);
  });

  test("are switched off by name, each once, and not at all when one's name can't be given as an option", () => {
    assert.deepEqual(parse("hook.a.command\nrun", "hook.a.event\npre-commit", "hook.b c.command\nrun", "hook.jobs\n2").toOffOptions(),
      ["-c", "hook.a.enabled=false", "-c", "hook.b c.enabled=false"]);
    assert.deepEqual(parse().toOffOptions(), []);
    assert.equal(parse("hook.a.command\nrun", "hook.b=c.command\nrun").toOffOptions(), null);
  });
});
