import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  calculateBudget,
  CUSTOM_BUDGET_INPUT,
  DEFAULT_BUDGET_INPUT,
  createCleanBudgetInput,
  migrateSpreadsheetSales,
  ZERO_BUDGET_RESULT,
} from "../shared/budget";

const home = readFileSync(resolve("client/src/pages/Home.tsx"), "utf8");
const clearBudgetStart = home.indexOf("const clearBudget =");
const clearBudgetEnd = home.indexOf("const addToSpreadsheet", clearBudgetStart);
const clearBudgetSource = home.slice(clearBudgetStart, clearBudgetEnd);
const budgetFunctionSource = (start: string, end: string) => {
  const startIndex = home.indexOf(start);
  return home.slice(startIndex, home.indexOf(end, startIndex));
};
const addToSpreadsheetSource = budgetFunctionSource(
  "const addToSpreadsheet =",
  "const removeSpreadsheetItem =",
);

describe("budget initialization contract", () => {
  it("keeps store and custom default identities empty without changing their numeric defaults", () => {
    expect(DEFAULT_BUDGET_INPUT.productId).toBe("");
    expect(DEFAULT_BUDGET_INPUT.productName).toBe("");
    expect(CUSTOM_BUDGET_INPUT.productId).toBe("");
    expect(CUSTOM_BUDGET_INPUT.productName).toBe("");
    expect(DEFAULT_BUDGET_INPUT).toMatchObject({
      plateCosts: [0],
      packagingCost: 3.44,
      mkp: 130,
      lossPercentage: 10,
      depreciationPercentage: 3,
      maintenancePercentage: 2,
      shopeePercentage: 14,
      shopeeFixedFee: 4,
    });
    expect(CUSTOM_BUDGET_INPUT).toMatchObject({
      plateCosts: [0],
      packagingCost: 3.44,
      mkp: 150,
      lossPercentage: 30,
      depreciationPercentage: 3,
      maintenancePercentage: 2,
      shopeePercentage: 14,
      shopeeFixedFee: 4,
    });
  });

  it("exports an all-zero result covering every BudgetResult field", () => {
    const fields = [
      "materialCost",
      "costWithOtherExpenses",
      "lossCost",
      "depreciationCost",
      "maintenanceCost",
      "operationalCost",
      "priceBeforeShopee",
      "shopeeFee",
      "suggestedPrice",
      "directProfit",
      "shopeeProfit",
    ] as const;

    expect(Object.keys(ZERO_BUDGET_RESULT).sort()).toEqual([...fields].sort());
    for (const field of fields) expect(ZERO_BUDGET_RESULT[field]).toBe(0);
  });

  it("initializes BudgetView from clean store input, packaging defaults, and zero result", () => {
    expect(home).toContain('useState<BudgetInput>(() => createCleanBudgetInput("store"))');
    expect(home).toContain('useState(String(createCleanBudgetInput("store").packagingCost))');
    expect(home).toContain("useState<BudgetResult>(ZERO_BUDGET_RESULT)");
    expect(home).toContain("packagingDraft");
  });

  it("resets identity, inputs, draft, and result when changing mode or restoring defaults", () => {
    expect(home).toMatch(/const switchBudgetMode[\s\S]*?createCleanBudgetInput\(nextMode\)/);
    expect(home).toMatch(/const switchBudgetMode[\s\S]*?setResult\(ZERO_BUDGET_RESULT\)/);
    expect(home).toMatch(/const restoreDefaults[\s\S]*?createCleanBudgetInput\(budgetMode\)/);
    expect(home).toMatch(/const restoreDefaults[\s\S]*?setResult\(ZERO_BUDGET_RESULT\)/);
    expect(home).toMatch(/const switchBudgetMode[\s\S]*?setPackagingDraft\([^\n]*packagingCost/);
    expect(home).toMatch(/const restoreDefaults[\s\S]*?setPackagingDraft\([^\n]*packagingCost/);
  });

  it("clears only the budget state, including visible Shopee feedback and plate animation state", () => {
    expect(clearBudgetSource).toContain("createCleanBudgetInput(budgetMode)");
    expect(clearBudgetSource).toContain("setResult(ZERO_BUDGET_RESULT)");
    for (const reset of [
      "setShowShopeePrice(false)",
      'setSpreadsheetError("")',
      "setFocusedPlateIndex(null)",
      "setPlateAnimation(null)",
      "setIsClearing(true)",
    ]) {
      expect(clearBudgetSource).toContain(reset);
    }
    expect(clearBudgetSource).toContain("window.clearTimeout(plateAnimationTimer.current)");
    expect(clearBudgetSource).not.toMatch(/setSpreadsheet\(\[\]\)/);
    expect(clearBudgetSource).not.toMatch(/localStorage\.removeItem\([^)]*spreadsheet/);
  });

  it("keeps explicit calculation on the normal formula and spreadsheet migration independent", () => {
    const input = {
      ...createCleanBudgetInput("store"),
      plateCosts: [20],
    };
    const result = calculateBudget(input);
    expect(result.materialCost).toBe(20);
    expect(result.suggestedPrice).toBeGreaterThan(0);
    expect(result).not.toEqual(ZERO_BUDGET_RESULT);

    const migrated = migrateSpreadsheetSales([
      { productId: "7", productName: "Peça", salePrice: result.suggestedPrice },
    ]);
    expect(migrated.items).toHaveLength(1);
    expect(migrated.items[0].productId).toBe("7");
    expect(migrated.items[0].productName).toBe("Peça");
    expect(migrated.items[0].salePriceBasis).toBe("direct");
  });

  it("invalidates stale price results after edits and requires an explicit current calculation before saving", () => {
    expect(home).toMatch(
      /const invalidateBudgetCalculation = \(\) => \{[\s\S]*?setResult\(ZERO_BUDGET_RESULT\);[\s\S]*?setHasCalculated\(false\);/
    );

    for (const [start, end] of [
      ["const updateNumber =", "const updatePackaging ="],
      ["const updatePackaging =", "const updatePlate ="],
      ["const updatePlate =", "const normalizePlate ="],
      ["const addPlate =", "const duplicatePlate ="],
      ["const duplicatePlate =", "const removePlate ="],
      ["const removePlate =", "const calculate ="],
    ]) {
      expect(budgetFunctionSource(start, end)).toContain("invalidateBudgetCalculation()");
    }

    expect(addToSpreadsheetSource).toMatch(
      /if \(!hasCalculated\)[\s\S]*?Calcule o orçamento atualizado antes de adicionar à planilha/
    );
  });
});
