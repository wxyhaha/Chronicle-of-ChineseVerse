export interface HashRouteTarget {
  nodeId: string;
  poemId?: string;
}

/**
 * Parses URL hash in the form `#/<nodeId>` or `#/<nodeId>/<poemId>`.
 * Returns null if the hash is empty or malformed.
 */
export function parseHashRoute(hash: string): HashRouteTarget | null {
  if (!hash) return null;
  const cleaned = hash.replace(/^#\/?/, '').trim();
  if (!cleaned) return null;

  const parts = cleaned
    .split('/')
    .map((p) => {
      try {
        return decodeURIComponent(p.trim());
      } catch {
        return p.trim();
      }
    })
    .filter(Boolean);

  if (parts.length === 0) return null;
  const [nodeId, poemId] = parts;
  return poemId ? { nodeId, poemId } : { nodeId };
}

/**
 * Formats a node (and optional poem) into a canonical hash route string.
 */
export function formatHashRoute(nodeId: string, poemId?: string): string {
  const encNode = encodeURIComponent(nodeId);
  if (poemId) {
    return `#/${encNode}/${encodeURIComponent(poemId)}`;
  }
  return `#/${encNode}`;
}
