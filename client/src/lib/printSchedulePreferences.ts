import type { PrinterId } from "../../../shared/printSchedule";

export const SCHEDULE_COLUMN_WIDTHS_KEY = "fr3d-print-schedule-column-widths-v2";
export const LEGACY_SCHEDULE_COLUMN_WIDTHS_KEY = "fr3d-print-schedule-column-widths-v1";
export const SCHEDULE_TABLE_THEMES_KEY = "fr3d-print-schedule-table-themes-v1";
export const DEFAULT_SCHEDULE_COLUMN_WIDTHS = [76, 240, 140, 210, 210, 130, 112];
export const MIN_SCHEDULE_COLUMN_WIDTHS = [76, 120, 112, 165, 165, 80, 100];
const LEGACY_DEFAULTS = [92, 200, 148, 260, 260, 90, 110];

export type ScheduleTableTheme = "light" | "dark";
export type ScheduleTableThemes = Partial<Record<PrinterId, ScheduleTableTheme>>;

function parseJson(value: string | null): unknown {
  try { return JSON.parse(value ?? "null"); } catch { return null; }
}

function validWidths(value: unknown): value is number[] {
  return Array.isArray(value) && value.length === DEFAULT_SCHEDULE_COLUMN_WIDTHS.length && value.every(width => typeof width === "number" && Number.isFinite(width) && width >= 0 && width <= 560);
}

/** Only the new compact order width is imposed during migration; custom widths are retained. */
export function restoreScheduleColumnWidths(current: string | null, legacy: string | null): number[] {
  const stored = parseJson(current);
  if (validWidths(stored) && stored.every((width, index) => width >= MIN_SCHEDULE_COLUMN_WIDTHS[index])) return [...stored];
  const previous = parseJson(legacy);
  if (validWidths(previous) && previous.every(width => width > 0)) {
    if (previous.every((width, index) => width === LEGACY_DEFAULTS[index])) return [...DEFAULT_SCHEDULE_COLUMN_WIDTHS];
    return previous.map((width, index) => index === 0 ? DEFAULT_SCHEDULE_COLUMN_WIDTHS[0] : Math.max(MIN_SCHEDULE_COLUMN_WIDTHS[index], width));
  }
  return [...DEFAULT_SCHEDULE_COLUMN_WIDTHS];
}

/** Fill the sheet while keeping order exactly at its chosen width; remaining columns share the slack. */
export function fitScheduleColumnWidths(widths: number[], availableWidth: number): number[] {
  const total = widths.reduce((sum, width) => sum + width, 0);
  const extra = Number.isFinite(availableWidth) ? Math.max(0, availableWidth - total) : 0;
  const flexibleTotal = total - widths[0];
  return widths.map((width, index) => index === 0 || !flexibleTotal ? width : width + extra * width / flexibleTotal);
}

/** Unknown machines and invalid preferences never change the page's global theme. */
export function restoreScheduleTableThemes(value: string | null): ScheduleTableThemes {
  const parsed = parseJson(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const result: ScheduleTableThemes = {};
  for (const printer of ["a1", "a1-rosa", "p1s"] as const) {
    const theme = (parsed as Record<string, unknown>)[printer];
    if (theme === "light" || theme === "dark") result[printer] = theme;
  }
  return result;
}
