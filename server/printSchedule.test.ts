import { describe, expect, it } from "vitest";
import { anchorQueueToJobStart, calculateQueue, createSchedule, formatDuration, formatDurationInput, formatElapsedDuration, formatRemainingTime, HOUR_MS, isPrintSchedule, migratePrintSchedule, moveJob, parseDuration, selectCurrentPrint, startAtForPosition, toLocalDateTime, type PrintJob } from "../shared/printSchedule";

const job = (id: string, durationMinutes: number): PrintJob => ({ id, productName: `Produto ${id}`, durationMinutes, notes: "PLA rosa" });
const base = Date.UTC(2026, 10, 23, 11);

function fixture() {
  const schedule = createSchedule(base);
  schedule.queues[0].jobs = [job("first", 1680), job("second", 150), job("third", 60)];
  schedule.queues.find(queue => queue.printerId === "p1s")!.jobs = [job("other", 30)];
  return schedule;
}

function legacyFixture() {
  const schedule = fixture();
  return { ...schedule, queues: schedule.queues.filter(queue => queue.printerId !== "a1-rosa") };
}

describe("print schedule duration", () => {
  it.each([["28", 1680], ["28h", 1680], ["28 horas", 1680], ["1d 4h", 1680], ["1 dia e 4 horas", 1680], ["2,5", 150], ["2h 30min", 150], ["90 minutos", 90], ["0.5h", 30], ["2 dias 4 horas e 10 minutos", 3130]])("parses %s as elapsed minutes", (text, expected) => expect(parseDuration(String(text))).toBe(expected));
  it.each([["12:45", 765], ["00:38", 38], ["0:38", 38], ["28:00", 1680], ["125:05", 7505], ["  12:45  ", 765]])("parses elapsed clock %s as minutes", (text, expected) => expect(parseDuration(String(text))).toBe(expected));
  it.each(["", "0", "-2", "NaN", "28h texto", "0.00001", "1e3", "99999999", "--5h", "00:00", "-1:30", "1:60", "1:5", "01:5", "1:5:30", "1:30:00", ":30", "1:", "1 :30", "1: 30"])("rejects invalid duration %s", text => expect(parseDuration(text)).toBeNull());
  it("accepts the exact upper limit in HH:MM and rejects its successor", () => {
    expect(parseDuration("87600:00")).toBe(5_256_000);
    expect(parseDuration("87600:01")).toBeNull();
  });
  it("formats the requested 28-hour example", () => {
    expect(formatDuration(1680)).toBe("1 dia e 4 horas");
    expect(formatDuration(1680, true)).toBe("1d 4h");
    expect(formatDuration(150)).toBe("2 horas e 30 minutos");
    expect(formatDuration(0, true)).toBe("0min");
  });
  it("formats canonical input with total hours and two-digit minutes", () => {
    expect(formatDurationInput(38)).toBe("00:38");
    expect(formatDurationInput(765)).toBe("12:45");
    expect(formatDurationInput(1680)).toBe("28:00");
    expect(formatDurationInput(7505)).toBe("125:05");
    expect(formatDurationInput(0)).toBe("00:00");
    expect(formatDurationInput(5_256_000)).toBe("87600:00");
  });
  it("round-trips normalized durations across the minute range and deterministic samples", () => {
    for (let minutes = 1; minutes <= 10_000; minutes += 1) {
      expect(parseDuration(formatDurationInput(minutes))).toBe(minutes);
    }
    const boundaryValues = [1, 59, 60, 61, 1439, 1440, 1441, 9999, 10_000, 999_999, 5_255_999, 5_256_000];
    for (const minutes of boundaryValues) {
      expect(parseDuration(formatDurationInput(minutes))).toBe(minutes);
    }
    let seed = 0x5eed1234;
    for (let index = 0; index < 128; index += 1) {
      seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
      const minutes = (seed % 5_256_000) + 1;
      expect(parseDuration(formatDurationInput(minutes))).toBe(minutes);
    }
  });
  it("formats elapsed time using continuous hours rather than days", () => {
    expect(formatElapsedDuration(0)).toBe("0 min");
    expect(formatElapsedDuration(38)).toBe("38 min");
    expect(formatElapsedDuration(765)).toBe("12 h 45 min");
    expect(formatElapsedDuration(1440)).toBe("24 h");
    expect(formatElapsedDuration(1680)).toBe("28 h");
    expect(formatElapsedDuration(5_256_000)).toBe("87600 h");
  });
  it.each([[3_600_000, "1 h 0 min 0 s"], [3_661_000, "1 h 1 min 1 s"], [61_000, "1 min 1 s"], [1, "1 s"], [0, "0 s"], [-1000, "0 s"], [Number.NaN, "0 s"]])("formats a remaining time of %s ms", (ms, expected) => expect(formatRemainingTime(Number(ms))).toBe(expected));
});

describe("print schedule chaining", () => {
  it("crosses midnight with uninterrupted elapsed hours", () => {
    const results = calculateQueue(fixture().queues[0]);
    expect(results[0].startAt).toBe(base);
    expect(results[0].endAt).toBe(base + 28 * 3_600_000);
    expect(results[1].startAt).toBe(results[0].endAt);
    expect(results[2].startAt).toBe(results[1].endAt);
    expect(results.map(result => result.order)).toEqual([1, 2, 3]);
  });
  it("crosses weekends, month and year boundaries", () => {
    const schedule = fixture();
    schedule.queues[0].startAt = Date.UTC(2026, 11, 31, 23);
    expect(new Date(calculateQueue(schedule.queues[0])[0].endAt).toISOString()).toBe("2027-01-02T03:00:00.000Z");
  });
  it("recalculates all successors when duration changes", () => {
    const schedule = fixture();
    schedule.queues[0].jobs[0].durationMinutes = 60;
    expect(calculateQueue(schedule.queues[0])[1].startAt).toBe(base + 3_600_000);
  });
  it("changing base shifts the entire queue without affecting another printer", () => {
    const schedule = fixture();
    schedule.queues[0].startAt += 3_600_000;
    expect(calculateQueue(schedule.queues[0])[0].startAt).toBe(base + 3_600_000);
    expect(calculateQueue(schedule.queues.find(queue => queue.printerId === "p1s")!)[0].startAt).toBe(base);
  });
  it("provides the current chained start for each insertion position", () => {
    const queue = fixture().queues[0];
    expect(startAtForPosition(queue, 0)).toBe(base);
    expect(startAtForPosition(queue, 1)).toBe(base + 1680 * 60_000);
    expect(startAtForPosition(queue, 3)).toBe(base + (1680 + 150 + 60) * 60_000);
  });
  it("anchors a queue to an edited row start while preserving continuous chained jobs", () => {
    const queue = fixture().queues[0];
    const requestedStart = base + 5 * HOUR_MS;
    const nextQueue = { ...queue, startAt: anchorQueueToJobStart(queue, 1, requestedStart)! };
    const scheduled = calculateQueue(nextQueue);
    expect(scheduled[1].startAt).toBe(requestedStart);
    expect(scheduled[0].startAt + queue.jobs[0].durationMinutes * 60_000).toBe(scheduled[1].startAt);
    expect(scheduled[1].endAt).toBe(scheduled[2].startAt);
  });
  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, 1680 * 60_000 - 1])(
    "rejects an invalid queue anchor %s",
    requestedStart => expect(anchorQueueToJobStart(fixture().queues[0], 1, requestedStart)).toBeNull()
  );
  it("reorders up and down and automatically chains the new order", () => {
    const moved = moveJob(fixture(), "third", "a1", 0);
    expect(moved.queues[0].jobs.map(item => item.id)).toEqual(["third", "first", "second"]);
    expect(calculateQueue(moved.queues[0])[1].startAt).toBe(base + 3_600_000);
    expect(moveJob(moved, "third", "a1", 2).queues[0].jobs.map(item => item.id)).toEqual(["first", "second", "third"]);
  });
  it("transfers jobs across printers and recalculates both queues", () => {
    const schedule = moveJob(fixture(), "first", "p1s", 1);
    expect(schedule.queues[0].jobs.map(item => item.id)).toEqual(["second", "third"]);
    expect(schedule.queues.find(queue => queue.printerId === "p1s")?.jobs.map(item => item.id)).toEqual(["other", "first"]);
    expect(calculateQueue(schedule.queues[0])[1].startAt).toBe(base + 150 * 60_000);
    expect(calculateQueue(schedule.queues.find(queue => queue.printerId === "p1s")!)[1].startAt).toBe(base + 30 * 60_000);
  });
  it("automatically selects the job whose scheduled interval contains now", () => {
    const queue = fixture().queues[0];
    const scheduled = calculateQueue(queue);
    expect(selectCurrentPrint(queue, scheduled, base - 1)).toBeNull();
    expect(selectCurrentPrint(queue, scheduled, base)?.id).toBe("first");
    expect(selectCurrentPrint(queue, scheduled, scheduled[0].endAt - 1)?.id).toBe("first");
    expect(selectCurrentPrint(queue, scheduled, scheduled[0].endAt)?.id).toBe("second");
    expect(selectCurrentPrint(queue, scheduled, scheduled[2].endAt)).toBeNull();
  });
  it("allows a manual current selection and an explicit none to override automatic detection", () => {
    const queue = fixture().queues[0];
    const scheduled = calculateQueue(queue);
    expect(selectCurrentPrint({ currentJobId: "third" }, scheduled, base)?.id).toBe("third");
    expect(selectCurrentPrint({ currentJobId: null }, scheduled, base)).toBeNull();
    expect(selectCurrentPrint({}, scheduled, base)?.id).toBe("first");
  });
  it("moves a manually selected current job with it to another printer", () => {
    const schedule = fixture();
    schedule.queues[0].currentJobId = "first";
    const moved = moveJob(schedule, "first", "p1s", 1);
    expect(moved.queues[0].currentJobId).toBeNull();
    expect(moved.queues.find(queue => queue.printerId === "p1s")?.currentJobId).toBe("first");
  });
  it("removal closes gaps", () => {
    const schedule = fixture();
    schedule.queues[0].jobs.splice(1, 1);
    const results = calculateQueue(schedule.queues[0]);
    expect(results[1].startAt).toBe(results[0].endAt);
    expect(results[1].order).toBe(2);
  });
  it("does not mutate its source and ignores unknown jobs and printers", () => {
    const schedule = fixture();
    const before = JSON.stringify(schedule);
    moveJob(schedule, "first", "a1", 999);
    expect(JSON.stringify(schedule)).toBe(before);
    expect(moveJob(schedule, "missing", "a1", 0)).toBe(schedule);
    expect(moveJob(schedule, "first", "missing", 0)).toBe(schedule);
  });
  it("handles empty queues", () => expect(calculateQueue(createSchedule(base).queues[0])).toEqual([]));
});

describe("print schedule persistence", () => {
  it("creates the three named queues in stable order with independent empty work lists", () => {
    const schedule = createSchedule(base);
    expect(schedule.queues.map(queue => [queue.printerId, queue.name])).toEqual([
      ["a1", "A1-Falcão"], ["a1-rosa", "A1-Rosa"], ["p1s", "P1S"],
    ]);
    expect(schedule.queues.every(queue => queue.startAt === base && queue.jobs.length === 0)).toBe(true);
  });

  it("accepts valid backups and preserves timestamps and notes", () => {
    const parsed = JSON.parse(JSON.stringify(fixture()));
    expect(isPrintSchedule(parsed)).toBe(true);
    expect(parsed.queues[0].jobs[0].notes).toBe("PLA rosa");
    expect(parsed.queues[0].startAt).toBe(base);
  });
  it("rejects invalid backups", () => {
    expect(isPrintSchedule(null)).toBe(false);
    expect(isPrintSchedule({ version: 1, queues: [] })).toBe(false);
    const negative = fixture(); negative.queues[0].jobs[0].durationMinutes = -30;
    expect(isPrintSchedule(negative)).toBe(false);
    const duplicates = fixture(); duplicates.queues.find(queue => queue.printerId === "p1s")!.jobs[0].id = "first";
    expect(isPrintSchedule(duplicates)).toBe(false);
    const duplicatePrinters = fixture(); duplicatePrinters.queues[1].printerId = "a1";
    expect(isPrintSchedule(duplicatePrinters)).toBe(false);
  });
  it("migrates two-queue schedules and backups without moving or duplicating existing jobs", () => {
    const legacy = JSON.parse(JSON.stringify(legacyFixture()));
    expect(isPrintSchedule(legacy)).toBe(false);
    const migrated = migratePrintSchedule(legacy)!;
    expect(isPrintSchedule(migrated)).toBe(true);
    expect(migrated.queues.map(queue => [queue.printerId, queue.name])).toEqual([
      ["a1", "A1-Falcão"], ["a1-rosa", "A1-Rosa"], ["p1s", "P1S"],
    ]);
    expect(migrated.queues[0].jobs).toEqual(legacy.queues[0].jobs);
    expect(migrated.queues[1].jobs).toEqual([]);
    expect(migrated.queues[1].startAt).toBe(legacy.queues.find((queue: { printerId: string }) => queue.printerId === "a1")?.startAt);
    expect(migrated.queues[2].jobs).toEqual(legacy.queues.find((queue: { printerId: string }) => queue.printerId === "p1s")?.jobs);
  });

  it("preserves manual current selections through migration and validates current, none, and orphan references", () => {
    const selectedLegacy = legacyFixture(); selectedLegacy.queues[0].currentJobId = "second";
    const migratedSelected = migratePrintSchedule(JSON.parse(JSON.stringify(selectedLegacy)))!;
    expect(isPrintSchedule(migratedSelected)).toBe(true);
    expect(migratedSelected.queues[0].currentJobId).toBe("second");
    const selected = fixture(); selected.queues[2].currentJobId = "other";
    expect(isPrintSchedule(JSON.parse(JSON.stringify(selected)))).toBe(true);
    const none = fixture(); none.queues[2].currentJobId = null;
    expect(isPrintSchedule(JSON.parse(JSON.stringify(none)))).toBe(true);
    const orphan = JSON.parse(JSON.stringify(fixture())); orphan.queues[0].currentJobId = "missing";
    expect(isPrintSchedule(orphan)).toBe(false);
    const invalidType = JSON.parse(JSON.stringify(fixture())); invalidType.queues[0].currentJobId = 2;
    expect(isPrintSchedule(invalidType)).toBe(false);
    expect(migratePrintSchedule({ version: 1, queues: [] })).toBeNull();
  });
  it("converts UTC timestamps to a reversible local datetime input", () => {
    expect(new Date(toLocalDateTime(base)).getTime()).toBe(base);
  });
});
