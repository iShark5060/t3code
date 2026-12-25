export interface Perch {
  left: number;
  right: number;
  y: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Move extends Point {
  pose: "WALK" | "RUN" | "JUMP" | "CLIMB";
  duration: number;
}

export function footing(perch: Perch, x: number, scale: number): Point {
  const inset = Math.min(26 * scale, (perch.right - perch.left) / 2);
  return { x: Math.max(perch.left + inset, Math.min(x, perch.right - inset)), y: perch.y };
}

export function walk(from: Point, to: Point, scale: number): Move {
  const distance = Math.abs(to.x - from.x) / scale;
  const run = distance > 120;
  return {
    ...to,
    pose: run ? "RUN" : "WALK",
    duration: Math.max(900, (distance / (run ? 120 : 50)) * 1000),
  };
}

export function trip(from: Point, current: Perch, target: Perch, scale: number): Move[] {
  const moves: Move[] = [];
  const rightward = target.left + target.right > 2 * from.x;
  const direction = rightward ? 1 : -1;
  const edge = rightward ? target.left : target.right;
  const launch = footing(current, edge - direction * 90 * scale, scale);
  if (Math.abs(launch.x - from.x) > 3 * scale) moves.push(walk(from, launch, scale));

  const climb = current.y - target.y > 8 * scale;
  const landing = footing(target, edge + direction * (climb ? 0 : 54 * scale), scale);
  const jump = climb ? { x: edge, y: target.y + 16 * scale } : landing;
  const distance = Math.hypot(launch.x - jump.x, launch.y - jump.y) / scale;
  moves.push({
    ...jump,
    pose: "JUMP",
    duration: 600 + (distance / 400) * 1000,
  });
  // CLIMB is one pull-up: the paws catch the lip, then the hind feet come over.
  if (climb) moves.push({ ...landing, pose: "CLIMB", duration: 1170 });
  return moves;
}

export function jumpPath(from: Point, to: Point, scale: number): Point[] {
  const clearance = Math.min(48 * scale, Math.min(from.y, to.y) - 32 * scale);
  const apex = Math.min(from.y, to.y) - Math.max(0, clearance);
  const lift = (Math.sqrt(from.y - apex) + Math.sqrt(to.y - apex)) ** 2;
  return Array.from({ length: 17 }, (_, index) => {
    const t = index / 16;
    return {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t - lift * t * (1 - t),
    };
  });
}
