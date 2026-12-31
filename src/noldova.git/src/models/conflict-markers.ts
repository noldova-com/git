/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";

export class ConflictMarkers {
  public static has(text: string): boolean {
    return Resources.conflictMarkerPattern.test(text);
  }

  // Whether the text is the merge as git wrote it, whatever its conflicts' style and extent, their labels and its line ends: taking one side everywhere gives the same
  // file from both, for either side, which no change by hand outside or inside the markers leaves so.
  public static isSameMerge(text: string, merged: string): boolean {
    const sides = ConflictMarkers.sidesOf(text);
    return !Object.isNull(sides) && sides === ConflictMarkers.sidesOf(merged);
  }

  // The text with our side of every conflict, then with theirs, or null when its markers don't pair up.
  private static sidesOf(text: string): string | null {
    const ours: string[] = [];
    const theirs: string[] = [];
    let marker = Resources.endMarker;
    for (const line of text.split(Resources.linePattern)) {
      const found = ConflictMarkers.markerOf(line);
      if (Object.isNull(found) || (marker === Resources.endMarker && found !== Resources.oursMarker)) {
        if (marker === Resources.endMarker || marker === Resources.oursMarker)
          ours.push(line);
        if (marker === Resources.endMarker || marker === Resources.theirsMarker)
          theirs.push(line);
      } else if (Resources.markersAfter.get(marker)?.includes(found) === true)
        marker = found;
      else
        return null;
    }
    return marker === Resources.endMarker ? JSON.stringify([ours, theirs]) : null;
  }

  private static markerOf(line: string): string | null {
    const marker = line.slice(0, Resources.endMarker.length);
    return Resources.markersAfter.has(marker) && (line === marker || line.charAt(marker.length) === Resources.space) ? marker : null;
  }
}
