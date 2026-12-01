import { describe, expect, it } from "vitest";
import { translator } from "@/i18n/core";
import { replaceConfirmText } from "./confirm";

const en = translator("en").t;

describe("the question before replacing a collection", () => {
  it("says the demo brings its own shelves, and that records added by hand can't come back", () => {
    expect(replaceConfirmText(en, "demo", "zero", 2)).toBe(
      "Your 2 records added by hand and your shelves are deleted, and this can't be undone. The demo comes with its own shelves.",
    );
  });

  it("never mentions Discogs when starting from scratch, on either side", () => {
    expect(replaceConfirmText(en, "zero", "demo", 998)).toBe(
      "Your 998 records and your shelves are replaced, including records you added by hand. You'll start with an empty shelf.",
    );
    expect(replaceConfirmText(en, "discogs", "zero", 1)).toBe(
      "Your 1 record added by hand and your shelves are deleted, and this can't be undone. You'll set up your shelves again for the new collection.",
    );
  });

  it("keeps the Discogs sentence between collections that come from Discogs", () => {
    expect(replaceConfirmText(en, "discogs", "demo", 1500)).toBe(
      "Your 1,500 records and your shelves are replaced, including records you added by hand. You'll set up your shelves again for the new collection. Nothing changes on Discogs.",
    );
    expect(replaceConfirmText(en, "demo", "discogs", 3)).toContain("The demo comes with its own shelves. Nothing changes on Discogs.");
  });

  it("doesn't count zero records", () => {
    expect(replaceConfirmText(en, "discogs", "zero", 0)).toBe("Your shelves are replaced. You'll set up your shelves again for the new collection.");
    expect(replaceConfirmText(en, "demo", "zero", 0)).toBe("Your shelves are replaced. The demo comes with its own shelves.");
  });

  it("reads in every language", () => {
    expect(replaceConfirmText(translator("es").t, "demo", "zero", 2)).toBe(
      "Se borran tus 2 discos agregados a mano y tus repisas, y esto no se puede deshacer. La demostración trae sus propias repisas.",
    );
    expect(replaceConfirmText(translator("pt").t, "discogs", "demo", 1)).toBe(
      "Seu 1 disco e suas estantes são substituídos, inclusive os discos que você adicionou à mão. Você vai montar as estantes de novo para a nova coleção. Nada muda no Discogs.",
    );
  });
});
