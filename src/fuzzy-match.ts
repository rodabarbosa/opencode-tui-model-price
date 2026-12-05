/**
 * Word-based fuzzy match: split the query on spaces; each query word must be
 * a prefix of at least one target word (provider name or model name).
 * Order-independent: "openrou nemo" and "nemo openrou" match the same models.
 * A concatenated string like "openrounemo" matches nothing, mirroring the
 * stock OpenCode model selector where space separates words.
 */
export function fuzzyMatch(query: string, target: string): boolean {
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  const queryWords = q.split(/\s+/).filter(Boolean);
  if (queryWords.length === 0) return true;
  const targetWords = t.split(/\s+/).filter(Boolean);
  return queryWords.every((queryWord) =>
    targetWords.some((targetWord) => targetWord.startsWith(queryWord)),
  );
}
