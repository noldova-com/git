/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";
import { MarkedSides } from "./marked-sides.ts";

export class ConflictMarkers {
  public static has(text: string): boolean {
    return Resources.conflictMarkerPattern.test(text);
  }

  // The text as each side has it, or null when its markers don't pair up. A marker other than the first outside a conflict is a line like any other.
  public static sidesOf(text: string): MarkedSides | null {
    const ours: string[] = [];
    const theirs: string[] = [];
    const bases: string[] = [];
    let base: string[] = [];
    let marker = Resources.endMarker;
    for (const line of text.split(Resources.lineEnds)) {
      const found = ConflictMarkers.markerOf(line.replace(Resources.lineEndPattern, ""));
      if (Object.isNull(found) || (marker === Resources.endMarker && found !== Resources.oursMarker)) {
        if (marker === Resources.endMarker || marker === Resources.oursMarker)
          ours.push(line);
        if (marker === Resources.endMarker || marker === Resources.theirsMarker)
          theirs.push(line);
        if (marker === Resources.baseMarker)
          base.push(line);
      } else if (Resources.markersAfter.get(marker)?.includes(found) === true) {
        if (marker === Resources.baseMarker) {
          bases.push(base.join(""));
          base = [];
        }
        marker = found;
      } else
        return null;
    }
    return marker === Resources.endMarker ? new MarkedSides(ours.join(""), theirs.join(""), bases) : null;
  }

  private static markerOf(line: string): string | null {
    const marker = line.slice(0, Resources.endMarker.length);
    return Resources.markersAfter.has(marker) && (line === marker || line.charAt(marker.length) === Resources.space) ? marker : null;
  }
}
