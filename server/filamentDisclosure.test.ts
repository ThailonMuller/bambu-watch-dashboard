import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const home = readFileSync(resolve("client/src/pages/Home.tsx"), "utf8");
const stylesheet = readFileSync(resolve("client/src/index.css"), "utf8");
const collapsibleUi = readFileSync(
  resolve("client/src/components/ui/collapsible.tsx"),
  "utf8"
);

function findCssRule(styles: string, selector: string): string {
  for (const match of styles.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]
      .split(",")
      .map((part) => part.trim());
    if (
      selectors.some(
        (part) => part === selector || part.endsWith(` ${selector}`)
      )
    ) {
      return match[2];
    }
  }
  return "";
}

function findBlock(
  styles: string,
  atRule: RegExp,
  requiredContent = ""
): string {
  for (const match of styles.matchAll(new RegExp(atRule.source, "g"))) {
    const open = styles.indexOf("{", match.index + match[0].length);
    if (open < 0) continue;

    let depth = 0;
    for (let index = open; index < styles.length; index += 1) {
      if (styles[index] === "{") depth += 1;
      if (styles[index] === "}") {
        depth -= 1;
        if (depth === 0) {
          const block = styles.slice(open + 1, index);
          if (!requiredContent || block.includes(requiredContent)) {
            return block;
          }
          break;
        }
      }
    }
  }
  return "";
}

function getFilamentFilterToolbar(): string {
  const start = home.indexOf('<div className="filament-filter-toolbar"');
  if (start < 0) return "";
  const end = home.indexOf("</div>", start);
  return end < 0 ? "" : home.slice(start, end + "</div>".length);
}

describe("filament add disclosure", () => {
  it("starts closed and controls a mounted Radix Collapsible to preserve the draft", () => {
    expect(home).toMatch(
      /const\s*\[\s*isFilamentFormOpen\s*,\s*setIsFilamentFormOpen\s*\]\s*=\s*useState\s*(?:<boolean>)?\s*\(\s*false\s*\)/
    );

    const rootTag = home.match(/<Collapsible\b[^>]*>/)?.[0] ?? "";
    expect(rootTag).toContain("open={isFilamentFormOpen}");
    expect(rootTag).toContain("onOpenChange={setIsFilamentFormOpen}");
    expect(rootTag).toContain("asChild");
    expect(home).toMatch(
      /<Collapsible\b[^>]*>\s*<section className="filament-add-card">/
    );

    const contentTag = home.match(/<CollapsibleContent\b[^>]*>/)?.[0] ?? "";
    expect(contentTag).toMatch(/\bforceMount\b/);
    expect(stylesheet).toMatch(
      /\.filament-add-content\[data-state="closed"\]\s*\{[^}]*display\s*:\s*none/
    );
  });

  it("uses Radix semantics for an accessible button trigger and controlled content", () => {
    expect(home).toContain(
      'import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";'
    );
    expect(collapsibleUi).toContain(
      'import * as CollapsiblePrimitive from "@radix-ui/react-collapsible";'
    );
    expect(collapsibleUi).toContain(
      "<CollapsiblePrimitive.CollapsibleTrigger"
    );
    expect(collapsibleUi).toContain(
      "<CollapsiblePrimitive.CollapsibleContent"
    );
    expect(collapsibleUi).toContain("{...props}");

    const trigger = home.match(/<CollapsibleTrigger\b[^>]*>([\s\S]*?)<\/CollapsibleTrigger>/)?.[0] ?? "";
    expect(trigger).toContain("asChild");
    expect(trigger).toContain('<button type="button"');
    expect(trigger).toContain('aria-label="Adicionar filamento"');
    expect(trigger).toContain("<span>Adicionar filamento</span>");
    expect(trigger).toContain('className="filament-add-chevron"');
    expect(trigger).toContain('aria-hidden="true"');
  });

  it("starts the stock filters collapsed and keeps all controls inside an accessible Radix disclosure", () => {
    expect(home).toMatch(
      /const\s*\[\s*isFilamentFiltersOpen\s*,\s*setIsFilamentFiltersOpen\s*\]\s*=\s*useState\s*\(\s*false\s*\)/
    );
    const disclosureStart = home.indexOf(
      '<Collapsible open={isFilamentFiltersOpen}'
    );
    const disclosureEnd = home.indexOf("</Collapsible>", disclosureStart);
    const disclosure =
      disclosureStart < 0 || disclosureEnd < 0
        ? ""
        : home.slice(disclosureStart, disclosureEnd + "</Collapsible>".length);
    expect(disclosure).toContain("onOpenChange={setIsFilamentFiltersOpen}");
    expect(disclosure).toContain("<CollapsibleTrigger asChild>");
    expect(disclosure).toContain('aria-label="Filtros das bobinas"');
    expect(disclosure).toContain("<span>Filtros</span>");
    expect(disclosure).toContain("filtersAreActive &&");
    expect(disclosure).toContain('className="filament-filter-active-indicator">Ativos</span>');
    expect(disclosure).toContain(
      '<CollapsibleContent forceMount className="filament-filter-content">'
    );
    expect(disclosure).toContain('className="filament-filter-toolbar"');
    expect(stylesheet).toMatch(
      /\.filament-filter-content\[data-state="closed"\]\s*\{[^}]*display\s*:\s*none/
    );
  });

  it("keeps the draft in component state and places the existing form inside the collapsible content", () => {
    const componentStart = home.indexOf("function FilamentsView()");
    const draftState = home.indexOf(
      "const [newFilament, setNewFilament] = useState",
      componentStart
    );
    const contentStart = home.indexOf("<CollapsibleContent", componentStart);
    const contentEnd = home.indexOf("</CollapsibleContent>", contentStart);
    const content =
      contentStart < 0 || contentEnd < 0
        ? ""
        : home.slice(contentStart, contentEnd);

    expect(componentStart).toBeGreaterThanOrEqual(0);
    expect(draftState).toBeGreaterThan(componentStart);
    expect(draftState).toBeLessThan(contentStart);
    expect(content).toContain('className="filament-add-content"');
    expect(content).toContain("filament-card-heading-description");
    expect(content).toContain('className="filament-form-grid"');
    for (const label of [
      "Nome do filamento",
      "Material",
      "Fabricante",
      "Quantidade (g)",
      "Avisar abaixo de (g)",
      "Cor da bobina",
    ]) {
      expect(content).toContain(label);
    }
    expect(content).toContain("value={newFilament.name}");
    expect(content).toContain("setNewFilament");
    expect(content).toContain("Adicionar ao estoque");
  });

  it("keeps all six stock filters in order and uses only a select for tone grouping", () => {
    const toolbar = getFilamentFilterToolbar();
    expect(toolbar).not.toBe("");
    const orderedLabels = [
      'aria-label="Ordenar por nome"',
      'aria-label="Ordenar por cor"',
      'aria-label="Filtrar por tipo"',
      'aria-label="Filtrar por peso"',
      'aria-label="Filtrar por fabricante"',
      'aria-label="Agrupar por tons"',
    ];
    let previousIndex = -1;
    for (const label of orderedLabels) {
      const index = toolbar.indexOf(label);
      expect(index).toBeGreaterThan(previousIndex);
      previousIndex = index;
    }

    expect(toolbar.match(/<select\b/g) ?? []).toHaveLength(6);
    expect(toolbar).not.toMatch(/type\s*=\s*["']checkbox["']/i);
    expect(toolbar).not.toContain("Agrupar por tons da mesma cor");

    const groupingIndex = toolbar.indexOf('aria-label="Agrupar por tons"');
    const groupingStart = toolbar.lastIndexOf(
      '<label className="filament-filter-field">',
      groupingIndex
    );
    const groupingEnd = toolbar.indexOf("</label>", groupingIndex);
    const groupingField =
      groupingStart < 0 || groupingEnd < 0
        ? ""
        : toolbar.slice(groupingStart, groupingEnd);
    expect(groupingField).toContain("<span>Agrupar por tons</span>");
    expect(groupingField).toContain('<select aria-label="Agrupar por tons"');
    expect(groupingField).toContain(
      'value={groupByColorTone ? "tones" : "all"}'
    );
    expect(groupingField).toContain(
      'event.target.value === "tones"'
    );
    expect(groupingField).toContain('<option value="all">Todos</option>');
    expect(groupingField).toContain('<option value="tones">Por tons</option>');
  });

  it("resets tone grouping together with the other stock filters", () => {
    const reset =
      home.match(
        /const clearFilamentFilters\s*=\s*\(\)\s*=>\s*\{([\s\S]*?)\};/
      )?.[1] ?? "";
    expect(reset).toContain(
      "setFilamentFilters(defaultFilamentStockFilters)"
    );
    expect(reset).toContain("setGroupByColorTone(false)");
    expect(home).toMatch(
      /const\s*\[\s*groupByColorTone\s*,\s*setGroupByColorTone\s*\]\s*=\s*useState\s*\(\s*false\s*\)/
    );
  });

  it("styles the trigger like a heading, preserves focus indication and removes checkbox-specific styles", () => {
    const toggleStyle = findCssRule(stylesheet, ".filament-add-toggle");
    expect(toggleStyle).not.toBe("");
    expect(toggleStyle).toMatch(/display\s*:\s*flex\b/);
    expect(toggleStyle).toMatch(/align-items\s*:\s*center\b/);
    expect(toggleStyle).toMatch(/font(?:-size)?\s*:\s*(?:inherit|[^;]+(?:18px|1\.\d+em))/);
    expect(stylesheet).toMatch(
      /\.filament-add-toggle[^{}]*:focus-visible[^{}]*\{[^{}]*(?:outline|box-shadow)\s*:/s
    );
    expect(stylesheet).not.toContain(".filament-group-toggle");

    const baseToolbarStyle = findCssRule(
      stylesheet,
      ".filament-filter-toolbar"
    );
    expect(baseToolbarStyle).toMatch(
      /grid-template-columns\s*:\s*repeat\(6\s*,\s*minmax\(0\s*,\s*1fr\)\)/
    );
  });

  it("preserves the three-, two-, and one-column toolbar breakpoints and respects reduced motion when the chevron animates", () => {
    const responsiveRules = [
      {
        atRule: /@media\s*\(\s*max-width\s*:\s*1180px\s*\)/,
        columns: /grid-template-columns\s*:\s*repeat\(3\s*,\s*minmax\(0\s*,\s*1fr\)\)/,
      },
      {
        atRule: /@media\s*\(\s*max-width\s*:\s*720px\s*\)/,
        columns: /grid-template-columns\s*:\s*repeat\(2\s*,\s*minmax\(0\s*,\s*1fr\)\)/,
      },
      {
        atRule: /@media\s*\(\s*max-width\s*:\s*360px\s*\)/,
        columns:
          /grid-template-columns\s*:\s*(?:repeat\(1\s*,\s*minmax\(0\s*,\s*1fr\)\)|minmax\(0\s*,\s*1fr\))/,
      },
    ];
    for (const { atRule, columns } of responsiveRules) {
      const media = findBlock(
        stylesheet,
        atRule,
        ".filament-filter-toolbar"
      );
      expect(media).toContain(".filament-filter-toolbar");
      expect(media).toMatch(columns);
    }

    const chevronStyle = findCssRule(stylesheet, ".filament-add-chevron");
    if (/\b(?:transition|animation)\s*:/.test(chevronStyle)) {
      const reducedMotion = findBlock(
        stylesheet,
        /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/,
        ".filament-add-chevron"
      );
      expect(findCssRule(reducedMotion, ".filament-add-chevron")).toMatch(
        /(?:transition|animation)\s*:\s*none/
      );
    }
  });
});
