export type AssetPlacementBounds = {
  position: { x: number; y: number };
  size: { width: number; height: number };
  rotationDeg: number;
};

export type AssetPlacementSize = { width: number; height: number };
export type AssetPlacementPoint = { x: number; y: number };
export type AssetPlacementViewportBounds = { left: number; top: number; right: number; bottom: number };

const CANVAS_WIDTH = 1600;
const CANVAS_HEIGHT = 1000;
const LEFT_MARGIN = 70;
const TOP_MARGIN = 80;
const EDGE_MARGIN = 40;
const PLACEMENT_GAP = 24;
const SEARCH_STEP = 40;

function boundsOf(item: AssetPlacementBounds) {
  const radians = item.rotationDeg * Math.PI / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const centerX = item.position.x + item.size.width / 2;
  const centerY = item.position.y + item.size.height / 2;
  const halfWidth = item.size.width / 2;
  const halfHeight = item.size.height / 2;
  const corners = [
    { x: -halfWidth, y: -halfHeight },
    { x: halfWidth, y: -halfHeight },
    { x: -halfWidth, y: halfHeight },
    { x: halfWidth, y: halfHeight },
  ].map(point => ({
    x: centerX + point.x * cosine - point.y * sine,
    y: centerY + point.x * sine + point.y * cosine,
  }));
  return {
    left: Math.min(...corners.map(point => point.x)),
    top: Math.min(...corners.map(point => point.y)),
    right: Math.max(...corners.map(point => point.x)),
    bottom: Math.max(...corners.map(point => point.y)),
  };
}

/**
 * Finds the first visible canvas position that does not overlap an existing
 * attachment. The search is deterministic and keeps a small gap for touch selection.
 */
export function findNextAssetPlacement(
  occupied: readonly AssetPlacementBounds[],
  size: AssetPlacementSize,
  visibleBounds?: AssetPlacementViewportBounds,
): AssetPlacementPoint | null {
  if (!Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0) {
    return null;
  }
  const availableHeight = visibleBounds ? visibleBounds.bottom - visibleBounds.top : CANVAS_HEIGHT;
  if (size.width + EDGE_MARGIN * 2 > CANVAS_WIDTH || size.height + EDGE_MARGIN * 2 > availableHeight) {
    return null;
  }

  const occupiedBounds = occupied.map(boundsOf);
  // Search from the first position inside the visible area rather than
  // from its center, so free space above or left of the center is considered.
  const startX = visibleBounds
    ? Math.max(LEFT_MARGIN, visibleBounds.left + EDGE_MARGIN)
    : LEFT_MARGIN;
  const startY = visibleBounds
    ? Math.max(TOP_MARGIN, visibleBounds.top + EDGE_MARGIN)
    : TOP_MARGIN;
  const maxX = Math.min(CANVAS_WIDTH - size.width - EDGE_MARGIN,
    visibleBounds ? visibleBounds.right - size.width - EDGE_MARGIN : CANVAS_WIDTH - size.width - EDGE_MARGIN);
  const maxY = visibleBounds
    ? visibleBounds.bottom - size.height - EDGE_MARGIN
    : CANVAS_HEIGHT - size.height - EDGE_MARGIN;
  for (let y = startY; y <= maxY; y += SEARCH_STEP) {
    for (let x = startX; x <= maxX; x += SEARCH_STEP) {
      const candidate = { left: x, top: y, right: x + size.width, bottom: y + size.height };
      const overlaps = occupiedBounds.some(bounds =>
        candidate.left < bounds.right + PLACEMENT_GAP
        && candidate.right + PLACEMENT_GAP > bounds.left
        && candidate.top < bounds.bottom + PLACEMENT_GAP
        && candidate.bottom + PLACEMENT_GAP > bounds.top);
      if (!overlaps) return { x, y };
    }
  }
  return null;
}
