/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { JsonReader } from "@noldova/context.json";
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";
import { HostCheck, HostingFieldException } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { PartReader } from "../../src/services/part-reader.ts";
import { linesOf } from "../fixtures/fake-github.fixture.ts";

describe("PartReader", () => {
  it("answers what it reads, and the fallback for a field it can't read, whose name it logs once however many items have it", () => {
    const log = new FakeModuleLog();
    const parts = new PartReader(log);
    const items = JsonReader.fromValue({ items: [{ name: "secret" }, { name: 1 }, { name: 2 }] }).readObjectArray("items");

    assert.deepEqual(items.map(t => parts.read(() => t.readString("name"), null)), ["secret", null, null]);
    assert.deepEqual(linesOf(log), ["A part of GitHub's answer couldn't be read and is shown as unknown: items.name."]);
  });

  it("names the field of each kind of failed check, and lets any other error through", () => {
    const parts = new PartReader(new FakeModuleLog());
    const unexpected = new RangeError("Unexpected.");
    const failures: readonly unknown[] = [() => HostCheck.fromJson({ name: "build", state: "queued", url: null, more: 1 }),
      () => JsonReader.fromValue({}).readString("name"), () => { throw new HostingFieldException("$.a.3", "text"); }, () => { throw unexpected; }].map(t => {
      try {
        return t();
      }
      catch (error) {
        return PartReader.fieldOf(error);
      }
    });

    assert.deepEqual(failures, ["more", "name", "a", null]);
    assert.throws(() => parts.read(() => { throw unexpected; }, null), unexpected);
  });
});
