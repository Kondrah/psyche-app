import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as ex from "../src/db/repositories/docExpiry";
import { createItem } from "../src/db/repositories/items";
import { getDeadline, setDeadlineDone } from "../src/db/repositories/deadlines";
import { relatedTo } from "../src/db/repositories/relations";

beforeEach(async () => {
  await freshDb();
});

describe("documentos com validade", () => {
  it("vencimento cria um prazo vinculado com lembrete; mudar atualiza o mesmo; tirar apaga", async () => {
    const doc = await createItem({ kind: "document", title: "Passaporte" });
    await expect(ex.setExpiry(doc.id, "2027-13-40")).rejects.toThrow();
    await expect(ex.setExpiry(doc.id, "2027-05-10", 45)).rejects.toThrow();

    await ex.setExpiry(doc.id, "2027-05-10", 60);
    const e = (await ex.getExpiry(doc.id))!;
    const d = (await getDeadline(e.deadlineId!))!;
    expect(d).toMatchObject({ title: "Vence: Passaporte", dueAt: "2027-05-10T09:00", remindMinutesBefore: 60 * 1440 });
    expect((await relatedTo({ type: "item", id: doc.id })).some((r) => r.ref.id === d.id)).toBe(true);

    await ex.setExpiry(doc.id, "2027-06-01", 30);
    const e2 = (await ex.getExpiry(doc.id))!;
    expect(e2.deadlineId).toBe(d.id);
    expect((await getDeadline(d.id))?.dueAt).toBe("2027-06-01T09:00");
    expect((await ex.expiringDocs("2027-12-31")).map((x) => x.title)).toEqual(["Passaporte"]);

    await ex.setExpiry(doc.id, null);
    expect(await ex.getExpiry(doc.id)).toBeNull();
    expect(await getDeadline(d.id)).toBeNull();
  });

  it("prazo concluído não é apagado ao tirar a validade", async () => {
    const doc = await createItem({ kind: "document", title: "Garantia" });
    await ex.setExpiry(doc.id, "2026-12-01", 7);
    const id = (await ex.getExpiry(doc.id))!.deadlineId!;
    await setDeadlineDone(id, true);
    await ex.setExpiry(doc.id, null);
    expect(await getDeadline(id)).not.toBeNull();
  });
});
