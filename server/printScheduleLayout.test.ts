import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const schedule = readFileSync(
  resolve("client/src/pages/PrintSchedule.tsx"),
  "utf8"
);
const stylesheet = readFileSync(resolve("client/src/index.css"), "utf8");

function cssRule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return stylesheet.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

describe("print schedule layout and controls", () => {
  it("keeps table columns driven by the persisted width model", () => {
    expect(schedule).toMatch(
      /<colgroup>\s*\{\s*columnWidths\.map\(\s*\(width,\s*index\)\s*=>\s*<col\b[^>]*style=\{\{\s*width:\s*`\$\{width\}px`\s*\}\}/
    );
    expect(schedule).toMatch(
      /style=\{\{\s*width:\s*`max\(100%,\s*\$\{columnWidths\.reduce\([\s\S]*?\)\}px\)`\s*\}\}/
    );
    expect(schedule).toMatch(
      /localStorage\.getItem\(SCHEDULE_COLUMN_WIDTHS_KEY\)/
    );
    expect(schedule).toMatch(
      /stored\.length\s*===\s*DEFAULT_SCHEDULE_COLUMN_WIDTHS\.length[\s\S]*?stored\.every\(\(width,\s*index\)\s*=>\s*Number\.isFinite\(width\)\s*&&\s*width\s*>=\s*MIN_SCHEDULE_COLUMN_WIDTHS\[index\]\s*&&\s*width\s*<=\s*560\)/
    );
    expect(schedule).toMatch(
      /localStorage\.setItem\(SCHEDULE_COLUMN_WIDTHS_KEY,\s*JSON\.stringify\(columnWidths\)\)/
    );
    expect(schedule).toMatch(/useState<number\[\]>\(readColumnWidths\)/);
    expect(schedule).toMatch(/\},\s*\[columnWidths\]\);/);
  });

  it("exposes bounded, keyboard-operable column separators and supports pointer resizing", () => {
    expect(schedule).toMatch(/role="separator"/);
    expect(schedule).toMatch(/aria-orientation="vertical"/);
    expect(schedule).toMatch(/aria-valuemin=\{MIN_SCHEDULE_COLUMN_WIDTHS\[index\]\}/);
    expect(schedule).toMatch(/aria-valuemax=\{560\}/);
    expect(schedule).toMatch(/aria-valuenow=\{Math\.round\(columnWidths\[index\]\)\}/);
    expect(schedule).toMatch(/onPointerDown=\{event => startColumnResize\(index, event\)\}/);
    expect(schedule).toMatch(
      /onKeyDown=\{event => \{\s*if \(event\.key === "ArrowLeft" \|\| event\.key === "ArrowRight"\) \{\s*event\.preventDefault\(\);\s*adjustColumnWidth\(index, event\.key === "ArrowLeft" \? -12 : 12\);/s
    );

    const resizeStart = schedule.slice(
      schedule.indexOf("const startColumnResize ="),
      schedule.indexOf("const adjustColumnWidth =")
    );
    expect(resizeStart).toMatch(/event\.button !== 0/);
    expect(resizeStart).toMatch(/event\.currentTarget\.setPointerCapture\(event\.pointerId\)/);
    expect(resizeStart).toMatch(
      /resizeRef\.current = \{ index, startX: event\.clientX, startWidth: columnWidths\[index\] \}/
    );

    const pointerEffect = schedule.slice(
      schedule.indexOf("const move = (event: PointerEvent)"),
      schedule.indexOf("const handler = (event: StorageEvent)")
    );
    expect(pointerEffect).toMatch(/window\.addEventListener\("pointermove", move\)/);
    expect(pointerEffect).toMatch(/window\.addEventListener\("pointerup", finish\)/);
    expect(pointerEffect).toMatch(/window\.addEventListener\("pointercancel", finish\)/);
    expect(pointerEffect).toMatch(/event\.clientX - resize\.startX/);
    expect(pointerEffect).toMatch(/Math\.max\(MIN_SCHEDULE_COLUMN_WIDTHS\[resize\.index\]/);
    expect(pointerEffect).toMatch(/Math\.min\(560,/);
    expect(pointerEffect).toMatch(/window\.removeEventListener\("pointermove", move\)/);
    expect(pointerEffect).toMatch(/window\.removeEventListener\("pointerup", finish\)/);
    expect(pointerEffect).toMatch(/window\.removeEventListener\("pointercancel", finish\)/);

    expect(cssRule(".schedule-column-resizer")).toMatch(/cursor\s*:\s*col-resize/);
    expect(cssRule(".schedule-column-resizer")).toMatch(/touch-action\s*:\s*none/);
    expect(cssRule(".schedule-column-resizer:hover span, .schedule-column-resizer:focus-visible span")).toMatch(/background\s*:/);
  });

  it("requires an accessible start time in the add/edit modal and in row start fields", () => {
    const startFields =
      schedule.match(/function ScheduleStartFields[\s\S]*?(?=\nfunction downloadFile)/)?.[0] ?? "";
    expect(startFields).toMatch(/type="time"[^>]*aria-label=\{`Horário de início \$\{name\}`\}[^>]*required/);
    expect(startFields).toMatch(/type="date"[^>]*aria-label=\{`Data de início \$\{name\}`\}[^>]*required/);
    expect(startFields).toMatch(/aria-describedby=\{hintId\}/);

    const modalStartField =
      schedule.match(/<div className="schedule-form-start-field">([\s\S]*?)<\/div>/)?.[1] ?? "";
    expect(modalStartField).toMatch(/<Label\s+htmlFor="schedule-start-at">/);
    const modalStartInput =
      modalStartField.split("\n").find(line => line.includes('<Input id="schedule-start-at"')) ?? "";
    expect(modalStartInput).toContain('type="datetime-local"');
    expect(modalStartInput).toContain("required");
    expect(modalStartInput).toContain('aria-describedby="schedule-start-at-hint"');
  });

  it("animates only the newly added row, replaces and cleans up its timer, and honors reduced motion", () => {
    const saveJob = schedule.slice(
      schedule.indexOf("const saveJob ="),
      schedule.indexOf("const reorder =")
    );
    expect(saveJob).toMatch(
      /if \(!form\.id\) \{\s*setAnimatingJobId\(job\.id\);\s*window\.clearTimeout\(animationTimerRef\.current\);\s*animationTimerRef\.current = window\.setTimeout\(\(\) => setAnimatingJobId\(null\), 460\);/s
    );
    expect(schedule).toMatch(/animatingJobId === job\.id \? "schedule-add-animation" : ""/);
    expect(schedule).toMatch(/window\.clearTimeout\(animationTimerRef\.current\)/);
    expect(stylesheet).toMatch(
      /@media\s*\(prefers-reduced-motion\s*:\s*no-preference\)[\s\S]*?\.schedule-table tbody tr\.schedule-add-animation[^{}]*\{[^}]*animation\s*:/i
    );
    expect(stylesheet).toMatch(
      /@media\s*\(prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{[^}]*\.schedule-table tbody tr\.schedule-add-animation[^}]*animation\s*:\s*none/i
    );
  });

  it("keeps the end date visually subordinate to its prominent time and styles row start inputs distinctly", () => {
    const dateCell =
      schedule.match(/function DateCell[\s\S]*?(?=\nfunction ScheduleStartFields)/)?.[0] ?? "";
    expect(dateCell).toMatch(/<time className="schedule-date" dateTime=\{date\.toISOString\(\)\}>/);
    expect(dateCell).toMatch(/<strong>\{date\.toLocaleTimeString\("pt-BR"/);
    expect(dateCell).toMatch(/<span>\{date\.toLocaleDateString\("pt-BR"/);

    expect(cssRule(".schedule-date strong")).toMatch(/font-size\s*:\s*23px/);
    expect(cssRule(".schedule-date span")).toMatch(/font-size\s*:\s*10px/);
    expect(cssRule(".schedule-start-cell .schedule-start-time")).toMatch(/font-size\s*:\s*22px/);
    expect(cssRule(".schedule-start-cell .schedule-start-date")).toMatch(/font-size\s*:\s*10px/);
  });
});
