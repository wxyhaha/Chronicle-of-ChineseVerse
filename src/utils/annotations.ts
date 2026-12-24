import type { PoemAnnotation } from '../types/poetic';

export interface LineSegment {
  text: string;
  annotation?: PoemAnnotation;
}

/**
 * Splits a poem line into plain text and matched annotation segments.
 * Uses longest-term-first matching without overlapping spans.
 */
export function splitLineByAnnotations(
  text: string,
  annotations?: PoemAnnotation[],
): LineSegment[] {
  if (!annotations || annotations.length === 0) {
    return [{ text }];
  }
  const sorted = [...annotations]
    .filter((a) => a.term && a.term.trim().length > 0)
    .sort((a, b) => b.term.length - a.term.length);

  if (sorted.length === 0) return [{ text }];

  const segments: LineSegment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    let bestIdx = -1;
    let bestAnnot: PoemAnnotation | null = null;

    for (const annot of sorted) {
      const idx = text.indexOf(annot.term, cursor);
      if (idx === -1) continue;
      if (
        bestIdx === -1 ||
        idx < bestIdx ||
        (idx === bestIdx && bestAnnot && annot.term.length > bestAnnot.term.length)
      ) {
        bestIdx = idx;
        bestAnnot = annot;
      }
    }

    if (bestIdx === -1 || !bestAnnot) {
      segments.push({ text: text.slice(cursor) });
      break;
    }

    if (bestIdx > cursor) {
      segments.push({ text: text.slice(cursor, bestIdx) });
    }

    segments.push({
      text: bestAnnot.term,
      annotation: bestAnnot,
    });
    cursor = bestIdx + bestAnnot.term.length;
  }

  return segments;
}
