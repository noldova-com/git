/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { StreamEvent } from "../../src/models/stream-event.ts";
import { EventStreamReader } from "../../src/services/event-stream-reader.ts";

export class StreamText {
  public static of(chunks: readonly string[], end: (controller: ReadableStreamDefaultController<Uint8Array>) => void): ReadableStream<Uint8Array> {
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

  public static async readAsync(stream: ReadableStream<Uint8Array>, signal: AbortSignal = new AbortController().signal,
    heard: () => void = () => undefined): Promise<string[][]> {
    const events: StreamEvent[] = [];
    for await (const event of EventStreamReader.readAsync(stream, signal, heard))
      events.push(event);
    return events.map(t => [t.name, t.data]);
  }
}
