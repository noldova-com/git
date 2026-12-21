/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import "@noldova/context.core";
import { describe, it } from "vitest";

import type { StreamEvent } from "../../src/models/stream-event.ts";
import { EventStreamReader } from "../../src/services/event-stream-reader.ts";

function streamOf(chunks: readonly string[], end: (controller: ReadableStreamDefaultController<Uint8Array>) => void): ReadableStream<Uint8Array> {
  const left: string[] = [...chunks];
  return new ReadableStream({
    pull: controller => {
      const chunk: string | undefined = left.shift();
      if (Object.isUndefined(chunk))
        end(controller);
      else
        controller.enqueue(new TextEncoder().encode(chunk));
    }
  });
}

async function readAsync(stream: ReadableStream<Uint8Array>, signal: AbortSignal = new AbortController().signal, heard: () => void = () => undefined): Promise<string[][]> {
  const events: StreamEvent[] = [];
  for await (const event of EventStreamReader.readAsync(stream, signal, heard))
    events.push(event);
  return events.map(t => [t.name, t.data]);
}

describe("EventStreamReader", () => {
  it("reads events cut anywhere between chunks, with either line end and data on several lines, and leaves out comments and nameless data", async () => {
    let chunks: number = 0;
    const events = await readAsync(streamOf([": ping\n\nid: 1\neve", "nt: head\ndata: {\"a\":", "1}\n\n", "event:state\r\ndata: x\r\ndata: y\r\n\r\n", "data: z\n\nevent: cut"],
      t => t.close()), undefined, () => {
      chunks++;
    });

    assert.deepEqual(events, [["head", "{\"a\":1}"], ["state", "x\ny"]]);
    assert.equal(chunks, 5);
  });

  it("ends when the connection breaks and at an event over 262,144 characters, and passes on any other failure", async () => {
    const long: string = "x".repeat(262_145);

    assert.deepEqual(await readAsync(streamOf(["event: head\n\n"], t => t.error(new TypeError("terminated")))), [["head", ""]]);
    assert.deepEqual(await readAsync(streamOf([`event: a\n\ndata: ${long}`, "\n\nevent: b\n\n"], t => t.close())), [["a", ""]]);
    assert.deepEqual(await readAsync(streamOf([`event: a\ndata: ${long}\n`, "\nevent: b\n\n"], t => t.close())), []);
    await assert.rejects(readAsync(streamOf([], t => t.error(new RangeError("broken")))), RangeError);
  });

  it("lets go of the stream when its signal ends, also while it waits", async () => {
    const stop: AbortController = new AbortController();
    let isCancelled: boolean = false;
    const stream: ReadableStream<Uint8Array> = new ReadableStream({ cancel: () => {
      isCancelled = true;
    } });

    const reading = readAsync(stream, stop.signal);
    stop.abort();

    assert.deepEqual([await reading, isCancelled], [[], true]);
  });
});
