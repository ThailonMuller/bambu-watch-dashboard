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
    expect(schedule).toContain("const startAt = calculateQueue(queue).find(item => item.id === job.id)?.startAt ?? Date.now()");
    expect(schedule).not.toContain("anchorQueueToJobStart");
    expect(schedule).not.toContain("startAtForPosition");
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
    expect(cssRule(".schedule-date .schedule-weekday")).toContain("color:var(--schedule-on-accent)");
    expect(cssRule(".schedule-date .schedule-weekday")).toContain("background:var(--schedule-accent)");
    expect(cssRule(".schedule-date .schedule-weekday")).toContain("font-weight:800");
    expect(schedule).toContain('queue.printerId === "a1-rosa" ? "pink" : queue.printerId === "p1s" ? "violet" : "blue"');
    expect(cssRule(".schedule-queue-a1")).toContain("--schedule-accent:#76c9ff;");
    expect(cssRule(".schedule-queue-a1-rosa")).toContain("--schedule-accent:#ff9dca;");
    expect(cssRule(".schedule-queue-p1s")).toContain("--schedule-accent:#ce96ff;");
    expect(cssRule('html .schedule-queue-a1[data-table-theme="light"]')).toContain("--schedule-accent:#1f5b85;");
    expect(cssRule('html .schedule-queue-a1-rosa[data-table-theme="light"]')).toContain("--schedule-accent:#943260;");
    expect(cssRule('html .schedule-queue-p1s[data-table-theme="light"]')).toContain("--schedule-accent:#6041a6;");
    const weekdayFormatter = schedule.match(/function formatWeekdayTime\(timestamp: number\): string \{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(weekdayFormatter).toContain('weekday: "long"');
    expect(weekdayFormatter).toContain('toLocaleString("pt-BR"');
    expect(weekdayFormatter).toContain('dateStyle: "short"');
    expect(weekdayFormatter).toContain('timeStyle: "short"');
    expect(weekdayFormatter).toContain("capitalizedWeekday");
    expect(schedule).toContain("formatWeekdayTime(Math.max(...queue.scheduled.map(job => job.endAt)))");
    expect(schedule).toContain("Fim previsto <strong>");
  });

  it("applies all three printer palettes to surfaces, borders, actions and row animation in both themes", () => {
    for (const selector of [".schedule-queue-a1", ".schedule-queue-a1-rosa", ".schedule-queue-p1s", 'html .schedule-queue-a1[data-table-theme="light"]', 'html .schedule-queue-a1-rosa[data-table-theme="light"]', 'html .schedule-queue-p1s[data-table-theme="light"]']) {
      const rule = cssRule(selector);
      for (const token of ["--schedule-card", "--schedule-surface", "--schedule-line", "--schedule-muted"]) {
        expect(rule).toContain(`${token}:`);
      }
    }
    expect(cssRule(".schedule-queue-a1")).toContain("--schedule-card:#151e2b;");
    expect(cssRule(".schedule-queue-a1-rosa")).toContain("--schedule-card:#221b25;");
    expect(cssRule(".schedule-queue-p1s")).toContain("--schedule-card:#1d1b2b;");
    expect(cssRule(".schedule-queue")).toContain("background:var(--schedule-card)");
    expect(cssRule(".schedule-start-panel")).toContain("background:var(--schedule-surface)");
    expect(cssRule(".schedule-queue .schedule-queue-actions .secondary-button")).toContain("color:var(--schedule-on-accent)");
    expect(cssRule(".schedule-queue .schedule-queue-actions .secondary-button")).toContain("background:var(--schedule-accent)");
    expect(cssRule(".schedule-queue .schedule-table tbody tr.schedule-add-animation > td:first-child")).toContain("var(--schedule-accent)");
  });

  it("binds the edit/add modal theme to the current printer, including printer changes", () => {
    expect(schedule).toContain('<DialogContent className={`schedule-dialog schedule-dialog-${form?.printerId ?? "a1"}`}');
    expect(schedule).toMatch(/id="schedule-printer" value=\{form\.printerId\}[\s\S]*?setForm\(\{ \.\.\.form, printerId, position, startAt:/);
    const restoreModal = schedule.slice(schedule.indexOf("<Dialog open={!!backupToImport}"));
    expect(restoreModal).not.toContain("schedule-dialog");
  });

  it("keeps inverse text and header pairs above 4.5:1 in all six printer themes, including current-row hover", () => {
    const rgb = (hex: string) => {
      const expanded = hex.length === 4 ? `#${[...hex.slice(1)].map(channel => channel + channel).join("")}` : hex;
      return [1, 3, 5].map(offset => Number.parseInt(expanded.slice(offset, offset + 2), 16) / 255);
    };
    const luminance = (color: number[]) => color.reduce((sum, channel, index) => sum + (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index], 0);
    const contrast = (first: number[], second: number[]) => {
      const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b);
      return (high + 0.05) / (low + 0.05);
    };
    for (const printer of ["a1", "a1-rosa", "p1s"]) {
      for (const theme of ["dark", "light"]) {
        const palette = cssRule(`html .schedule-queue-${printer}[data-table-theme="${theme}"]`);
        const token = (name: string) => rgb(palette.match(new RegExp(`${name}:(#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?)`))![1]);
        const accent = token("--schedule-accent");
        const ink = token("--schedule-on-accent");
        const header = token("--schedule-header");
        const headerInk = token("--schedule-header-text");
        expect(contrast(ink, accent), `${printer} ${theme} current row/chips`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(headerInk, header), `${printer} ${theme} table header`).toBeGreaterThanOrEqual(4.5);
        const hover = accent.map((channel, index) => channel * 0.94 + ink[index] * 0.06);
        expect(contrast(ink, hover), `${printer} ${theme} current-row hover`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("uses contrasting filled printer filters, order chips and keyboard focus on the current row", () => {
    const selectedFilter = cssRule(".schedule-filters button.selected");
    expect(selectedFilter).toContain("color:var(--schedule-filter-ink)");
    expect(selectedFilter).toContain("background:var(--schedule-filter-accent)");
    for (const printer of ["a1", "a1-rosa", "p1s"]) {
      expect(cssRule(`.schedule-filters button[data-printer="${printer}"]`)).toContain("--schedule-filter-accent:");
      expect(cssRule(`html.light .schedule-filters button[data-printer="${printer}"]`)).toContain("--schedule-filter-ink:#fff;");
    }
    expect(cssRule(".schedule-order b")).toContain("background:var(--schedule-accent)");
    expect(cssRule(".schedule-order b")).toContain("color:var(--schedule-on-accent)");
    expect(cssRule(".schedule-table tbody tr.is-current .schedule-current-checkbox input:focus-visible")).toContain("outline-color:var(--schedule-on-accent)");
  });

  it("shares exactly the same printer palette between each modal and queue in both themes", () => {
    for (const prefix of ["", "html.light "]) {
      for (const printer of ["a1", "a1-rosa", "p1s"]) {
        const modal = cssRule(`${prefix}.schedule-dialog-${printer}`);
        const queue = prefix ? cssRule(`html .schedule-queue-${printer}[data-table-theme="light"]`) : cssRule(`html .schedule-queue-${printer}[data-table-theme="dark"]`);
        expect(modal).not.toBe("");
        expect(modal).toBe(queue);
      }
    }
  });

  it("routes local storage, cross-tab updates and imported legacy backups through the lossless schedule migration", () => {
    expect(schedule).toContain("migratePrintSchedule(parsed)");
    expect(schedule).toContain("if (migrated) setSchedule(migrated)");
    expect(schedule).toContain("setBackupToImport(migrated)");
    expect(schedule).not.toContain("isPrintSchedule(parsed)");
  });

  it("keeps the four printer filters in a readable two-column mobile grid without breaking machine names", () => {
    expect(stylesheet).toMatch(/@media \(max-width:600px\)[\s\S]*?\.schedule-filters \{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
    expect(stylesheet).toMatch(/\.schedule-filters button \{[^}]*min-width:0;[^}]*white-space:nowrap;/);
  });

  it("toggles exclusively between the three-printer dashboard and the existing task queues", () => {
    expect(schedule).toContain("const [showStatusDashboard, setShowStatusDashboard] = useState(false)");
    expect(schedule).toContain('aria-pressed={showStatusDashboard} aria-controls="schedule-visualization"');
    expect(schedule).toContain("onClick={() => setShowStatusDashboard(current => !current)}");
    expect(schedule).toContain('{showStatusDashboard ? "Mostrar tarefas" : "Ocultar tarefas"}');
    expect(schedule).toContain('<div id="schedule-visualization" className="schedule-visualization">');
    expect(schedule).toContain('{showStatusDashboard ? <section className="schedule-mini-dashboard"');
    expect(schedule).toContain(': <>\n    {computed.filter(queue => filter === "all" || queue.printerId === filter).map(queue => {');
    expect(schedule).not.toContain("schedule-explanation");
    expect(schedule).not.toContain("Clique no início para editar · O término é calculado pela duração");

    const dashboard = schedule.match(/<section className="schedule-mini-dashboard"[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(dashboard).toContain("{computed.map(queue => {");
    expect(dashboard).toContain("className=\"schedule-mini-card-name\">{queue.name}");
    expect(dashboard).toContain('className="schedule-mini-progress-track" role="progressbar"');
    expect(dashboard).toContain("data-printer={queue.printerId}");
    expect(dashboard).toContain("data-table-theme={tableTheme}");
    expect(dashboard).toContain("const progress = getQueueProgress(queue, queue.scheduled, clockNow);");
    expect(dashboard).toContain("const lastCompletedPrint = progress.lastCompletedPrint;");
    expect(dashboard).toContain("const dashboardPrint = progress.currentPrint ?? progress.unmarkedCurrentPrint ?? progress.nextPrint ?? (progress.queueComplete ? lastCompletedPrint : null);");
    expect(dashboard).toContain("const isPrintComplete = progress.queueComplete && !!lastCompletedPrint;");
    expect(dashboard).toContain("progress.unmarkedCurrentPrint");
    expect(dashboard).toContain('isPrintComplete && <span className="schedule-mini-completed-badge"><CheckCircle2 size={13} aria-hidden="true" /> Impressão concluída');
    expect(dashboard).not.toContain("printStateLabel");
    expect(dashboard).toContain("const progressPercent = progress.currentPrint || progress.unmarkedCurrentPrint ? Math.round(progress.progressPercent) : progress.nextPrint ? 0 : progress.queueComplete && lastCompletedPrint ? 100 : 0;");
    expect(dashboard).not.toContain("Impressão atual");
    expect(dashboard).not.toContain("schedule-mini-print-state");
    expect(dashboard).toContain('className="schedule-mini-print-title" title={dashboardPrint.productName}>{dashboardPrint.productName}');
    expect(dashboard).toContain('aria-valuetext={`${progressPercent}% concluído · ${progress.countdownLabel}`}');
    expect(dashboard).toContain('className="schedule-mini-countdown">{progress.countdownLabel}');
    expect(dashboard).toContain('className="schedule-mini-percent">{progressPercent}%');
    expect(dashboard).not.toContain("<small>");
    expect(dashboard).not.toContain("<p>");

    expect(cssRule(".schedule-mini-dashboard")).toContain("grid-template-columns:repeat(3,minmax(0,1fr))");
    expect(cssRule(".schedule-mini-card")).toContain("border-top:3px solid var(--schedule-accent)");
    expect(cssRule(".schedule-mini-print-title")).toContain("background:var(--schedule-accent)");
    expect(cssRule(".schedule-mini-print-title")).toContain("color:var(--schedule-on-accent)");
    expect(cssRule(".schedule-mini-print-title")).toContain("font-size:14px");
    expect(cssRule(".schedule-mini-percent")).toContain("font-size:15px");
    expect(cssRule(".schedule-mini-percent")).toContain("color:var(--schedule-accent)");
    expect(cssRule('.schedule-mini-card[data-queue-state="finished"]')).toContain("box-shadow");
    expect(cssRule(".schedule-mini-completed-badge")).toContain("color:var(--schedule-accent)");
    expect(stylesheet).toMatch(/@media \(prefers-reduced-motion:no-preference\)[\s\S]*?\.schedule-mini-card\[data-queue-state="finished"\] \{[^}]*animation:schedule-mini-complete/);
    expect(stylesheet).toContain("animation:schedule-mini-complete .28s");
    expect(stylesheet).toMatch(/@media \(prefers-reduced-motion:reduce\)[\s\S]*?\.schedule-mini-card\[data-queue-state="finished"\] \{[^}]*animation:none/);
    expect(cssRule(".schedule-mini-progress-track > span")).toContain("background:linear-gradient");
    expect(stylesheet).toMatch(/@media \(max-width:600px\)[\s\S]*?\.schedule-mini-dashboard \{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
    expect(stylesheet).toMatch(/@media \(max-width:600px\)[\s\S]*?\.schedule-mini-print-title \{[^}]*font-size:12\.5px/);
    expect(stylesheet).toMatch(/@media \(max-width:600px\)[\s\S]*?\.schedule-mini-percent \{[^}]*font-size:13px/);
    expect(stylesheet).toMatch(/@media \(max-width:600px\)[\s\S]*?\.schedule-tools \{[^}]*flex-wrap:wrap/);
    expect(stylesheet).toMatch(/@media \(max-width:600px\)[\s\S]*?\.schedule-tools \.schedule-view-toggle \{[^}]*flex:1 0 100%/);
  });

  it("uses the domain transfer logic before editing a moved job so manual current selections never become orphaned", () => {
    expect(schedule).toContain("const transferred = form.id ? moveJob(current, form.id, form.printerId, position) : current");
    expect(schedule).toContain("const queues = transferred.queues.map(queue =>");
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
    expect(cssRule(".schedule-preview .schedule-weekday")).toContain("color:var(--primary-foreground)");
    expect(cssRule(".schedule-preview .schedule-weekday")).toContain("background:var(--primary)");
    expect(cssRule(".schedule-preview .schedule-weekday")).toContain("border-color:var(--primary)");
    expect(cssRule(".schedule-form-error")).toContain("var(--destructive)");
    expect(cssRule(".schedule-dialog .schedule-form input:focus-visible")).toContain("border-color:var(--schedule-accent)");
    expect(cssRule(".schedule-dialog .schedule-form")).toContain("min-width:0");
    expect(stylesheet).toMatch(/@media\s*\(max-width:480px\)\s*\{\s*\.schedule-dialog \.schedule-preview \{[^}]*flex-direction:column/);
  });

  it("keeps each print's start independent when adding, editing, changing position or reordering", () => {
    expect(schedule).toContain("startAt: requestedStartAt");
    expect(schedule).toContain("const rememberStartAt = !form.id || originalQueue?.printerId !== form.printerId || originalStartAt !== requestedStartAt");
    expect(schedule).toContain("const startAt = defaultStartAtForNewJob(queue, Date.now())");
    expect(schedule).toContain("const startAt = form.id ? new Date(form.startAt).getTime() : defaultStartAtForNewJob(queue, Date.now())");
    expect(schedule).toContain("O início é independente; o término é calculado pela duração.");
    expect(schedule).toContain("Horários individuais por impressão");
    expect(schedule).toContain("getQueueProgress(queue, queue.scheduled, clockNow)");
    expect(schedule).toContain("Math.max(...queue.scheduled.map(job => job.endAt))");
    expect(schedule).not.toContain("Cada término dá início à próxima impressão");
    expect(schedule).toContain("Salvar alterações");
    expect(schedule).toContain("horários das demais tarefas preservados");
    expect(schedule).not.toContain("Salvar e recalcular");
    expect(schedule).not.toContain("Fila recalculada");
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
    expect(schedule).toContain("data-printer={item.id}");
    expect(schedule).toContain("data-queue-state={queueState}");
    expect(schedule).toContain("getQueueProgress(queue, queue.scheduled, clockNow)");
    expect(cssRule(".schedule-table th")).toContain("font-weight:800");
    expect(cssRule(".schedule-table th")).toContain("color:var(--schedule-header-text)");
    expect(cssRule(".schedule-table th")).toContain("background:var(--schedule-header)");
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
