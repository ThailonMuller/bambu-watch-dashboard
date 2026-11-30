import { describe, expect, it } from "vitest";
import { DEFAULT_SCHEDULE_COLUMN_WIDTHS, MIN_SCHEDULE_COLUMN_WIDTHS, SCHEDULE_COLUMN_WIDTHS_KEY, LEGACY_SCHEDULE_COLUMN_WIDTHS_KEY, SCHEDULE_TABLE_THEMES_KEY, fitScheduleColumnWidths, restoreScheduleColumnWidths, restoreScheduleTableThemes } from "../client/src/lib/printSchedulePreferences";

const json = JSON.stringify;

describe("schedule table column preferences", () => {
  it("uses the compact readable order width as default and minimum without mutating defaults", () => {
    expect(DEFAULT_SCHEDULE_COLUMN_WIDTHS[0]).toBe(76);
    expect(MIN_SCHEDULE_COLUMN_WIDTHS[0]).toBe(76);
    const widths = restoreScheduleColumnWidths(null, null);
    expect(widths).toEqual(DEFAULT_SCHEDULE_COLUMN_WIDTHS);
    widths[0] = 200;
    expect(DEFAULT_SCHEDULE_COLUMN_WIDTHS[0]).toBe(76);
  });

  it("migrates the exact previous defaults to the new layout", () => {
    expect(restoreScheduleColumnWidths(null, json([92, 200, 148, 260, 260, 90, 110]))).toEqual(DEFAULT_SCHEDULE_COLUMN_WIDTHS);
    expect(SCHEDULE_COLUMN_WIDTHS_KEY).not.toBe(LEGACY_SCHEDULE_COLUMN_WIDTHS_KEY);
  });

  it("compacts only order on a customized legacy layout and preserves other resized columns", () => {
    expect(restoreScheduleColumnWidths(null, json([300, 330, 148, 290, 270, 100, 110]))).toEqual([76, 330, 148, 290, 270, 100, 110]);
  });

  it("restores valid v2 sizes including deliberate resizing of order", () => {
    const custom = [88, 330, 140, 210, 210, 130, 112];
    expect(restoreScheduleColumnWidths(json(custom), json([92, 200, 148, 260, 260, 90, 110]))).toEqual(custom);
  });

  it.each(["{broken", "null", "{}", "[]", '[76,240,140,210,210,130,"112"]', '[75,240,140,210,210,130,112]', '[76,999,140,210,210,130,112]', '[76,240,140,210,210,130,-1]'])("ignores invalid current preference %s", value => {
    expect(restoreScheduleColumnWidths(value, null)).toEqual(DEFAULT_SCHEDULE_COLUMN_WIDTHS);
  });

  it("clamps legacy small widths without allowing negative or oversized values", () => {
    expect(restoreScheduleColumnWidths(null, json([50, 100, 100, 100, 100, 60, 80]))).toEqual(MIN_SCHEDULE_COLUMN_WIDTHS);
    expect(restoreScheduleColumnWidths(null, json([100, 900, 148, 260, 260, 90, 110]))).toEqual(DEFAULT_SCHEDULE_COLUMN_WIDTHS);
  });

  it("fills a wide viewport without inflating order or equalizing columns", () => {
    const fitted = fitScheduleColumnWidths(DEFAULT_SCHEDULE_COLUMN_WIDTHS, 1400);
    expect(fitted[0]).toBe(76);
    expect(fitted.reduce((sum, width) => sum + width, 0)).toBeCloseTo(1400);
    expect(fitted[1]).toBeGreaterThan(fitted[2]);
    expect(fitted[2] / fitted[3]).toBeCloseTo(DEFAULT_SCHEDULE_COLUMN_WIDTHS[2] / DEFAULT_SCHEDULE_COLUMN_WIDTHS[3]);
  });

  it("never shrinks chosen widths on mobile and leaves the input array untouched", () => {
    const original = [...DEFAULT_SCHEDULE_COLUMN_WIDTHS];
    expect(fitScheduleColumnWidths(original, 320)).toEqual(original);
    expect(fitScheduleColumnWidths(original, Number.NaN)).toEqual(original);
    fitScheduleColumnWidths(original, 1920);
    expect(original).toEqual(DEFAULT_SCHEDULE_COLUMN_WIDTHS);
  });
});

describe("independent schedule table themes", () => {
  it("leaves both printers following the site when no explicit preference exists", () => {
    expect(restoreScheduleTableThemes(null)).toEqual({});
  });
  it("restores each printer independently using a key distinct from global theme", () => {
    expect(restoreScheduleTableThemes('{"a1":"light","a1-rosa":"dark","p1s":"dark"}')).toEqual({ a1: "light", "a1-rosa": "dark", p1s: "dark" });
    expect(SCHEDULE_TABLE_THEMES_KEY).not.toBe("theme");
  });
  it("keeps legacy A1 and P1S choices while allowing the new queue to follow the site theme", () => {
    expect(restoreScheduleTableThemes('{"a1":"dark","p1s":"light"}')).toEqual({ a1: "dark", p1s: "light" });
  });
  it.each([null, "broken", "[]", '"dark"', "true", "12"])("rejects invalid stored shapes %s", value => {
    expect(restoreScheduleTableThemes(value)).toEqual({});
  });
  it("drops unknown machines and invalid values without losing the valid preference", () => {
    expect(restoreScheduleTableThemes('{"a1":"sepia","p1s":"light","other":"dark","__proto__":"dark"}')).toEqual({ p1s: "light" });
    expect(restoreScheduleTableThemes('{"a1":"dark","p1s":null}')).toEqual({ a1: "dark" });
  });
});
