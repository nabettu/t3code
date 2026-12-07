import { describe, expect, it } from "vite-plus/test";

import { formatTimelinePercent, summarizeTimeline, timelineRowWindow } from "./timelineTasks.ts";

type Task = Parameters<typeof summarizeTimeline>[0][number];
const t = (
  id: string,
  parent: string | null,
  status: Task["status"],
  extra: Partial<Task> = {},
): Task => ({ id, parent, title: id, status, weight: 1, ...extra });

const tree = (): Task[] => [
  t("photo", null, "in_progress", { title: "写真の並べ替え" }),
  t("spec", "photo", "completed", { title: "仕様の確定" }),
  t("api", "photo", "completed", { title: "API 層", weight: 3 }),
  t("mutation", "api", "completed"),
  t("unit", "api", "completed"),
  t("ui", "photo", "in_progress", { title: "UI: ドラッグ操作", weight: 2, done: [2, 5] }),
  t("e2e", "photo", "blocked", { title: "E2E", weight: 2 }),
];

describe("summarizeTimeline", () => {
  it("weights siblings and splits the bar by leaf status", () => {
    // Under photo (weights 1+3+2+2 = 8): spec 1 + api 3 done = 4/8, ui 2/5 of 2 = 0.8/8.
    const summary = summarizeTimeline(tree());
    expect(summary.shares.completed).toBeCloseTo(4.8 / 8);
    expect(summary.shares.in_progress).toBeCloseTo(1.2 / 8);
    expect(summary.shares.blocked).toBeCloseTo(2 / 8);
    expect(summary.shares.pending).toBeCloseTo(0);
    expect(summary.leaves).toEqual({ completed: 3, total: 5 });
    expect(summary.current).toEqual({ id: "ui", title: "UI: ドラッグ操作", done: [2, 5] });
    expect(summary.blocked.map((task) => task.id)).toEqual(["e2e"]);
    expect(summary.status).toBe("in_progress");
  });

  it("matches the mod's example: weight 3 done beside weight 1 not started is 75%", () => {
    const summary = summarizeTimeline([
      t("demo", null, "in_progress"),
      t("a", "demo", "completed", { weight: 3 }),
      t("b", "demo", "pending"),
    ]);
    expect(summary.shares.completed).toBeCloseTo(0.75);
    expect(summary.status).toBe("in_progress");
    expect(summary.current).toBeNull();
  });

  it("stays below 100% until every task is completed", () => {
    const almost = summarizeTimeline([
      t("r", null, "in_progress"),
      t("a", "r", "completed", { weight: 1_000_000 }),
      t("b", "r", "pending"),
    ]);
    expect(almost.shares.completed).toBeLessThan(1);
    const all = summarizeTimeline([t("r", null, "completed"), t("a", "r", "completed")]);
    expect(all.shares.completed).toBe(1);
    expect(all.status).toBe("completed");
  });

  it("gives each row its depth and its own completed share", () => {
    const rows = summarizeTimeline(tree()).rows;
    expect(rows.map((row) => [row.task.id, row.depth])).toEqual([
      ["photo", 0],
      ["spec", 1],
      ["api", 1],
      ["mutation", 2],
      ["unit", 2],
      ["ui", 1],
      ["e2e", 1],
    ]);
    expect(rows.find((row) => row.task.id === "ui")?.completed).toBeCloseTo(0.4);
    expect(rows.find((row) => row.task.id === "api")?.status).toBe("completed");
  });
});

describe("formatTimelinePercent", () => {
  it.each([
    { share: 0, expected: "0.0%" },
    { share: 0.625, expected: "62.5%" },
    { share: 0.9999, expected: "99.9%" },
    { share: 1, expected: "100%" },
    { share: 0.9999999999999999, expected: "100%" },
  ])("shows $share as $expected", ({ share, expected }) => {
    expect(formatTimelinePercent(share)).toBe(expected);
  });
});

describe("timelineRowWindow", () => {
  const rows = (statuses: string) =>
    [...statuses].map(
      (mark) => ({ status: mark === "x" ? "completed" : "pending", leaf: true }) as const,
    );

  it("shows everything that fits", () => {
    expect(timelineRowWindow(rows("xxp"), 30)).toEqual({ start: 0, end: 3 });
  });

  it("starts just before the first open row when the tree is long", () => {
    expect(timelineRowWindow(rows("xxxxxxxxxxp" + "p".repeat(40)), 30)).toEqual({
      start: 8,
      end: 38,
    });
  });

  it("starts at the first open task without subtasks, not at its open parent", () => {
    const tasks = summarizeTimeline([
      t("p", null, "in_progress"),
      ...Array.from({ length: 39 }, (_, index) => t(`c${index}`, "p", "completed")),
      t("now", "p", "in_progress"),
    ]).rows;
    const { start, end } = timelineRowWindow(tasks, 30);
    expect(tasks.slice(start, end).map((row) => row.task.id)).toContain("now");
  });

  it("keeps the last rows when every row is completed", () => {
    expect(timelineRowWindow(rows("x".repeat(40)), 30)).toEqual({ start: 10, end: 40 });
  });
});
