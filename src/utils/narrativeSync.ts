const STRONG_PAUSE_RE = /[。！？；…—]/;
const WEAK_PAUSE_RE = /[，、：]/;
const LIGHT_CHAR_RE = /[“”‘’（）《》\s]/;

export function charPauseWeight(ch: string): number {
  if (STRONG_PAUSE_RE.test(ch)) return 3.2;
  if (WEAK_PAUSE_RE.test(ch)) return 2.0;
  if (LIGHT_CHAR_RE.test(ch)) return 0.4;
  return 1.0;
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

function weightedIndexInChars(chars: string[], progress01: number): number {
  const p = clamp01(progress01);
  if (chars.length === 0 || p <= 0) return 0;
  if (p >= 1) return chars.length;

  let totalWeight = 0;
  for (let i = 0; i < chars.length; i++) {
    totalWeight += charPauseWeight(chars[i]);
  }
  if (totalWeight <= 0) return Math.round(p * chars.length);

  const target = p * totalWeight;
  let acc = 0;
  for (let i = 0; i < chars.length; i++) {
    acc += charPauseWeight(chars[i]);
    if (acc >= target) {
      return i + 1;
    }
  }
  return chars.length;
}

/**
 * Computes the total number of narrative characters to reveal based on
 * per-paragraph timing progress and punctuation pause weights.
 *
 * When `paragraphIndex < 0` (fallback without paragraph timings), progress is
 * distributed across all paragraphs by cumulative character pause weight.
 */
export function computeWeightedRevealedChars(
  paragraphs: string[][],
  paragraphIndex: number,
  paragraphProgress: number,
): number {
  if (!paragraphs.length) return 0;
  const p = clamp01(paragraphProgress);

  if (paragraphIndex < 0) {
    const allChars = paragraphs.flat();
    return weightedIndexInChars(allChars, p);
  }

  const clampedIdx = Math.min(paragraphIndex, paragraphs.length - 1);
  let revealed = 0;
  for (let i = 0; i < clampedIdx; i++) {
    revealed += paragraphs[i].length;
  }
  revealed += weightedIndexInChars(paragraphs[clampedIdx], p);
  return revealed;
}
