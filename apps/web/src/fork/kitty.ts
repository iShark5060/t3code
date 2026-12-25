import { observeResize } from "../lib/observeResize";
import { footing, jumpPath, trip, walk, type Move, type Perch, type Point } from "./kittyMotion";

const frames = {
  IDLE: 8,
  WALK: 12,
  RUN: 8,
  JUMP: 3,
  CLIMB: 9,
  LICK: 15,
  SLEEP: 8,
  WAKE: 2,
  EAT: 7,
  PLAY: 8,
};
type Pose = keyof typeof frames;
type Trick = "EAT" | "PLAY";
type Ledge = Perch & { element: Element };

const surfaces = [
  '[data-slot="composer-shell"]',
  '[data-slot="sidebar-footer"]',
  '[data-terminal-owner="drawer"]',
  '[data-preview-panel-mode="inline"]',
].join(",");

function layout(doc: Document, scale: number) {
  const { clientWidth: width, clientHeight: height } = doc.documentElement;
  const ledges: Ledge[] = [];
  // Opening a drawer can move a centered composer without changing its own size.
  const watched = [
    doc.documentElement,
    ...doc.querySelectorAll(
      '[data-chat-canvas], [data-chat-composer-stack], [data-slot="sidebar-gap"]',
    ),
  ];
  for (const element of doc.querySelectorAll(surfaces)) {
    watched.push(element);
    if (element.closest('[inert], [aria-hidden="true"]')) continue;
    const rect = element.getBoundingClientRect();
    const left = Math.max(0, rect.left);
    const right = Math.min(width, rect.right);
    const y = element.hasAttribute("data-preview-panel-mode") ? rect.bottom : rect.top;
    if (rect.height > 0 && right - left >= 56 * scale && y >= 36 * scale && y <= height) {
      ledges.push({ left, right, y, element });
    }
  }
  if (!ledges.length)
    ledges.push({ left: 0, right: width, y: height, element: doc.documentElement });
  return { ledges, watched };
}

function translate({ x, y }: Point) {
  return `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

export function startKitty(
  cat: HTMLElement,
  strip: HTMLImageElement,
  scale: number,
  mode: "roam" | "stay" | "sleep",
  reduced: boolean,
) {
  const doc = cat.ownerDocument;
  let watched: Element[] = [];
  let unwatch = () => {};
  let ledges: Ledge[] = [];
  let perch: Ledge;
  let feet: Point;
  let motion: Animation | undefined;
  let sprite: Animation | undefined;
  let timer: number | undefined;
  let pending: Trick | undefined;
  let facing = 1;

  function stop() {
    window.clearTimeout(timer);
    if (motion) {
      motion.onfinish = null;
      motion.cancel();
    }
    motion = undefined;
    sprite?.cancel();
  }

  function pose(name: Pose, cycles = 0, duration = frames[name] * 110) {
    sprite?.cancel();
    // The sheets face left. Feet are on row 48, except for the ledge grip on row 34.
    cat.style.transform = translate(feet);
    cat.dataset.pose = name;
    strip.parentElement!.style.transform = `scale(${facing * scale}, ${scale}) translate(-40px, ${name === "CLIMB" ? -34 : -48}px)`;
    strip.src = `/kitty/${name}.png`;
    if (cycles && !reduced) {
      // The previous sheet can still determine the image width while the new one loads.
      const lastFrame = (frames[name] - 1) * 80;
      sprite = strip.animate(
        { transform: ["translateX(0)", `translateX(-${lastFrame}px)`] },
        {
          duration,
          iterations: cycles,
          easing: `steps(${frames[name]}, jump-none)`,
          fill: "forwards",
        },
      );
    }
  }

  function rest() {
    if (pending) {
      const trick = pending;
      pending = undefined;
      interact(trick);
      return;
    }
    const asleep = mode === "sleep";
    pose(asleep ? "SLEEP" : "IDLE", 2);
    if (!asleep && !reduced) timer = window.setTimeout(explore, 3000 + Math.random() * 5000);
  }

  function interact(trick: Trick) {
    if (motion) {
      pending = trick;
      return;
    }
    window.clearTimeout(timer);
    const cycles = trick === "EAT" ? 5 : 2;
    pose(trick, cycles);
    timer = window.setTimeout(rest, frames[trick] * 110 * cycles);
  }

  function travel(target: Ledge, moves: Move[]) {
    const move = moves.shift();
    if (!move) {
      perch = target;
      rest();
      return;
    }
    const { pose: name, duration } = move;
    if (name === "CLIMB") feet = { x: feet.x, y: move.y };
    if (feet.x !== move.x) facing = feet.x < move.x ? -1 : 1;
    const cycles =
      name === "RUN" || name === "WALK"
        ? Math.max(1, Math.round(duration / (frames[name] * 110)))
        : 1;
    pose(name, cycles, duration / cycles);
    const path = name === "JUMP" ? jumpPath(feet, move, scale) : [feet, move];
    motion = cat.animate({ transform: path.map(translate) }, { duration, fill: "forwards" });
    motion.onfinish = () => {
      motion?.cancel();
      motion = undefined;
      feet = move;
      travel(target, moves);
    };
  }

  function explore() {
    if (measure()) return;
    const roll = Math.random();
    if (roll < 0.15) {
      pose("SLEEP", 3, 1500);
      timer = window.setTimeout(() => {
        pose("WAKE", 1, 500);
        timer = window.setTimeout(rest, 500);
      }, 12000);
    } else if (mode === "stay" || roll < 0.3) {
      pose("LICK", 1);
      timer = window.setTimeout(rest, 1650);
    } else if (ledges.length > 1 && roll < 0.7) {
      const others = ledges.filter((ledge) => ledge !== perch);
      const target = others[Math.floor(Math.random() * others.length)]!;
      travel(target, trip(feet, perch, target, scale));
    } else {
      const direction = feet.x > (perch.left + perch.right) / 2 ? -1 : 1;
      const end = footing(perch, feet.x + direction * (60 + Math.random() * 180) * scale, scale);
      travel(perch, [walk(feet, end, scale)]);
    }
  }

  function measure() {
    if (doc.hidden) return true;
    const next = layout(doc, scale);
    if (
      next.watched.length !== watched.length ||
      next.watched.some((node, i) => node !== watched[i])
    ) {
      unwatch();
      watched = next.watched;
      unwatch = observeResize(watched, measure);
    }
    const unchanged =
      ledges.length === next.ledges.length &&
      ledges.every((ledge, i) => {
        const other = next.ledges[i]!;
        return (
          ledge.element === other.element &&
          ledge.left === other.left &&
          ledge.right === other.right &&
          ledge.y === other.y
        );
      });
    if (unchanged && !cat.hidden) return false;
    stop();
    cat.hidden = false;
    ledges = next.ledges;
    const current = ledges.find((ledge) => ledge.element === perch?.element);
    perch =
      current ??
      ledges.find((ledge) => ledge.element.matches('[data-slot="composer-shell"]')) ??
      ledges[0]!;
    feet = footing(perch, current ? feet.x : perch.right - 56 * scale, scale);
    rest();
    return true;
  }

  function visibility() {
    if (doc.hidden) {
      stop();
      cat.hidden = true;
    } else {
      measure();
    }
  }
  visibility();
  doc.addEventListener("visibilitychange", visibility);
  return {
    interact,
    dispose() {
      stop();
      unwatch();
      doc.removeEventListener("visibilitychange", visibility);
    },
  };
}
