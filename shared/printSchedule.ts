export const HOUR_MS = 3_600_000;
export const SCHEDULE_STORAGE_KEY = "fr3d-print-schedule-v1";

export type PrinterId = "a1" | "a1-rosa" | "p1s";
/** startAt is optional only for backward-compatible version-1 backups; migration fills it in. */
export type PrintJob = { id: string; productName: string; durationMinutes: number; notes: string; startAt?: number };
/** startAt is retained as the legacy fallback anchor; lastStartAt remembers the most recently registered start. */
export type PrinterQueue = { printerId: PrinterId; name: string; startAt: number; lastStartAt?: number; jobs: PrintJob[]; currentJobId?: string | null };
export type PrintSchedule = { version: 1; queues: PrinterQueue[] };
export type ScheduledPrintJob = PrintJob & { order: number; startAt: number; endAt: number };

/** Durations are elapsed minutes: nights, weekends and date boundaries do not interrupt a job. */
export function parseDuration(value: string): number | null {
  const text = value.trim().toLowerCase().replace(/,/g, ".").replace(/\be\b/g, " ").replace(/\s+/g, " ");
  if (!text) return null;
  let minutes = 0;
  const elapsedClock = /^(\d+):(\d{2})$/.exec(text);
  if (elapsedClock) {
    const hours = Number(elapsedClock[1]);
    const minutePart = Number(elapsedClock[2]);
    if (minutePart > 59) return null;
    minutes = hours * 60 + minutePart;
  } else if (/^\d+(?:\.\d+)?$/.test(text)) minutes = Number(text) * 60;
  else {
    const tokens = Array.from(text.matchAll(/(\d+(?:\.\d+)?)\s*(dias?|days?|d|horas?|hours?|h|minutos?|minutes?|min|m)\b/g));
    const rest = text.replace(/(\d+(?:\.\d+)?)\s*(dias?|days?|d|horas?|hours?|h|minutos?|minutes?|min|m)\b/g, "").trim();
    if (!tokens.length || rest) return null;
    minutes = tokens.reduce((sum, match) => sum + Number(match[1]) * (match[2].startsWith("d") ? 1440 : match[2].startsWith("h") ? 60 : 1), 0);
  }
  const rounded = Math.round(minutes);
  return Number.isFinite(rounded) && rounded > 0 && rounded <= 5_256_000 ? rounded : null;
}

/** Formats elapsed minutes as total hours and minutes for the duration input (not a time of day). */
export function formatDurationInput(minutes: number): string {
  const value = Math.max(0, Math.round(minutes));
  const hours = Math.floor(value / 60);
  const remainder = value % 60;
  return `${String(hours).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

/** Formats elapsed time without converting total hours into days. */
export function formatElapsedDuration(minutes: number): string {
  const value = Math.max(0, Math.round(minutes));
  const hours = Math.floor(value / 60);
  const remainder = value % 60;
  if (hours && remainder) return `${hours} h ${remainder} min`;
  if (hours) return `${hours} h`;
  return `${remainder} min`;
}

export function formatDuration(minutes: number, abbreviated = false): string {
  const value = Math.max(0, Math.round(minutes));
  const days = Math.floor(value / 1440);
  const hours = Math.floor((value % 1440) / 60);
  const remainder = value % 60;
  const parts: string[] = [];
  if (days) parts.push(abbreviated ? `${days}d` : `${days} ${days === 1 ? "dia" : "dias"}`);
  if (hours) parts.push(abbreviated ? `${hours}h` : `${hours} ${hours === 1 ? "hora" : "horas"}`);
  if (remainder || !parts.length) parts.push(abbreviated ? `${remainder}min` : `${remainder} ${remainder === 1 ? "minuto" : "minutos"}`);
  return parts.join(abbreviated ? " " : " e ");
}

/** Calculates each print independently; only un-migrated legacy jobs use the previous chained fallback. */
export function calculateQueue(queue: PrinterQueue): ScheduledPrintJob[] {
  let legacyCursor = queue.startAt;
  return queue.jobs.map((job, index) => {
    const startAt = job.startAt ?? legacyCursor;
    const endAt = startAt + job.durationMinutes * 60_000;
    legacyCursor = endAt;
    return { ...job, order: index + 1, startAt, endAt };
  });
}

/** New prints use the current rounded-up minute, or retain a previously registered future start for this printer. */
export function defaultStartAtForNewJob(queue: Pick<PrinterQueue, "lastStartAt">, now = Date.now()): number {
  const currentMinute = Math.ceil(now / 60_000) * 60_000;
  return queue.lastStartAt != null && queue.lastStartAt > currentMinute ? queue.lastStartAt : currentMinute;
}

/** Uses a per-queue manual selection when present; otherwise detects the scheduled job running now. */
export function selectCurrentPrint(queue: Pick<PrinterQueue, "currentJobId">, scheduled: ScheduledPrintJob[], now = Date.now()): ScheduledPrintJob | null {
  if (queue.currentJobId !== undefined) {
    return queue.currentJobId === null ? null : scheduled.find(job => job.id === queue.currentJobId) ?? null;
  }
  return scheduled.find(job => now >= job.startAt && now < job.endAt) ?? null;
}

/** Formats a nonnegative millisecond interval for a live remaining-time display. */
export function formatRemainingTime(remainingMilliseconds: number): string {
  const totalSeconds = Number.isFinite(remainingMilliseconds) ? Math.max(0, Math.ceil(remainingMilliseconds / 1000)) : 0;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours) return `${hours} h ${minutes} min ${seconds} s`;
  if (minutes) return `${minutes} min ${seconds} s`;
  return `${seconds} s`;
}

export type PrintQueueState = "active" | "upcoming" | "finished" | "empty";

/** Computes display progress without treating a manually unselected live interval as a completed print. */
export function getQueueProgress(queue: Pick<PrinterQueue, "currentJobId">, scheduled: ScheduledPrintJob[], now = Date.now()) {
  const currentPrint = selectCurrentPrint(queue, scheduled, now);
  const scheduledCurrentPrint = queue.currentJobId === null ? selectCurrentPrint({}, scheduled, now) : null;
  const progressPrint = currentPrint ?? scheduledCurrentPrint;
  const nextPrint = progressPrint ? null : scheduled.filter(job => job.startAt > now).sort((first, second) => first.startAt - second.startAt)[0] ?? null;
  const lastCompletedPrint = scheduled.reduce<ScheduledPrintJob | null>((latest, job) => job.endAt <= now && (!latest || job.endAt > latest.endAt) ? job : latest, null);
  const queueComplete = scheduled.length > 0 && !currentPrint && scheduled.every(job => job.endAt <= now);
  const currentRemainingMs = progressPrint ? progressPrint.endAt - now : null;
  const progressPercent = progressPrint ? Math.max(0, Math.min(100, ((now - progressPrint.startAt) / (progressPrint.endAt - progressPrint.startAt)) * 100)) : 0;
  const countdownLabel = currentPrint
    ? currentRemainingMs! > 0 ? `Faltam ${formatRemainingTime(currentRemainingMs!)}` : "Previsão ultrapassada"
    : scheduledCurrentPrint ? `Atual desmarcada · faltam ${formatRemainingTime(currentRemainingMs!)}`
      : nextPrint ? `Começa em ${formatRemainingTime(nextPrint.startAt - now)}`
        : queueComplete ? "Fila finalizada" : scheduled.length ? "Aguardando início" : "Sem impressões planejadas";
  const queueState: PrintQueueState = progressPrint ? "active" : nextPrint ? "upcoming" : queueComplete ? "finished" : scheduled.length ? "upcoming" : "empty";
  return { currentPrint, unmarkedCurrentPrint: scheduledCurrentPrint, nextPrint, currentRemainingMs, progressPercent, countdownLabel, queueState, lastCompletedPrint, queueComplete };
}

export function moveJob(schedule: PrintSchedule, jobId: string, targetPrinterId: string, position: number): PrintSchedule {
  const source = schedule.queues.find(queue => queue.jobs.some(item => item.id === jobId));
  const job = source?.jobs.find(item => item.id === jobId);
  if (!job || !schedule.queues.some(queue => queue.printerId === targetPrinterId)) return schedule;
  return { ...schedule, queues: schedule.queues.map(queue => {
    const jobs = queue.jobs.filter(item => item.id !== jobId);
    if (queue.printerId === targetPrinterId) jobs.splice(Math.max(0, Math.min(jobs.length, Math.floor(position))), 0, job);
    const transferredIn = queue.printerId === targetPrinterId && source?.printerId !== targetPrinterId;
    const rememberMovedStart = transferredIn ? { lastStartAt: job.startAt ?? queue.lastStartAt ?? queue.startAt } : {};
    if (source?.currentJobId === jobId && queue.printerId === source.printerId && queue.printerId !== targetPrinterId) return { ...queue, jobs, currentJobId: null };
    if (source?.currentJobId === jobId && queue.printerId === targetPrinterId) return { ...queue, jobs, currentJobId: jobId, ...rememberMovedStart };
    return { ...queue, jobs, ...rememberMovedStart };
  }) };
}

export function createSchedule(now = Date.now()): PrintSchedule {
  const startAt = Math.ceil(now / 60_000) * 60_000;
  return { version: 1, queues: [
    { printerId: "a1", name: "A1-Falcão", startAt, lastStartAt: startAt, jobs: [] },
    { printerId: "a1-rosa", name: "A1-Rosa", startAt, lastStartAt: startAt, jobs: [] },
    { printerId: "p1s", name: "P1S", startAt, lastStartAt: startAt, jobs: [] },
  ] };
}

type ScheduleShape = { version: 1; queues: PrinterQueue[] };
const CURRENT_PRINTER_IDS: readonly PrinterId[] = ["a1", "a1-rosa", "p1s"];
const LEGACY_PRINTER_IDS: readonly PrinterId[] = ["a1", "p1s"];
const PRINTER_NAMES: Record<PrinterId, string> = { a1: "A1-Falcão", "a1-rosa": "A1-Rosa", p1s: "P1S" };
const MAX_SCHEDULE_TIMESTAMP = 8_000_000_000_000_000;

function isValidScheduleTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_SCHEDULE_TIMESTAMP;
}

function normalizeQueueJobStarts(queue: PrinterQueue): PrinterQueue {
  let legacyCursor = queue.startAt;
  const jobs = queue.jobs.map(job => {
    const startAt = job.startAt ?? legacyCursor;
    legacyCursor = startAt + job.durationMinutes * 60_000;
    return job.startAt === startAt ? job : { ...job, startAt };
  });
  return { ...queue, lastStartAt: queue.lastStartAt ?? jobs[jobs.length - 1]?.startAt ?? queue.startAt, jobs };
}

function hasValidScheduleShape(value: unknown, expectedPrinters: readonly PrinterId[]): value is ScheduleShape {
  if (!value || typeof value !== "object") return false;
  const schedule = value as ScheduleShape;
  if (schedule.version !== 1 || !Array.isArray(schedule.queues) || schedule.queues.length !== expectedPrinters.length) return false;
  const ids = new Set<string>();
  const printerIds = new Set<PrinterId>();
  return schedule.queues.every(queue => {
    if (!queue || !expectedPrinters.includes(queue.printerId) || printerIds.has(queue.printerId) || typeof queue.name !== "string" || !isValidScheduleTimestamp(queue.startAt) || (queue.lastStartAt !== undefined && !isValidScheduleTimestamp(queue.lastStartAt)) || !Array.isArray(queue.jobs) || queue.jobs.length > 5000) return false;
    printerIds.add(queue.printerId);
    const validJobs = queue.jobs.every(job => {
      if (!job || typeof job.id !== "string" || !job.id || ids.has(job.id) || typeof job.productName !== "string" || !job.productName.trim() || job.productName.length > 200 || !Number.isInteger(job.durationMinutes) || job.durationMinutes <= 0 || job.durationMinutes > 5_256_000 || typeof job.notes !== "string" || job.notes.length > 2000 || (job.startAt !== undefined && !isValidScheduleTimestamp(job.startAt))) return false;
      ids.add(job.id);
      return true;
    });
    if (!validJobs) return false;
    return queue.currentJobId === undefined || queue.currentJobId === null || (typeof queue.currentJobId === "string" && queue.jobs.some(job => job.id === queue.currentJobId));
  }) && printerIds.size === expectedPrinters.length;
}

/** Validates only the current three-queue format; use migratePrintSchedule for stored or imported data. */
export function isPrintSchedule(value: unknown): value is PrintSchedule {
  return hasValidScheduleShape(value, CURRENT_PRINTER_IDS);
}

/** Migrates version-1 schedules, assigning legacy chained timestamps once and preserving all existing job data. */
export function migratePrintSchedule(value: unknown): PrintSchedule | null {
  if (isPrintSchedule(value)) {
    const queuesById = new Map(value.queues.map(queue => [queue.printerId, queue]));
    return {
      version: 1,
      queues: CURRENT_PRINTER_IDS.map(printerId => normalizeQueueJobStarts({ ...queuesById.get(printerId)!, name: PRINTER_NAMES[printerId] })),
    };
  }
  if (!hasValidScheduleShape(value, LEGACY_PRINTER_IDS)) return null;
  const falcon = normalizeQueueJobStarts(value.queues.find(queue => queue.printerId === "a1")!);
  const p1s = normalizeQueueJobStarts(value.queues.find(queue => queue.printerId === "p1s")!);
  return {
    version: 1,
    queues: [
      { ...falcon, name: PRINTER_NAMES.a1 },
      { printerId: "a1-rosa", name: PRINTER_NAMES["a1-rosa"], startAt: falcon.startAt, jobs: [] },
      { ...p1s, name: PRINTER_NAMES.p1s },
    ],
  };
}

export function toLocalDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
