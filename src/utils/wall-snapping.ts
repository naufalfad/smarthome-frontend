import { FloorPlanObject, Room } from '../types/floor-plan';

export interface WallSegment {
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  dx: number;
  dy: number;
  length: number;
  angleDeg: number;
  roomId: string;
  roomName?: string;
}

export interface SnapResult {
  isSnapped: boolean;
  snappedX: number;
  snappedY: number;
  snappedRotation: number;
  wallSegment: WallSegment | null;
  projectedPoint: { x: number; y: number } | null;
  distance: number;
}

/**
 * Returns true if an object is an architectural opening (door or window).
 */
export function isOpeningObject(obj: Partial<FloorPlanObject>): {
  isDoor: boolean;
  isWindow: boolean;
  isSliding: boolean;
  isSwingDoor: boolean;
} {
  const c = (obj.category || '').toUpperCase();
  const n = (obj.name || '').toLowerCase();
  const s = ((obj.catalogObject as any)?.slug || '').toLowerCase();

  const isWindow =
    c === 'WINDOW' ||
    n.includes('jendela') ||
    n.includes('window') ||
    s.includes('window');

  const isDoor =
    !isWindow &&
    (c === 'DOOR' ||
      n.includes('pintu') ||
      n.includes('door') ||
      s.includes('door'));

  const isSliding =
    isDoor &&
    (n.includes('geser') || n.includes('sliding') || s.includes('sliding'));

  const isSwingDoor = isDoor && !isSliding;

  return { isDoor, isWindow, isSliding, isSwingDoor };
}

/**
 * Returns the local offset of the door/window frame from the bounding box center.
 * In architectural swing doors, the physical frame is along the top edge of the box.
 * In sliding doors and windows, the frame is centered on the box.
 */
export function getDoorFrameLocalOffset(obj: Partial<FloorPlanObject>): { u: number; v: number } {
  const { isSwingDoor } = isOpeningObject(obj);
  const h = obj.height || 90;
  if (!isSwingDoor) {
    return { u: 0, v: 0 };
  }
  // Standard frame sits at top (y = 0..16, centerline at ~7-8px)
  const frameOffset = Math.min(8, h * 0.1);
  const v = -(h / 2 - frameOffset);
  return { u: 0, v };
}

/**
 * Calculates the exact 2D world coordinates of the door/window frame centerline
 * taking into account arbitrary rotation around the bounding box center.
 */
export function getRotatedFrameCenter(obj: Partial<FloorPlanObject>): { x: number; y: number } {
  const w = obj.width || 90;
  const h = obj.height || 90;
  const cx = (obj.x || 0) + w / 2;
  const cy = (obj.y || 0) + h / 2;
  const { v } = getDoorFrameLocalOffset(obj);

  const rad = ((obj.rotation || 0) * Math.PI) / 180;
  // Clockwise rotation: u' = -v * sin(rad), v' = v * cos(rad)
  return {
    x: cx - v * Math.sin(rad),
    y: cy + v * Math.cos(rad),
  };
}

/**
 * Calculates the top-left (x, y) coordinates of the bounding box so that
 * the object's physical frame center lands at (targetFrameX, targetFrameY) with given rotation.
 */
export function getBoxOriginFromFrameCenter(
  targetFrameX: number,
  targetFrameY: number,
  obj: Partial<FloorPlanObject>,
  rotationDeg?: number
): { x: number; y: number } {
  const w = obj.width || 90;
  const h = obj.height || 90;
  const rot = rotationDeg !== undefined ? rotationDeg : obj.rotation || 0;
  const rad = (rot * Math.PI) / 180;
  const { v } = getDoorFrameLocalOffset(obj);

  // cx = targetFrameX + v * sin(rad)
  // cy = targetFrameY - v * cos(rad)
  const cx = targetFrameX + v * Math.sin(rad);
  const cy = targetFrameY - v * Math.cos(rad);

  return {
    x: cx - w / 2,
    y: cy - h / 2,
  };
}

/**
 * Extracts all wall segments from room polygons.
 */
export function extractAllWallSegments(rooms: Room[]): WallSegment[] {
  const segments: WallSegment[] = [];

  for (const room of rooms) {
    const coords = (room.polygonCoordinates as { x: number; y: number }[] | null) || [];
    const n = coords.length;
    if (n < 3) continue;

    for (let i = 0; i < n; i++) {
      const p1 = coords[i];
      const p2 = coords[(i + 1) % n];
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const length = Math.hypot(dx, dy);

      if (length < 10) continue; // Skip degenerate segments

      let angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (angleDeg < 0) angleDeg += 360;

      segments.push({
        p1,
        p2,
        dx,
        dy,
        length,
        angleDeg,
        roomId: room.id,
        roomName: room.name,
      });
    }
  }

  return segments;
}

/**
 * Finds the nearest wall segment and projects the point onto it.
 */
export function findNearestWallSegment(
  point: { x: number; y: number },
  segments: WallSegment[],
  maxDistance: number = 32
): {
  segment: WallSegment;
  projectedPoint: { x: number; y: number };
  distance: number;
  t: number;
} | null {
  let closest: {
    segment: WallSegment;
    projectedPoint: { x: number; y: number };
    distance: number;
    t: number;
  } | null = null;
  let minDistance = maxDistance;

  for (const seg of segments) {
    const { p1, dx, dy, length } = seg;
    const vx = point.x - p1.x;
    const vy = point.y - p1.y;

    // Parameter t along the line segment [0, length]
    const ux = dx / length;
    const uy = dy / length;
    const t = vx * ux + vy * uy;

    // Unit normal vector
    const nx = -uy;
    const ny = ux;
    const perpDist = Math.abs(vx * nx + vy * ny);

    // Only consider points projecting onto or very near the wall endpoints
    if (t >= -15 && t <= length + 15) {
      const clampedT = Math.max(0, Math.min(length, t));
      const projX = p1.x + clampedT * ux;
      const projY = p1.y + clampedT * uy;
      const dist = Math.hypot(point.x - projX, point.y - projY);

      if (dist < minDistance) {
        minDistance = dist;
        closest = {
          segment: seg,
          projectedPoint: { x: projX, y: projY },
          distance: dist,
          t: clampedT,
        };
      }
    }
  }

  return closest;
}

/**
 * Determines the best door rotation to align with a given wall segment.
 * If the current rotation is already close to one of the valid wall orientations,
 * it preserves swing direction (interior vs exterior swing).
 */
export function getBestDoorRotationForWall(
  wallSegment: WallSegment,
  currentRotationDeg: number = 0
): number {
  const wallAngle = wallSegment.angleDeg % 180; // 0..180

  // Check if wall is predominantly horizontal (0 or 180) or vertical (90 or 270)
  const isHorizontal = Math.abs(wallAngle - 0) < 30 || Math.abs(wallAngle - 180) < 30;
  const isVertical = Math.abs(wallAngle - 90) < 30;

  if (isHorizontal) {
    // Horizontal walls support 0 deg (swing down) or 180 deg (swing up)
    const norm = (currentRotationDeg % 360 + 360) % 360;
    // Choose 0 or 180 depending on which is closer
    const distTo0 = Math.min(norm, 360 - norm);
    const distTo180 = Math.abs(norm - 180);
    return distTo0 <= distTo180 ? 0 : 180;
  }

  if (isVertical) {
    // Vertical walls support 90 deg (swing left) or 270 deg (swing right)
    const norm = (currentRotationDeg % 360 + 360) % 360;
    const distTo90 = Math.abs(norm - 90);
    const distTo270 = Math.abs(norm - 270);
    return distTo90 <= distTo270 ? 90 : 270;
  }

  // For angled/slanted walls, snap directly to wall angle or wall angle + 180
  const opt1 = Math.round(wallAngle);
  const opt2 = (Math.round(wallAngle) + 180) % 360;
  const norm = (currentRotationDeg % 360 + 360) % 360;
  const d1 = Math.abs(norm - opt1);
  const d2 = Math.abs(norm - opt2);
  return d1 <= d2 ? opt1 : opt2;
}

/**
 * Snaps an opening object (door/window) to the nearest room wall.
 */
export function snapOpeningToNearestWall(
  obj: FloorPlanObject,
  rooms: Room[],
  maxDistance: number = 36,
  autoRotate: boolean = true
): SnapResult {
  const { isDoor, isWindow } = isOpeningObject(obj);
  if (!isDoor && !isWindow) {
    return {
      isSnapped: false,
      snappedX: obj.x,
      snappedY: obj.y,
      snappedRotation: obj.rotation || 0,
      wallSegment: null,
      projectedPoint: null,
      distance: Infinity,
    };
  }

  const segments = extractAllWallSegments(rooms);
  if (segments.length === 0) {
    return {
      isSnapped: false,
      snappedX: obj.x,
      snappedY: obj.y,
      snappedRotation: obj.rotation || 0,
      wallSegment: null,
      projectedPoint: null,
      distance: Infinity,
    };
  }

  const frameCenter = getRotatedFrameCenter(obj);
  const match = findNearestWallSegment(frameCenter, segments, maxDistance);

  if (!match) {
    return {
      isSnapped: false,
      snappedX: obj.x,
      snappedY: obj.y,
      snappedRotation: obj.rotation || 0,
      wallSegment: null,
      projectedPoint: null,
      distance: Infinity,
    };
  }

  const bestRot = autoRotate
    ? getBestDoorRotationForWall(match.segment, obj.rotation || 0)
    : obj.rotation || 0;

  const boxOrigin = getBoxOriginFromFrameCenter(
    match.projectedPoint.x,
    match.projectedPoint.y,
    obj,
    bestRot
  );

  return {
    isSnapped: true,
    snappedX: Math.round(boxOrigin.x * 10) / 10,
    snappedY: Math.round(boxOrigin.y * 10) / 10,
    snappedRotation: bestRot,
    wallSegment: match.segment,
    projectedPoint: match.projectedPoint,
    distance: match.distance,
  };
}
