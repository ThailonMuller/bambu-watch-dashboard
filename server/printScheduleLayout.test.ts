import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const schedule = readFileSync(resolve("client/src/pages/PrintSchedule.tsx"), "utf8");
const stylesheet = readFileSync(resolve("client/src/index.css"), "utf8");

function cssRule(selector: string): string {
  const rules = [...stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  return rules.find(([, selectors]) => selectors.split(",").map(item => item.trim()).includes(selector))?.[2] ?? "";
}

describe("print schedule layout and controls", () => {
  it("keeps table columns driven by the persisted width model", () => {
    expect(schedule).toMatch(
      /<colgroup>\s*\{\s*renderedColumnWidths\.map\(\s*\(width,\s*index\)\s*=>\s*<col\b[^>]*style=\{\{\s*width:\s*`\$\{width\}px`\s*\}\}/
    );
    expect(schedule).toMatch(
      /style=\{\{\s*width:\s*`max\(100%,\s*\$\{renderedColumnWidths\.reduce\([\s\S]*?\)\}px\)`\s*\}\}/
    );
    expect(schedule).toMatch(/localStorage\.getItem\(SCHEDULE_COLUMN_WIDTHS_KEY\)/);
    expect(schedule).toContain("restoreScheduleColumnWidths(localStorage.getItem(SCHEDULE_COLUMN_WIDTHS_KEY), localStorage.getItem(LEGACY_SCHEDULE_COLUMN_WIDTHS_KEY))");
    expect(schedule).toContain("fitScheduleColumnWidths(columnWidths, tableViewportWidth)");
    expect(schedule).toContain("observer.observe(view)");
    expect(schedule).toContain("observer.disconnect()");
    expect(schedule).toMatch(/localStorage\.setItem\(SCHEDULE_COLUMN_WIDTHS_KEY,\s*JSON\.stringify\(columnWidths\)\)/);
    expect(schedule).toMatch(/useState<number\[]>\(readColumnWidths\)/);
    expect(schedule).toMatch(/\},\s*\[columnWidths\]\);/);
  });

  it("exposes bounded keyboard and pointer column resizing", () => {
    expect(schedule).toMatch(/role="separator"/);
    expect(schedule).toMatch(/aria-orientation="vertical"/);
    expect(schedule).toMatch(/aria-valuemin=\{MIN_SCHEDULE_COLUMN_WIDTHS\[index\]\}/);
    expect(schedule).toMatch(/aria-valuemax=\{560\}/);
    expect(schedule).toMatch(/aria-valuenow=\{Math\.round\(columnWidths\[index\]\)\}/);
    expect(schedule).toMatch(/onPointerDown=\{event => startColumnResize\(index, event\)\}/);
    expect(schedule).toMatch(/adjustColumnWidth\(index, event\.key === "ArrowLeft" \? -12 : 12\)/);
    expect(schedule).toMatch(/event\.currentTarget\.setPointerCapture\(event\.pointerId\)/);
    expect(schedule).toMatch(/window\.addEventListener\("pointermove", move\)/);
    expect(schedule).toMatch(/window\.addEventListener\("pointerup", finish\)/);
    expect(cssRule(".schedule-column-resizer")).toMatch(/cursor\s*:\s*col-resize/);
    expect(cssRule(".schedule-column-resizer")).toMatch(/touch-action\s*:\s*none/);
  });

  it("keeps start timestamps accessible and editable through the row and required modal", () => {
    const modalStartField = schedule.match(/<div className="schedule-form-start-field">([\s\S]*?)<\/div>/)?.[1] ?? "";
    expect(modalStartField).toMatch(/<Label\s+htmlFor="schedule-start-at">/);
    const modalStartInput = modalStartField.split("\n").find(line => line.includes('<Input id="schedule-start-at"')) ?? "";
    expect(modalStartInput).toContain('type="datetime-local"');
    expect(modalStartInput).toContain("required");
    expect(modalStartInput).toContain('aria-describedby="schedule-start-at-hint"');
    expect(schedule).toMatch(/className="schedule-start-display" onClick=\{\(\) => openEdit\(queue, job, index\)\}/);
    expect(schedule).toMatch(/aria-label=\{`Editar horário de início \$\{job\.productName\}`\}/);
    expect(schedule.match(/<button[^>]*className="schedule-start-display"[^\n]*/)?.[0]).toContain("disabled={disabled}");
    expect(schedule).not.toMatch(/type="time"/);
    expect(schedule).not.toContain("Aplicar desloca a fila mantendo o encadeamento.");
    expect(schedule).not.toContain("<Check size={13} />");
    expect(schedule).not.toContain("schedule-start-controls");
    expect(schedule).not.toContain("Aplicar início");
    expect(schedule).not.toContain("schedule-now");
    expect(schedule).toContain("setForm({ id: job.id, printerId: queue.printerId");
  });

  it("shows product and elapsed duration with the same typography, without decimals or duplicate subtext", () => {
    expect(schedule).toContain('const SCHEDULE_COLUMN_NAMES = ["Ordem", "Nome do produto", "Duração", "Início", "Término", "Observação", "Ações"]');
    expect(schedule).not.toContain("Início · dia e hora");
    expect(schedule).not.toContain("Término · dia e hora");
    const productCell = schedule.match(/<div className="schedule-product">([\s\S]*?)<\/div><\/td>/)?.[1] ?? "";
    expect(productCell).toContain("<strong>{job.productName}</strong>");
    expect(productCell).not.toContain("<small>");
    expect(productCell).not.toContain("Planejada");

    const durationCell = schedule.match(/<div className="schedule-duration">([\s\S]*?)<\/div><\/td>/)?.[1] ?? "";
    expect(durationCell).toContain("formatElapsedDuration(job.durationMinutes)");
    expect(durationCell).not.toContain("toLocaleString");
    expect(cssRule(".schedule-product strong")).toContain("font-size:13px");
    expect(cssRule(".schedule-product strong")).toBe(cssRule(".schedule-duration strong"));
    expect(durationCell).not.toContain("<small>");
  });

  it("shows only highlighted weekday and time, retaining full date in accessible metadata", () => {
    const dateCell = schedule.match(/function DateCell[\s\S]*?(?=\nfunction downloadFile)/)?.[0] ?? "";
    expect(dateCell).toMatch(/date\.toLocaleTimeString\("pt-BR"/);
    expect(dateCell).toMatch(/weekday: "long"/);
    expect(dateCell).toContain('title={fullDate} aria-label={fullDate}');
    expect(dateCell).not.toContain('month: "2-digit"');
    expect(dateCell).toContain('className="schedule-weekday"');
    expect(cssRule(".schedule-date")).toMatch(/flex-direction\s*:\s*row/);
    expect(cssRule(".schedule-date .schedule-time")).toMatch(/font-size\s*:\s*20px/);
    expect(cssRule(".schedule-date .schedule-weekday")).toContain("color:var(--schedule-accent)");
    expect(cssRule(".schedule-date .schedule-weekday")).toContain("font-weight:800");
    expect(schedule).toContain('queue.printerId === "a1" ? "blue" : "violet"');
    expect(cssRule(".schedule-queue-a1")).toContain("--schedule-accent:#46e8ff;");
    expect(cssRule(".schedule-queue-p1s")).toContain("--schedule-accent:#c58bff;");
    expect(cssRule('html .schedule-queue-a1[data-table-theme="light"]')).toContain("--schedule-accent:#087b91;");
    expect(cssRule('html .schedule-queue-p1s[data-table-theme="light"]')).toContain("--schedule-accent:#7551c1;");
    const weekdayFormatter = schedule.match(/function formatWeekdayTime\(timestamp: number\): string \{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(weekdayFormatter).toContain('weekday: "long"');
    expect(weekdayFormatter).toContain('toLocaleString("pt-BR"');
    expect(weekdayFormatter).toContain('dateStyle: "short"');
    expect(weekdayFormatter).toContain('timeStyle: "short"');
    expect(weekdayFormatter).toContain("capitalizedWeekday");
    expect(schedule).toContain("formatWeekdayTime(queue.scheduled[queue.scheduled.length - 1].endAt)");
    expect(schedule).toContain("Fim previsto <strong>");
  });

  it("applies each printer palette to card surfaces, borders and add controls in both themes", () => {
    for (const selector of [".schedule-queue-a1", ".schedule-queue-p1s", 'html .schedule-queue-a1[data-table-theme="light"]', 'html .schedule-queue-p1s[data-table-theme="light"]']) {
      const rule = cssRule(selector);
      for (const token of ["--schedule-card", "--schedule-surface", "--schedule-line", "--schedule-muted"]) {
        expect(rule).toContain(`${token}:`);
      }
    }
    expect(cssRule(".schedule-queue-a1")).toContain("--schedule-card:#10232e;");
    expect(cssRule(".schedule-queue-p1s")).toContain("--schedule-card:#211334;");
    expect(cssRule(".schedule-queue")).toContain("background:var(--schedule-card)");
    expect(cssRule(".schedule-start-panel")).toContain("background:var(--schedule-surface)");
    expect(cssRule(".schedule-queue .schedule-queue-actions .secondary-button")).toContain("color:var(--schedule-accent)");
  });

  it("binds the edit/add modal theme to the current printer, including printer changes", () => {
    expect(schedule).toContain('<DialogContent className={`schedule-dialog schedule-dialog-${form?.printerId === "a1" ? "a1" : "p1s"}`}');
    expect(schedule).toMatch(/id="schedule-printer" value=\{form\.printerId\}[\s\S]*?setForm\(\{ \.\.\.form, printerId, position, startAt:/);
    const restoreModal = schedule.slice(schedule.indexOf("<Dialog open={!!backupToImport}"));
    expect(restoreModal).not.toContain("schedule-dialog");
  });

  it("shares exactly the same printer palette between each modal and queue in both themes", () => {
    for (const prefix of ["", "html.light "]) {
      for (const printer of ["a1", "p1s"]) {
        const modal = cssRule(`${prefix}.schedule-dialog-${printer}`);
        const queue = prefix ? cssRule(`html .schedule-queue-${printer}[data-table-theme="light"]`) : cssRule(`html .schedule-queue-${printer}[data-table-theme="dark"]`);
        expect(modal).not.toBe("");
        expect(modal).toBe(queue);
      }
    }
  });

  it("scopes semantic tokens for fields, focus, preview and buttons to the schedule modal", () => {
    const modal = cssRule(".schedule-dialog");
    for (const [token, palette] of [
      ["--background", "--schedule-card"], ["--foreground", "--schedule-text"],
      ["--primary", "--schedule-accent"], ["--secondary", "--schedule-surface"],
      ["--muted-foreground", "--schedule-muted"], ["--input", "--schedule-line"],
      ["--ring", "--schedule-accent"],
    ]) {
      expect(modal).toContain(`${token}:var(${palette})`);
    }
    expect(modal).toContain("max-width:min(540px,calc(100vw - 2rem))");
    expect(cssRule("html.light .schedule-dialog")).toContain("--primary-foreground:#fff");
    expect(cssRule('.schedule-dialog [data-slot="dialog-title"]')).toContain("color:var(--schedule-accent)");
    expect(cssRule('.schedule-dialog [data-slot="dialog-footer"] button[type="submit"]')).toContain("color:var(--primary-foreground)");
    expect(cssRule(".schedule-form select:focus")).toContain("var(--ring)");
    expect(cssRule(".schedule-form-start-field")).toContain("border-left:3px solid var(--primary)");
    expect(cssRule(".schedule-preview > svg")).toContain("color:var(--primary)");
    expect(cssRule(".schedule-form-error")).toContain("var(--destructive)");
    expect(cssRule(".schedule-dialog .schedule-form input:focus-visible")).toContain("border-color:var(--schedule-accent)");
    expect(cssRule(".schedule-dialog .schedule-form")).toContain("min-width:0");
    expect(stylesheet).toMatch(/@media\s*\(max-width:480px\)\s*\{\s*\.schedule-dialog \.schedule-preview \{[^}]*flex-direction:column/);
  });

  it("keeps order compact without shrinking the drag and reorder controls", () => {
    expect(cssRule(".schedule-order")).toContain("grid-template-columns:16px minmax(0,1fr)");
    expect(cssRule(".schedule-order-arrows")).toContain("flex-direction:row");
    expect(cssRule(".schedule-order-arrows button")).toContain("width:24px");
    expect(cssRule(".schedule-table td:first-child")).toContain("padding-left:8px");
  });

  it("reduces vertical cell padding by 2.5 px on each side", () => {
    expect(cssRule(".schedule-table td")).toContain("padding:15.5px 14px");
    expect(cssRule(".schedule-table td")).not.toContain("padding:18px 14px");
  });

  it("normalizes the duration input to HH:MM only after blur, with live interpretation and invalid state", () => {
    expect(schedule).toContain("duration: formatDurationInput(job.durationMinutes)");
    expect(schedule).toContain('placeholder="12:45 ou 00:38"');
    expect(schedule).toContain('onBlur={() => { if (parsedDuration != null) setForm({ ...form, duration: formatDurationInput(parsedDuration) }); }}');
    expect(schedule).toContain('aria-invalid={!!form.duration.trim() && parsedDuration == null}');
    expect(schedule).toContain('role="status" aria-live="polite"');
    expect(schedule).toContain("formatElapsedDuration(parsedDuration)");
  });

  it("offers independent persistent table themes without invoking the site's global toggle", () => {
    expect(schedule).toContain("const tableTheme = tableThemes[printerId] ?? siteTheme");
    expect(schedule).toContain("data-table-theme={tableTheme}");
    expect(schedule).toContain("localStorage.setItem(SCHEDULE_TABLE_THEMES_KEY, JSON.stringify(tableThemes))");
    expect(schedule).toContain('className="theme-toggle schedule-table-theme-toggle"');
    expect(schedule).toContain('na planilha ${queue.name}');
    expect(schedule).not.toContain("toggleTheme");
    expect(schedule).not.toContain("document.documentElement.classList");
    expect(cssRule(".schedule-table th")).toContain("font-weight:800");
    expect(cssRule(".schedule-table th")).toContain("color:var(--schedule-accent)");
    expect(cssRule('.schedule-queue[data-table-theme="dark"]')).toContain("--schedule-text:#f3eaff");
    expect(cssRule('.schedule-queue[data-table-theme="light"]')).toContain("--schedule-text:#30223e");
  });

  it("gives edit/remove actions larger, distinct targets and keeps the add animation accessible", () => {
    expect(schedule).toContain("<Pencil size={18} />");
    expect(schedule).toContain("<Trash2 size={18} />");
    expect(cssRule(".schedule-row-actions .icon-button")).toMatch(/min-height\s*:\s*38px/);
    expect(cssRule(".schedule-row-actions .icon-button")).toMatch(/flex\s*:\s*1 1 0/);
    expect(cssRule(".schedule-row-actions .schedule-delete")).toMatch(/color\s*:/);

    const saveJob = schedule.slice(schedule.indexOf("const saveJob ="), schedule.indexOf("const reorder ="));
    expect(saveJob).toMatch(/if \(!form\.id\) \{\s*setAnimatingJobId\(job\.id\);\s*window\.clearTimeout\(animationTimerRef\.current\);\s*animationTimerRef\.current = window\.setTimeout\(\(\) => setAnimatingJobId\(null\), 460\);/s);
    expect(schedule).toMatch(/animatingJobId === job\.id \? "schedule-add-animation" : ""/);
    expect(stylesheet).toMatch(/@media\s*\(prefers-reduced-motion\s*:\s*no-preference\)[\s\S]*?\.schedule-table tbody tr\.schedule-add-animation[^{}]*\{[^}]*animation\s*:/i);
    expect(stylesheet).toMatch(/@media\s*\(prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{[^}]*\.schedule-table tbody tr\.schedule-add-animation[^}]*animation\s*:\s*none/i);
  });
});
