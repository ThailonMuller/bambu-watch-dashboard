import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import FilamentSpoolCard from "../client/src/components/FilamentSpoolCard";

Object.assign(globalThis, { React });

const home = readFileSync(resolve("client/src/pages/Home.tsx"), "utf8");
const cardSource = readFileSync(
  resolve("client/src/components/FilamentSpoolCard.tsx"),
  "utf8"
);
const stylesheet = readFileSync(resolve("client/src/index.css"), "utf8");

const item = {
  id: 42,
  name: "PLA violeta",
  material: "PLA",
  manufacturer: "Bambu Lab",
  color: "#8f77f4",
  grams: 100,
  lowThreshold: 50,
};

function renderCard(isEntering: boolean) {
  return renderToStaticMarkup(
    React.createElement(FilamentSpoolCard, {
      item,
      relatedDebits: [],
      relatedHistory: [],
      onSave: () => undefined,
      onDelete: () => undefined,
      isEntering,
    })
  );
}

describe("filament add entry animation contract", () => {
  it("tracks the newly created filament id and clears it after exactly 460ms", () => {
    expect(home).toMatch(
      /const\s+\[animatingFilamentId,\s*setAnimatingFilamentId\]\s*=\s*useState<number\s*\|\s*null>\(null\)/
    );
    expect(home).toMatch(/const addFilament[\s\S]*?const id = Date\.now\(\)/);
    expect(home).toMatch(/const addFilament[\s\S]*?setAnimatingFilamentId\(id\)/);
    expect(home).toMatch(/const addFilament[\s\S]*?setTimeout\(\(\) => setAnimatingFilamentId\(null\), 460\)/);
    expect(home).toMatch(/const addFilament[\s\S]*?id, name: newFilament\.name\.trim\(\)/);
  });

  it("passes only the matching item id to FilamentSpoolCard", () => {
    expect(home).toMatch(
      /const renderFilamentCard = \(item: FilamentItem\)[\s\S]*?<FilamentSpoolCard[\s\S]*?isEntering=\{animatingFilamentId === item\.id\}/
    );
    expect(cardSource).toMatch(/type FilamentSpoolCardProps = \{[\s\S]*?isEntering\?: boolean/);
  });

  it("renders the entering class and decorative ring only when requested", () => {
    const entering = renderCard(true);
    const ordinary = renderCard(false);

    expect(entering).toContain("filament-spool-card-entering");
    expect(entering).toContain('class="filament-card-entry-ring"');
    expect(entering).toContain('aria-hidden="true"');
    expect(ordinary).not.toContain("filament-spool-card-entering");
    expect(ordinary).not.toContain("filament-card-entry-ring");
  });

  it("animates opacity/filter and the entry contour without changing the card grid", () => {
    expect(stylesheet).toContain(".filament-spool-card-entering");
    expect(stylesheet).toContain(".filament-card-entry-ring");
    expect(stylesheet).toMatch(/\.filament-spool-card-entering[\s\S]*?animation:[^;]*(?:filament-card-entry|filament-spool-entry)/);
    expect(stylesheet).toMatch(/\.filament-card-entry-ring[\s\S]*?animation:[^;]*(?:filament-card-entry|filament-spool-entry)/);
    expect(stylesheet).toMatch(/@keyframes\s+(?:filament-card-entry|filament-spool-entry)/);
    expect(stylesheet).toMatch(/\.filament-spool-card-entering[\s\S]*?opacity/);
    expect(stylesheet).toMatch(/\.filament-spool-card-entering[\s\S]*?filter/);
    expect(stylesheet).toMatch(/\.filament-card-entry-ring[\s\S]*?pointer-events\s*:\s*none/);
    expect(stylesheet).toMatch(
      /\.filament-stock-grid\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(112px,\s*1fr\)\);/
    );
    expect(stylesheet).not.toMatch(/\.filament-spool-card-entering[^{}]*grid-template-columns/);
    expect(stylesheet).not.toMatch(/\.filament-card-entry-ring[^{}]*grid-template-columns/);
  });

  it("keeps the entry effect disabled for reduced motion and preserves mobile grid rules", () => {
    expect(stylesheet).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.filament-spool-card-entering[\s\S]*?animation\s*:\s*none/
    );
    expect(stylesheet).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.filament-card-entry-ring[\s\S]*?animation\s*:\s*none/
    );
    expect(stylesheet).toMatch(
      /@media\s*\(max-width:\s*1000px\)[\s\S]*?\.filament-stock-grid\s*\{[^}]*grid-template-columns\s*:\s*1fr/
    );
    expect(stylesheet).toMatch(
      /@media\s*\(max-width:\s*600px\)[\s\S]*?\.filament-stock-grid\s*\{[^}]*grid-template-columns\s*:\s*1fr/
    );
  });
});
