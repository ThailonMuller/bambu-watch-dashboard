import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const component = readFileSync(resolve("client/src/pages/PrintSchedule.tsx"), "utf8");
const stylesheet = readFileSync(resolve("client/src/index.css"), "utf8");

function cssRule(selector: string): string {
  const rules = [...stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  return rules.find(([, selectors]) => selectors.split(",").map(item => item.trim()).includes(selector))?.[2] ?? "";
}

describe("current print progress and manual selection", () => {
  it("removes the unnecessary after-order label from the start-time cell", () => {
    expect(component).not.toContain("schedule-linked");
    expect(component).not.toContain("após #");
    expect(stylesheet).not.toContain(".schedule-linked");
    expect(component).toMatch(/<td><button type="button" className="schedule-start-display"/);
  });

  it("replaces the queue-start title and reference subtitle with current print progress", () => {
    expect(component).toContain("className=\"schedule-current-progress\"");
    expect(component).toContain("Impressão atual");
    expect(component).not.toContain("Este horário é a referência para todas as impressões.");
    expect(component).not.toContain("<strong>Início da fila</strong>");
    expect(component).toContain("formatRemainingTime(currentRemainingMs!)");
  });

  it("updates the clock every second and exposes the progress bar to assistive technology", () => {
    expect(component).toContain("setInterval(() => setClockNow(Date.now()), 1000)");
    expect(component).toContain("window.clearInterval(timer)");
    expect(component).toMatch(/role="progressbar"[\s\S]*?aria-valuemin=\{0\}[\s\S]*?aria-valuemax=\{100\}[\s\S]*?aria-valuenow=\{Math\.round\(progressPercent\)\}/);
    expect(component).toContain("aria-valuetext={countdownLabel}");
  });

  it("automatically highlights exactly the selected active job and announces it on the row", () => {
    expect(component).toContain("selectCurrentPrint(queue, queue.scheduled, clockNow)");
    expect(component).toContain('currentPrint?.id === job.id ? "is-current" : ""');
    expect(component).toContain('aria-current={currentPrint?.id === job.id ? "true" : undefined}');
    expect(cssRule(".schedule-table tbody tr.is-current > td:first-child")).toContain("var(--schedule-accent)");
  });

  it("offers a concise confirmation checkbox with one selected print per queue", () => {
    expect(component).toContain("className=\"schedule-current-checkbox\"");
    expect(component).toContain("<span>Atual</span>");
    expect(component).toContain('type="checkbox" checked={currentPrint?.id === job.id}');
    expect(component).toContain("setCurrentPrint(queue.printerId, job.id, event.currentTarget.checked)");
    expect(component).toContain("Impressão atual: ${job.productName}");
    expect(cssRule(".schedule-current-checkbox input:focus-visible")).toContain("outline");
  });

  it("allows clearing the current mark and explicitly resuming automatic detection", () => {
    expect(component).toContain("currentJobId: selected ? jobId : null");
    expect(component).toContain("delete automaticQueue.currentJobId");
    expect(component).toContain(">Automático</button>");
    expect(component).toContain("title=\"Voltar a identificar automaticamente pelo horário\"");
  });

  it("uses queue-scoped accent tokens and keeps the remaining-time bar responsive", () => {
    expect(cssRule(".schedule-current-progress")).toContain("min-width:0");
    expect(cssRule(".schedule-progress-track")).toContain("border-radius:99px");
    expect(cssRule(".schedule-progress-track > span")).toContain("transition:width 400ms linear");
    expect(stylesheet).toMatch(/@media\s*\(max-width:600px\)[\s\S]*?\.schedule-current-progress\s*\{[^}]*flex-basis:100%/);
    expect(cssRule(".schedule-current-checkbox input:checked")).toContain("background:var(--schedule-accent)");
  });
});
