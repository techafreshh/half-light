/** The camera is framed in tile units, never pixels. */
export const DEFAULT_VIEW_HEIGHT_TILES = 10;

export interface CameraFraming {
  viewHeight: number;
  width: number;
  height: number;
  aspect: number;
  halfWidth: number;
  halfHeight: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface NdcPoint {
  x: number;
  y: number;
}

function safeDimension(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

/**
 * Keep tile size constant vertically and extend horizontally with the window
 * aspect. Width or height of zero can arrive during boot; clamping to one
 * avoids an invalid projection matrix and the console errors that follow.
 */
export function computeCameraBounds(
  viewHeightTiles: number,
  width: number,
  height: number,
): CameraFraming {
  const viewHeight =
    Number.isFinite(viewHeightTiles) && viewHeightTiles > 0
      ? viewHeightTiles
      : DEFAULT_VIEW_HEIGHT_TILES;
  const safeWidth = safeDimension(width);
  const safeHeight = safeDimension(height);
  const aspect = safeWidth / safeHeight;
  const halfHeight = viewHeight / 2;
  const halfWidth = halfHeight * aspect;
  return {
    viewHeight,
    width: safeWidth,
    height: safeHeight,
    aspect,
    halfWidth,
    halfHeight,
    left: -halfWidth,
    right: halfWidth,
    top: halfHeight,
    bottom: -halfHeight,
  };
}

/** Project a tile-space point into clip space for framing checks. */
export function worldToNdc(
  x: number,
  y: number,
  framing: CameraFraming,
  cameraX = 0,
  cameraY = 0,
): NdcPoint {
  return {
    x: (x - cameraX) / framing.halfWidth,
    y: (y - cameraY) / framing.halfHeight,
  };
}

export function isInsideView(point: NdcPoint, inset = 0.9): boolean {
  return Math.abs(point.x) <= inset && Math.abs(point.y) <= inset;
}
