/** Stable identifier shared by red-refinement and hanging-node planning. */
export function createQ4EdgeMidpointNodeId(a: string, b: string): string {
  const [first, second] = a < b ? [a, b] : [b, a];
  return "__q4_hanging__" + encodeURIComponent(first) + "__" + encodeURIComponent(second);
}
