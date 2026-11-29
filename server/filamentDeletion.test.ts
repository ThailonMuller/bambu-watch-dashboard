import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const card = readFileSync(
  resolve("client/src/components/FilamentSpoolCard.tsx"),
  "utf8"
);
const home = readFileSync(resolve("client/src/pages/Home.tsx"), "utf8");
const stylesheet = readFileSync(resolve("client/src/index.css"), "utf8");

const deleteHandlerStart = home.indexOf("const deleteFilament =");
const deleteHandlerEnd = home.indexOf("const addHistory", deleteHandlerStart);
const deleteHandler = home.slice(deleteHandlerStart, deleteHandlerEnd);

describe("filament deletion in the existing edit dialog", () => {
  it("shows the delete action and inline confirmation inside the single existing dialog", () => {
    expect(card).toContain('className="filament-detail-delete"');
    expect(card).toContain("Excluir bobina");
    expect(card).toContain('role="group" aria-labelledby="filament-delete-confirmation-title"');
    expect(card).toContain('id="filament-delete-confirmation-title">Excluir “{item.name}”?');
    expect(card).toContain("Confirmar exclusão");
    expect(card.match(/<DialogContent\b/g)).toHaveLength(1);
    expect(card).toContain("const [confirmingDelete, setConfirmingDelete] = useState(false)");
  });

  it("requires a second explicit click and offers a way back to editing", () => {
    expect(card).toContain("onClick={() => setConfirmingDelete(true)}");
    expect(card).toContain("onClick={() => setConfirmingDelete(false)}>Voltar à edição</button>");
    expect(card).toContain("onClick={confirmDelete}");
    expect(card).toContain("onDelete(item.id)");
  });

  it("removes the filament and linked debit rows while retaining consumption history", () => {
    expect(deleteHandler).toContain("setFilaments((current) => current.filter((item) => item.id !== id))");
    expect(deleteHandler).toContain("setDebits((current) => current.filter((debit) => !linkedDebitIds.has(debit.id)))");
    expect(deleteHandler).toContain("setNewDebit((current) => current.filamentId === String(id)");
    expect(deleteHandler).not.toContain("setHistory(");
    expect(home).toContain("onDelete={deleteFilament}");
  });

  it("explains linked-debit cleanup and preserves the consumption history", () => {
    expect(card).toContain("débito vinculado também será removido da lista atual");
    expect(card).toContain("débitos vinculados também serão removidos da lista atual");
    expect(card).toContain("O histórico de consumo será preservado.");
    expect(home).toContain("O histórico de consumo registrado foi preservado.");
  });

  it("styles confirmation and actions for focus, theme, and narrow screens", () => {
    expect(stylesheet).toContain(".filament-delete-confirmation {");
    expect(stylesheet).toContain(".filament-detail-form[hidden]");
    expect(stylesheet).toContain(".filament-delete-confirmation[hidden]");
    expect(stylesheet).toContain(".filament-detail-delete:focus-visible");
    expect(stylesheet).toContain("html.light .filament-delete-confirmation {");
    expect(stylesheet).toContain(".filament-detail-delete { grid-column: 1 / -1; width: 100%; }");
    expect(stylesheet).toContain(".filament-delete-confirmation-actions { grid-template-columns: 1fr; }");
  });
});
