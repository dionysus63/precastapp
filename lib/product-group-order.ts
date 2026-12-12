/**
 * The order products are listed in when a product group is picked (walk-in
 * ticket picker; Settings → Product Groups sets it).
 *
 * `orderedGroupIds` is the picked group followed by its sub-groups in their
 * own order. Products come out group by group: first the ones put straight
 * in the picked group, then each sub-group's, every block in the order set
 * on that group. Sorting by the position alone would shuffle the sub-groups
 * together (first of one, first of the next, second of one, ...).
 *
 * A product in more than one of the groups is listed once, at its earliest
 * place. Products at the same place keep the order they came in.
 */
export function sortProductsByGroupOrder<
  T extends { groupMemberships?: { groupId: string; sortOrder: number }[] },
>(products: T[], orderedGroupIds: string[]): T[] {
  const groupIndex = new Map(
    orderedGroupIds.map((groupId, index) => [groupId, index]),
  );
  const placeOf = (product: T): [number, number] => {
    let best: [number, number] = [Number.MAX_SAFE_INTEGER, 0];
    for (const membership of product.groupMemberships ?? []) {
      const index = groupIndex.get(membership.groupId);
      if (index == null) {
        continue;
      }
      if (
        index < best[0] ||
        (index === best[0] && membership.sortOrder < best[1])
      ) {
        best = [index, membership.sortOrder];
      }
    }
    return best;
  };
  return products
    .map((product) => ({ product, place: placeOf(product) }))
    .sort((a, b) => a.place[0] - b.place[0] || a.place[1] - b.place[1])
    .map((entry) => entry.product);
}
