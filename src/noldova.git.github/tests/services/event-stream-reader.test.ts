/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { StreamText } from "../fixtures/stream-text.fixture.ts";

describe("EventStreamReader", () => {
  it("reads events cut anywhere between chunks, with either line end and data on several lines, and leaves out comments and nameless data", async () => {
    let chunks: number = 0;
    const events = await StreamText.readAsync(StreamText.of([": ping\n\nid: 1\neve", "nt: head\ndata: {\"a\":", "1}\n\n", "event:state\r\ndata: x\r\ndata: y\r\n\r\n", "data: z\n\nevent: cut"],
      t => t.close()), undefined, () => {
      chunks++;
    });

    assert.deepEqual(events, [["head", "{\"a\":1}"], ["state", "x\ny"]]);
    assert.equal(chunks, 5);
  });

  it("ends when the connection breaks and at an event over 262,144 characters, and passes on any other failure", async () => {
    const long: string = "x".repeat(262_145);

    assert.deepEqual(await StreamText.readAsync(StreamText.of(["event: head\n\n"], t => t.error(new TypeError("terminated")))), [["head", ""]]);
    assert.deepEqual(await StreamText.readAsync(StreamText.of([`event: a\n\ndata: ${long}`, "\n\nevent: b\n\n"], t => t.close())), [["a", ""]]);
    assert.deepEqual(await StreamText.readAsync(StreamText.of([`event: a\ndata: ${long}\n`, "\nevent: b\n\n"], t => t.close())), []);
    await assert.rejects(StreamText.readAsync(StreamText.of([], t => t.error(new RangeError("broken")))), RangeError);
  });

  it("lets go of the stream when its signal ends, also while it waits", async () => {
    const stop: AbortController = new AbortController();
    let isCancelled: boolean = false;
    const stream: ReadableStream<Uint8Array> = new ReadableStream({ cancel: () => {
      isCancelled = true;
    } });

    const reading = StreamText.readAsync(stream, stop.signal);
    stop.abort();

    assert.deepEqual([await reading, isCancelled], [[], true]);
  });
});
