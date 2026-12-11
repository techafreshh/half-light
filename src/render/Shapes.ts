import {
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
  type BufferGeometry,
} from 'three';

export interface ShapeStyle {
  fill: string;
  outline?: string;
  /** Outline thickness in tiles, so it scales with the camera like the fill. */
  outlineWidth?: number;
  opacity?: number;
}

export interface ShapeHandle {
  readonly object: Group;
  readonly width: number;
  readonly height: number;
  setStyle(style: ShapeStyle): void;
  setOpacity(opacity: number): void;
  dispose(): void;
}

interface ShapeMaterials {
  fill: MeshBasicMaterial;
  outline: MeshBasicMaterial;
  outlineMesh: Mesh;
}

function createMaterial(color: string, opacity: number): MeshBasicMaterial {
  return new MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
  });
}

function applyStyle(
  materials: ShapeMaterials,
  style: ShapeStyle,
): void {
  const opacity = style.opacity ?? 1;
  materials.fill.color.set(style.fill);
  const fillWasTransparent = materials.fill.transparent;
  materials.fill.transparent = opacity < 1;
  materials.fill.opacity = opacity;
  materials.fill.depthWrite = opacity >= 1;
  if (fillWasTransparent !== materials.fill.transparent) {
    materials.fill.needsUpdate = true;
  }

  const hasOutline =
    Boolean(style.outline) && (style.outlineWidth ?? 0) > 0;
  materials.outlineMesh.visible = hasOutline;
  if (style.outline) materials.outline.color.set(style.outline);
  const outlineWasTransparent = materials.outline.transparent;
  materials.outline.opacity = opacity;
  materials.outline.transparent = opacity < 1;
  materials.outline.depthWrite = opacity >= 1;
  if (outlineWasTransparent !== materials.outline.transparent) {
    materials.outline.needsUpdate = true;
  }
}

function makeHandle(
  group: Group,
  width: number,
  height: number,
  materials: ShapeMaterials,
  style: ShapeStyle,
): ShapeHandle {
  let current: ShapeStyle = { ...style, opacity: style.opacity ?? 1 };
  const update = (next: ShapeStyle): void => {
    current = next;
    applyStyle(materials, current);
  };
  applyStyle(materials, current);
  return {
    object: group,
    width,
    height,
    setStyle(next: ShapeStyle): void {
      update({ ...next, opacity: next.opacity ?? 1 });
    },
    setOpacity(opacity: number): void {
      update({ ...current, opacity });
    },
    dispose(): void {
      group.traverse((child) => {
        if (child instanceof Mesh) {
          child.geometry.dispose();
          child.material.dispose();
        }
      });
      group.removeFromParent();
    },
  };
}

/**
 * Flat fill plus a same-shape outline mesh behind it. Building the outline as
 * geometry rather than a line keeps its thickness in tile units and avoids
 * platform-dependent `linewidth` limits.
 */
export function createOutlinedRect(
  width: number,
  height: number,
  style: ShapeStyle,
): ShapeHandle {
  const outlineWidth = style.outlineWidth ?? 0.07;
  const group = new Group();
  const outlineGeometry = new PlaneGeometry(
    width + outlineWidth * 2,
    height + outlineWidth * 2,
  );
  const fillGeometry = new PlaneGeometry(width, height);
  const outline = createMaterial(style.outline ?? style.fill, style.opacity ?? 1);
  const fill = createMaterial(style.fill, style.opacity ?? 1);
  const outlineMesh = new Mesh(outlineGeometry, outline);
  const fillMesh = new Mesh(fillGeometry, fill);
  fillMesh.position.z = 0.001;
  group.add(outlineMesh, fillMesh);
  return makeHandle(
    group,
    width,
    height,
    { fill, outline, outlineMesh },
    style,
  );
}

export function createOutlinedCircle(
  radius: number,
  style: ShapeStyle,
  segments = 32,
): ShapeHandle {
  const outlineWidth = style.outlineWidth ?? 0.06;
  const group = new Group();
  const outlineGeometry = new CircleGeometry(radius + outlineWidth, segments);
  const fillGeometry = new CircleGeometry(radius, segments);
  const outline = createMaterial(style.outline ?? style.fill, style.opacity ?? 1);
  const fill = createMaterial(style.fill, style.opacity ?? 1);
  const outlineMesh = new Mesh(outlineGeometry, outline);
  const fillMesh = new Mesh(fillGeometry, fill);
  fillMesh.position.z = 0.001;
  group.add(outlineMesh, fillMesh);
  return makeHandle(
    group,
    radius * 2,
    radius * 2,
    { fill, outline, outlineMesh },
    style,
  );
}

function polygonGeometry(points: ReadonlyArray<readonly [number, number]>): BufferGeometry {
  const shape = new Shape();
  points.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  return new ShapeGeometry(shape);
}

function scaledPoints(
  points: ReadonlyArray<readonly [number, number]>,
  amount: number,
): Array<readonly [number, number]> {
  return points.map(([x, y]) => [x * amount, y * amount] as const);
}

function createOutlinedPolygon(
  points: ReadonlyArray<readonly [number, number]>,
  width: number,
  height: number,
  style: ShapeStyle,
): ShapeHandle {
  const outlineWidth = style.outlineWidth ?? 0.06;
  const maxRadius = points.reduce(
    (max, [x, y]) => Math.max(max, Math.hypot(x, y)),
    0,
  );
  const scale = maxRadius > 0 ? (maxRadius + outlineWidth) / maxRadius : 1;
  const group = new Group();
  const outline = createMaterial(style.outline ?? style.fill, style.opacity ?? 1);
  const fill = createMaterial(style.fill, style.opacity ?? 1);
  const outlineMesh = new Mesh(
    polygonGeometry(scaledPoints(points, scale)),
    outline,
  );
  const fillMesh = new Mesh(polygonGeometry(points), fill);
  fillMesh.position.z = 0.001;
  group.add(outlineMesh, fillMesh);
  return makeHandle(
    group,
    width,
    height,
    { fill, outline, outlineMesh },
    style,
  );
}

export function createOutlinedDiamond(
  width: number,
  height: number,
  style: ShapeStyle,
): ShapeHandle {
  return createOutlinedPolygon(
    [
      [0, height / 2],
      [width / 2, 0],
      [0, -height / 2],
      [-width / 2, 0],
    ],
    width,
    height,
    style,
  );
}

export function createOutlinedStar(
  width: number,
  height: number,
  style: ShapeStyle,
  points = 4,
): ShapeHandle {
  const outerX = width / 2;
  const outerY = height / 2;
  const innerX = outerX * 0.42;
  const innerY = outerY * 0.42;
  const vertices: Array<readonly [number, number]> = [];
  for (let index = 0; index < points * 2; index += 1) {
    const angle = (Math.PI / points) * index - Math.PI / 2;
    const isOuter = index % 2 === 0;
    vertices.push([
      Math.cos(angle) * (isOuter ? outerX : innerX),
      Math.sin(angle) * (isOuter ? outerY : innerY),
    ]);
  }
  return createOutlinedPolygon(vertices, width, height, style);
}

/**
 * Quad for one trail segment, as six xy vertex pairs (two triangles).
 * Vertex order is a+, a-, b-, a+, b-, b+ so callers can colour the a-side
 * vertices with the older endpoint colour and the b-side with the newer.
 * A ribbon (not a 1px line) keeps the age colour readable at any zoom and
 * gives pixel samplers a solid patch of the exact ramp colour to find.
 * Returns null for a degenerate segment with no direction to widen along.
 */
export function trailSegmentQuad(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  halfWidthTiles: number,
): number[] | null {
  const dx = bx - ax;
  const dy = by - ay;
  const length = Math.hypot(dx, dy);
  if (!(length > 0) || !Number.isFinite(length)) return null;
  const halfWidth = Math.max(0, halfWidthTiles);
  const px = (-dy / length) * halfWidth;
  const py = (dx / length) * halfWidth;
  return [
    ax + px, ay + py,
    ax - px, ay - py,
    bx - px, by - py,
    ax + px, ay + py,
    bx - px, by - py,
    bx + px, by + py,
  ];
}

export function disposeShape(shape: ShapeHandle | null | undefined): void {
  shape?.dispose();
}
