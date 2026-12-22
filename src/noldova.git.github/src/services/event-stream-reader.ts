/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { StreamEvent } from "../models/stream-event.ts";
import { Resources } from "../resources.ts";

export class EventStreamReader {
  public static async *readAsync(body: ReadableStream<Uint8Array>, signal: AbortSignal, heard: () => void): AsyncGenerator<StreamEvent, void, void> {
    const reader: ReadableStreamDefaultReader<Uint8Array> = body.getReader();
    const cancel = (): void => void reader.cancel().catch(() => undefined);
    signal.addEventListener("abort", cancel, { once: true });
    const decoder: TextDecoder = new TextDecoder();
    let text: string = "";
    let name: string = "";
    let data: string[] = [];
    try {
      for (let read = await reader.read(); !read.done && !signal.aborted; read = await reader.read()) {
        heard();
        text += decoder.decode(read.value, { stream: true });
        const end: number = text.lastIndexOf("\n") + 1;
        const lines: readonly string[] = text.slice(0, end).split("\n").slice(0, -1);
        text = text.slice(end);
        for (const line of lines.map(t => t.endsWith("\r") ? t.slice(0, -1) : t)) {
          if (line.length === 0) {
            if (name.length > 0)
              yield new StreamEvent(name, data.join("\n"));
            name = "";
            data = [];
          }
          else if (line.startsWith(Resources.streamEventPrefix))
            name = line.slice(Resources.streamEventPrefix.length).trim();
          else if (line.startsWith(Resources.streamDataPrefix))
            data.push(line.slice(Resources.streamDataPrefix.length).trimStart());
        }
        if (text.length + data.reduce((t, line) => t + line.length, 0) > Resources.maximumStreamEventLength)
          return;
      }
    }
    catch (error) {
      if (!(error instanceof TypeError) && !signal.aborted)
        throw error;
    }
    finally {
      signal.removeEventListener("abort", cancel);
      cancel();
    }
  }
}
