import { expect, it } from "vite-plus/test";
import { footing, jumpPath, trip } from "./kittyMotion";

it("runs to the edge, catches the higher lip and finishes inside the new perch", () => {
  const sidebar = { left: 0, right: 240, y: 650 };
  const composer = { left: 340, right: 1060, y: 300 };
  const [run, jump, climb] = trip({ x: 48, y: sidebar.y }, sidebar, composer, 2);
  expect(run).toMatchObject({ pose: "WALK", x: 160, y: sidebar.y });
  expect(jump).toMatchObject({ pose: "JUMP", x: composer.left });
  expect(climb).toMatchObject({ pose: "CLIMB", x: 392, y: composer.y });
  const back = trip(climb!, composer, sidebar, 2);
  expect(back.at(-1)).toMatchObject({ pose: "JUMP", y: sidebar.y });
  expect(back.at(-1)!.x).toBeLessThan(sidebar.right);
});

it("keeps a tall jump on screen and the feet on a resized ledge", () => {
  const start = { x: 900, y: 1000 };
  const end = footing({ left: 120, right: 220, y: 78 }, start.x, 2);
  const path = jumpPath(start, end, 2);
  expect(end).toEqual({ x: 170, y: 78 });
  expect(path[0]).toEqual(start);
  expect(path.at(-1)).toEqual(end);
  expect(Math.min(...path.map(({ y }) => y))).toBeGreaterThanOrEqual(64);
});
