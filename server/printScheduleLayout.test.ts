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
      /<colgroup>\s*\{\s*columnWidths\.map\(\s*\(width,\s*index\)\s*=>\s*<col\b[^>]*style=\{\{\s*width:\s*`\$\{width\}px`\s*\}\}/
    );
    expect(schedule).toMatch(
      /style=\{\{\s*width:\s*`max\(100%,\s*\$\{columnWidths\.reduce\([\s\S]*?\)\}px\)`\s*\}\}/
    );
    expect(schedule).toMatch(/localStorage\.getItem\(SCHEDULE_COLUMN_WIDTHS_KEY\)/);
    expect(schedule).toMatch(
      /stored\.length\s*===\s*DEFAULT_SCHEDULE_COLUMN_WIDTHS\.length[\s\S]*?stored\.every\(\(width,\s*index\)\s*=>\s*Number\.isFinite\(width\)\s*&&\s*width\s*>=\s*MIN_SCHEDULE_COLUMN_WIDTHS\[index\]\s*&&\s*width\s*<=\s*560\)/
    );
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
  });

  it("shows only product name and one elapsed-hours value", () => {
    expect(schedule).toContain('const SCHEDULE_COLUMN_NAMES = ["Ordem", "Nome do produto", "Duração",');
    const productCell = schedule.match(/<div className="schedule-product">([\s\S]*?)<\/div><\/td>/)?.[1] ?? "";
    expect(productCell).toContain("<strong>{job.productName}</strong>");
    expect(productCell).not.toContain("<small>");
    expect(productCell).not.toContain("Planejada");

    const durationCell = schedule.match(/<div className="schedule-duration">([\s\S]*?)<\/div><\/td>/)?.[1] ?? "";
    expect(durationCell).toMatch(/job\.durationMinutes \/ 60\)\.toLocaleString\("pt-BR"/);
    expect(durationCell).toContain(" h</strong>");
    expect(durationCell).not.toContain("<small>");
  });

  it("places weekday/date beside time and maps A1 to turquoise and P1S to lilac", () => {
    const dateCell = schedule.match(/function DateCell[\s\S]*?(?=\nfunction downloadFile)/)?.[0] ?? "";
    expect(dateCell).toMatch(/date\.toLocaleTimeString\("pt-BR"/);
    expect(dateCell).toMatch(/weekday: "short"/);
    expect(dateCell).toMatch(/month: "2-digit"/);
    expect(cssRule(".schedule-date")).toMatch(/flex-direction\s*:\s*row/);
    expect(cssRule(".schedule-date strong")).toMatch(/font-size\s*:\s*21px/);
    expect(schedule).toContain('queue.printerId === "a1" ? "blue" : "violet"');
    expect(cssRule(".schedule-queue-a1")).toContain("--schedule-accent:#46e8ff;");
    expect(cssRule(".schedule-queue-p1s")).toContain("--schedule-accent:#c58bff;");
    expect(cssRule("html.light .schedule-queue-a1")).toContain("--schedule-accent:#087b91;");
    expect(cssRule("html.light .schedule-queue-p1s")).toContain("--schedule-accent:#7551c1;");
  });

  it("applies each printer palette to card surfaces, borders and add controls in both themes", () => {
    for (const selector of [".schedule-queue-a1", ".schedule-queue-p1s", "html.light .schedule-queue-a1", "html.light .schedule-queue-p1s"]) {
      const rule = cssRule(selector);
      for (const token of ["--schedule-card", "--schedule-surface", "--schedule-line", "--schedule-muted"]) {
        expect(rule).toContain(`${token}:`);
      }
    }
    expect(cssRule(".schedule-queue-a1")).toContain("--schedule-card:#10232e;");
    expect(cssRule(".schedule-queue-p1s")).toContain("--schedule-card:#211334;");
    expect(cssRule(".schedule-queue")).toContain("background:var(--schedule-card)");
    expect(cssRule(".schedule-start-panel")).toContain("background:var(--schedule-surface)");
    expect(cssRule(".schedule-queue .schedule-queue-heading > button")).toContain("color:var(--schedule-accent)");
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
        const queue = cssRule(`${prefix}.schedule-queue-${printer}`);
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
