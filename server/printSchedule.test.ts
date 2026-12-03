import { describe, expect, it } from "vitest";
import { calculateQueue, createSchedule, defaultStartAtForNewJob, formatDuration, formatDurationInput, formatElapsedDuration, formatRemainingTime, getQueueProgress, HOUR_MS, isPrintSchedule, migratePrintSchedule, moveJob, parseDuration, selectCurrentPrint, toLocalDateTime, type PrintJob } from "../shared/printSchedule";

const job = (id: string, durationMinutes: number): PrintJob => ({ id, productName: `Produto ${id}`, durationMinutes, notes: "PLA rosa" });
const base = Date.UTC(2026, 10, 23, 11);

function fixture() {
  const schedule = createSchedule(base);
  schedule.queues[0].jobs = [
    { ...job("first", 1680), startAt: base },
    { ...job("second", 150), startAt: base + 36 * HOUR_MS },
    { ...job("third", 60), startAt: base + 40 * HOUR_MS },
  ];
  schedule.queues.find(queue => queue.printerId === "p1s")!.jobs = [{ ...job("other", 30), startAt: base + 2 * HOUR_MS }];
  return schedule;
}

function legacyFixture() {
  const schedule = fixture();
  return {
    ...schedule,
    queues: schedule.queues.filter(queue => queue.printerId !== "a1-rosa").map(({ lastStartAt: _lastStartAt, ...queue }) => ({
      ...queue,
      jobs: queue.jobs.map(({ startAt: _startAt, ...legacyJob }) => legacyJob),
    })),
  };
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
    for (let minutes = 1; minutes <= 10_000; minutes += 1) expect(parseDuration(formatDurationInput(minutes))).toBe(minutes);
    const boundaryValues = [1, 59, 60, 61, 1439, 1440, 1441, 9999, 10_000, 999_999, 5_255_999, 5_256_000];
    for (const minutes of boundaryValues) expect(parseDuration(formatDurationInput(minutes))).toBe(minutes);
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

describe("independent print schedules", () => {
  it("uses every print's own start and calculates its end from only its duration", () => {
    const results = calculateQueue(fixture().queues[0]);
    expect(results.map(result => result.order)).toEqual([1, 2, 3]);
    expect(results.map(result => result.startAt)).toEqual([base, base + 36 * HOUR_MS, base + 40 * HOUR_MS]);
    expect(results.map(result => result.endAt)).toEqual([base + 28 * HOUR_MS, base + 38.5 * HOUR_MS, base + 41 * HOUR_MS]);
  });

  it("changing one duration affects only that print's end, not any other start", () => {
    const queue = fixture().queues[0];
    const starts = calculateQueue(queue).map(result => result.startAt);
    queue.jobs[0].durationMinutes = 60;
    const changed = calculateQueue(queue);
    expect(changed[0].endAt).toBe(base + HOUR_MS);
    expect(changed.map(result => result.startAt)).toEqual(starts);
    expect(changed[1].endAt).toBe(base + 38.5 * HOUR_MS);
  });

  it("uses the current rounded-up minute, or a remembered future start for that printer", () => {
    const queue = fixture().queues[0];
    const now = base + 61_234;
    expect(defaultStartAtForNewJob({}, now)).toBe(base + 2 * 60_000);
    expect(defaultStartAtForNewJob({ lastStartAt: base + 3 * HOUR_MS }, now)).toBe(base + 3 * HOUR_MS);
    expect(defaultStartAtForNewJob({ lastStartAt: base }, now)).toBe(base + 2 * 60_000);
    expect(defaultStartAtForNewJob(queue, base + 60 * HOUR_MS)).toBe(base + 60 * HOUR_MS);
  });

  it("retains the legacy chained fallback only when old jobs have no individual timestamp", () => {
    const queue = { ...fixture().queues[0], jobs: fixture().queues[0].jobs.map(({ startAt: _startAt, ...oldJob }) => oldJob) };
    const results = calculateQueue(queue);
    expect(results[0].startAt).toBe(base);
    expect(results[1].startAt).toBe(results[0].endAt);
    expect(results[2].startAt).toBe(results[1].endAt);
  });

  it("does not let the legacy queue anchor change explicit individual start times", () => {
    const queue = fixture().queues[0];
    const original = calculateQueue(queue).map(result => result.startAt);
    queue.startAt += HOUR_MS;
    expect(calculateQueue(queue).map(result => result.startAt)).toEqual(original);
  });

  it("reorders jobs without changing their registered timestamps", () => {
    const original = calculateQueue(fixture().queues[0]);
    const moved = moveJob(fixture(), "third", "a1", 0);
    expect(moved.queues[0].jobs.map(item => item.id)).toEqual(["third", "first", "second"]);
    expect(calculateQueue(moved.queues[0]).map(({ id, startAt }) => [id, startAt])).toEqual([
      ["third", original[2].startAt], ["first", original[0].startAt], ["second", original[1].startAt],
    ]);
    expect(moveJob(moved, "third", "a1", 2).queues[0].jobs.map(item => item.id)).toEqual(["first", "second", "third"]);
  });

  it("transfers jobs across printers without recalculating either queue's print times", () => {
    const initial = fixture();
    const sourceTimes = calculateQueue(initial.queues[0]).map(({ id, startAt }) => [id, startAt]);
    const targetTimes = calculateQueue(initial.queues.find(queue => queue.printerId === "p1s")!).map(({ id, startAt }) => [id, startAt]);
    const moved = moveJob(initial, "first", "p1s", 1);
    const source = moved.queues[0];
    const target = moved.queues.find(queue => queue.printerId === "p1s")!;
    expect(source.jobs.map(item => item.id)).toEqual(["second", "third"]);
    expect(target.jobs.map(item => item.id)).toEqual(["other", "first"]);
    expect(calculateQueue(source).map(({ id, startAt }) => [id, startAt])).toEqual(sourceTimes.slice(1));
    expect(calculateQueue(target).map(({ id, startAt }) => [id, startAt])).toEqual([targetTimes[0], ["first", base]]);
    expect(target.lastStartAt).toBe(base);
  });

  it("automatically selects the job whose individual interval contains now", () => {
    const queue = fixture().queues[0];
    const scheduled = calculateQueue(queue);
    expect(selectCurrentPrint(queue, scheduled, base - 1)).toBeNull();
    expect(selectCurrentPrint(queue, scheduled, base)?.id).toBe("first");
    expect(selectCurrentPrint(queue, scheduled, scheduled[0].endAt - 1)?.id).toBe("first");
    expect(selectCurrentPrint(queue, scheduled, scheduled[0].endAt + 1)).toBeNull();
    expect(selectCurrentPrint(queue, scheduled, scheduled[1].startAt)?.id).toBe("second");
    expect(selectCurrentPrint(queue, scheduled, scheduled[2].endAt)).toBeNull();
  });

  it("allows a manual current selection and an explicit none to override automatic detection", () => {
    const queue = fixture().queues[0];
    const scheduled = calculateQueue(queue);
    expect(selectCurrentPrint({ currentJobId: "third" }, scheduled, base)?.id).toBe("third");
    expect(selectCurrentPrint({ currentJobId: null }, scheduled, base)).toBeNull();
    expect(selectCurrentPrint({}, scheduled, base)?.id).toBe("first");
  });

  it("keeps a scheduled in-progress print active when it is manually unmarked", () => {
    const queue = { ...fixture().queues[0], jobs: [{ ...job("active", 120), startAt: base }], currentJobId: null };
    const progress = getQueueProgress(queue, calculateQueue(queue), base + 30 * 60_000);
    expect(progress.currentPrint).toBeNull();
    expect(progress.unmarkedCurrentPrint?.id).toBe("active");
    expect(progress.progressPercent).toBe(25);
    expect(progress.countdownLabel).toContain("Atual desmarcada");
    expect(progress.queueState).toBe("active");
    expect(progress.queueComplete).toBe(false);
    expect(progress.lastCompletedPrint).toBeNull();
  });

  it("selects only prints whose end time has passed and finishes only after every print ends", () => {
    const queue = { ...fixture().queues[0], jobs: [
      { ...job("done", 60), startAt: base },
      { ...job("active", 120), startAt: base + 90 * 60_000 },
    ], currentJobId: null };
    const scheduled = calculateQueue(queue);
    const progress = getQueueProgress(queue, scheduled, base + 120 * 60_000);
    expect(progress.lastCompletedPrint?.id).toBe("done");
    expect(progress.unmarkedCurrentPrint?.id).toBe("active");
    expect(progress.queueComplete).toBe(false);
    expect(progress.queueState).toBe("active");

    const finished = getQueueProgress(queue, scheduled, scheduled[1].endAt);
    expect(finished.queueComplete).toBe(true);
    expect(finished.queueState).toBe("finished");
    expect(finished.lastCompletedPrint?.id).toBe("active");
  });

  it("reports a future print as upcoming and an empty queue as empty", () => {
    const queue = { ...fixture().queues[0], jobs: [{ ...job("future", 30), startAt: base + HOUR_MS }], currentJobId: null };
    const upcoming = getQueueProgress(queue, calculateQueue(queue), base);
    expect(upcoming.nextPrint?.id).toBe("future");
    expect(upcoming.queueState).toBe("upcoming");
    expect(upcoming.queueComplete).toBe(false);

    const emptyQueue = { ...queue, jobs: [] };
    const empty = getQueueProgress(emptyQueue, [], base);
    expect(empty.queueState).toBe("empty");
    expect(empty.queueComplete).toBe(false);
  });

  it("does not mark a manually selected, overdue print as completed", () => {
    const queue = { ...fixture().queues[0], jobs: [{ ...job("manual-overdue", 60), startAt: base }], currentJobId: "manual-overdue" };
    const scheduled = calculateQueue(queue);
    const selected = getQueueProgress(queue, scheduled, base + 90 * 60_000);
    expect(selected.currentPrint?.id).toBe("manual-overdue");
    expect(selected.countdownLabel).toBe("Previsão ultrapassada");
    expect(selected.queueComplete).toBe(false);
    expect(selected.queueState).toBe("active");

    const automatic = getQueueProgress({ currentJobId: undefined }, scheduled, base + 90 * 60_000);
    expect(automatic.queueComplete).toBe(true);
    expect(automatic.queueState).toBe("finished");
  });

  it("moves a manually selected current job with it to another printer", () => {
    const schedule = fixture();
    schedule.queues[0].currentJobId = "first";
    const moved = moveJob(schedule, "first", "p1s", 1);
    expect(moved.queues[0].currentJobId).toBeNull();
    expect(moved.queues.find(queue => queue.printerId === "p1s")?.currentJobId).toBe("first");
  });

  it("removing a print does not shift the remaining prints' starts", () => {
    const schedule = fixture();
    const thirdStart = calculateQueue(schedule.queues[0])[2].startAt;
    schedule.queues[0].jobs.splice(1, 1);
    const results = calculateQueue(schedule.queues[0]);
    expect(results[1].startAt).toBe(thirdStart);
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
    expect(schedule.queues.every(queue => queue.startAt === base && queue.lastStartAt === base && queue.jobs.length === 0)).toBe(true);
  });

  it("accepts valid backups and preserves individual timestamps and notes", () => {
    const parsed = JSON.parse(JSON.stringify(fixture()));
    expect(isPrintSchedule(parsed)).toBe(true);
    expect(parsed.queues[0].jobs[0].notes).toBe("PLA rosa");
    expect(parsed.queues[0].jobs.map((item: PrintJob) => item.startAt)).toEqual([base, base + 36 * HOUR_MS, base + 40 * HOUR_MS]);
  });

  it("rejects invalid backups", () => {
    expect(isPrintSchedule(null)).toBe(false);
    expect(isPrintSchedule({ version: 1, queues: [] })).toBe(false);
    const negative = fixture(); negative.queues[0].jobs[0].durationMinutes = -30;
    expect(isPrintSchedule(negative)).toBe(false);
    const invalidStart = fixture(); invalidStart.queues[0].jobs[0].startAt = -1;
    expect(isPrintSchedule(invalidStart)).toBe(false);
    const duplicates = fixture(); duplicates.queues.find(queue => queue.printerId === "p1s")!.jobs[0].id = "first";
    expect(isPrintSchedule(duplicates)).toBe(false);
    const duplicatePrinters = fixture(); duplicatePrinters.queues[1].printerId = "a1";
    expect(isPrintSchedule(duplicatePrinters)).toBe(false);
  });

  it("migrates old two-printer jobs to their previous chained timestamps without loss", () => {
    const legacy = JSON.parse(JSON.stringify(legacyFixture()));
    expect(isPrintSchedule(legacy)).toBe(false);
    const migrated = migratePrintSchedule(legacy)!;
    expect(isPrintSchedule(migrated)).toBe(true);
    expect(migrated.queues.map(queue => [queue.printerId, queue.name])).toEqual([
      ["a1", "A1-Falcão"], ["a1-rosa", "A1-Rosa"], ["p1s", "P1S"],
    ]);
    for (const printerId of ["a1", "p1s"] as const) {
      const oldQueue = legacy.queues.find((queue: { printerId: string }) => queue.printerId === printerId)!;
      const next = migrated.queues.find(queue => queue.printerId === printerId)!;
      expect(next.jobs.map(({ id, productName, durationMinutes, notes }) => ({ id, productName, durationMinutes, notes }))).toEqual(oldQueue.jobs);
      expect(calculateQueue(next)).toEqual(calculateQueue(oldQueue));
      expect(next.jobs.every(item => item.startAt != null)).toBe(true);
      expect(next.lastStartAt).toBe(calculateQueue(oldQueue).at(-1)?.startAt);
    }
    expect(migrated.queues[1].jobs).toEqual([]);
    expect(migrated.queues[1].startAt).toBe(legacy.queues.find((queue: { printerId: string }) => queue.printerId === "a1")?.startAt);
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
