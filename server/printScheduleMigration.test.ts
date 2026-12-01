import { describe, expect, it } from "vitest";
import { calculateQueue, createSchedule, isPrintSchedule, migratePrintSchedule, moveJob, SCHEDULE_STORAGE_KEY, type PrinterId } from "../shared/printSchedule";

const base = Date.UTC(2026, 10, 30, 19, 30);
const job = (id: string, durationMinutes = 38) => ({ id, productName: `Produto ${id}`, durationMinutes, notes: "Nota original · azul/rosa" });
function legacy() {
  return {
    version: 1,
    queues: [
      { printerId: "p1s", name: "P1S", startAt: base + 900_000, jobs: [job("p1s-job", 765)], currentJobId: null },
      { printerId: "a1", name: "A1", startAt: base, jobs: [job("first", 1680), job("second")], currentJobId: "first" },
    ],
  };
}

describe("three-printer schedule migration", () => {
  it("retains the same storage key so the existing schedule is found", () => {
    expect(SCHEDULE_STORAGE_KEY).toBe("fr3d-print-schedule-v1");
  });

  it("preserves anchors, job order, IDs, notes, durations, derived times and manual selection from reversed legacy queues", () => {
    const source = legacy();
    const before = JSON.stringify(source);
    const migrated = migratePrintSchedule(source)!;
    expect(isPrintSchedule(migrated)).toBe(true);
    expect(migrated.queues.map(queue => queue.printerId)).toEqual(["a1", "a1-rosa", "p1s"]);
    for (const printer of ["a1", "p1s"] as const) {
      const oldQueue = source.queues.find(queue => queue.printerId === printer)!;
      const next = migrated.queues.find(queue => queue.printerId === printer)!;
      expect(next.startAt).toBe(oldQueue.startAt);
      expect(next.jobs.map(({ id, productName, durationMinutes, notes }) => ({ id, productName, durationMinutes, notes }))).toEqual(oldQueue.jobs);
      expect(next.currentJobId).toBe(oldQueue.currentJobId);
      expect(calculateQueue(next)).toEqual(calculateQueue({ ...oldQueue, printerId: printer }));
      expect(next.jobs.map(job => job.startAt)).toEqual(calculateQueue(oldQueue).map(job => job.startAt));
      expect(next.lastStartAt).toBe(calculateQueue(oldQueue).at(-1)?.startAt);
    }
    expect(migrated.queues[1].jobs).toEqual([]);
    expect(migrated.queues[1]).not.toHaveProperty("currentJobId");
    expect(JSON.stringify(source)).toBe(before);
  });

  it("is idempotent and does not erase new A1-Rosa jobs or any manual choices when reloaded or imported", () => {
    const first = migratePrintSchedule(legacy())!;
    first.queues[1].jobs = [{ ...job("rosa-job"), startAt: base + 3_600_000 }];
    first.queues[1].lastStartAt = base + 3_600_000;
    first.queues[1].currentJobId = "rosa-job";
    const before = JSON.stringify(first);
    const second = migratePrintSchedule(JSON.parse(before))!;
    expect(second).toEqual(first);
    expect(migratePrintSchedule(second)).toEqual(second);
    expect(JSON.stringify(first)).toBe(before);
  });

  it("works with deeply frozen legacy input without mutating it", () => {
    const source = legacy();
    source.queues.forEach(queue => {
      queue.jobs.forEach(Object.freeze);
      Object.freeze(queue.jobs);
      Object.freeze(queue);
    });
    Object.freeze(source.queues);
    Object.freeze(source);
    expect(() => migratePrintSchedule(source)).not.toThrow();
    expect(migratePrintSchedule(source)?.queues[1].jobs).toEqual([]);
  });

  it.each(["duplicate-printer", "unknown-printer", "duplicate-job", "orphan-selection", "negative-duration", "wrong-version", "missing-queue", "extra-queue"])("rejects invalid legacy input: %s", kind => {
    const source: any = legacy();
    if (kind === "duplicate-printer") source.queues[0].printerId = "a1";
    if (kind === "unknown-printer") source.queues[0].printerId = "a1-rosa";
    if (kind === "duplicate-job") source.queues[0].jobs[0].id = "first";
    if (kind === "orphan-selection") source.queues[0].currentJobId = "first";
    if (kind === "negative-duration") source.queues[1].jobs[0].durationMinutes = -1;
    if (kind === "wrong-version") source.version = 2;
    if (kind === "missing-queue") source.queues.pop();
    if (kind === "extra-queue") source.queues.push(source.queues[0]);
    expect(migratePrintSchedule(source)).toBeNull();
  });

  it("rejects an invalid third queue instead of silently dropping new jobs", () => {
    const source = createSchedule(base);
    source.queues[1].jobs = [job("rosa-job", 0)];
    expect(isPrintSchedule(source)).toBe(false);
    expect(migratePrintSchedule(source)).toBeNull();
  });
});

describe("moves involving A1-Rosa", () => {
  const pairs: [PrinterId, PrinterId][] = [["a1", "a1-rosa"], ["a1-rosa", "a1"], ["a1-rosa", "p1s"], ["p1s", "a1-rosa"]];
  it.each(pairs)("transfers a selected current job from %s to %s while retaining its individual start", (sourceId, targetId) => {
    const source = createSchedule(base);
    const sourceQueue = source.queues.find(queue => queue.printerId === sourceId)!;
    const targetQueue = source.queues.find(queue => queue.printerId === targetId)!;
    sourceQueue.jobs = [{ ...job("selected"), startAt: base + 3_600_000 }, { ...job("successor", 60), startAt: base + 8 * 3_600_000 }];
    sourceQueue.currentJobId = "selected";
    targetQueue.jobs = [{ ...job("existing", 30), startAt: base + 3_600_000 }];
    const before = JSON.stringify(source);
    const moved = moveJob(source, "selected", targetId, 1);
    const nextSource = moved.queues.find(queue => queue.printerId === sourceId)!;
    const nextTarget = moved.queues.find(queue => queue.printerId === targetId)!;
    expect(isPrintSchedule(moved)).toBe(true);
    expect(nextSource.currentJobId).toBeNull();
    expect(nextTarget.currentJobId).toBe("selected");
    expect(nextSource.jobs.map(item => item.id)).toEqual(["successor"]);
    expect(nextTarget.jobs.map(item => item.id)).toEqual(["existing", "selected"]);
    expect(calculateQueue(nextTarget).map(item => item.startAt)).toEqual([base + 3_600_000, base + 3_600_000]);
    expect(calculateQueue(nextSource)[0].startAt).toBe(base + 8 * 3_600_000);
    expect(nextTarget.lastStartAt).toBe(base + 3_600_000);
    expect(JSON.stringify(source)).toBe(before);
  });
});
