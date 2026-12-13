/**
 * Validade de documentos: o vencimento gera um prazo vinculado (área Prazos), com lembrete
 * antecipado. Mudar a data atualiza o mesmo prazo; tirar a validade apaga o prazo ainda aberto.
 */
import { getDb } from "../client";
import { emitChange } from "../../lib/events";
import { ValidationError } from "../../lib/util";
import { createDeadline, deleteDeadline, getDeadline, updateDeadline } from "./deadlines";
import { getItem } from "./items";
import { linkEntities } from "./relations";

const db = () => getDb();
export const REMIND_DAYS = [7, 30, 60] as const;

export interface DocExpiry {
  expiresOn: string;
  remindDays: number;
  deadlineId: string | null;
}

export async function getExpiry(itemId: string): Promise<DocExpiry | null> {
  const [r] = await db().select<{ expires_on: string; remind_days: number; deadline_id: string | null }>("SELECT * FROM doc_expiry WHERE item_id = ?", [itemId]);
  return r ? { expiresOn: r.expires_on, remindDays: Number(r.remind_days), deadlineId: r.deadline_id } : null;
}

export async function setExpiry(itemId: string, expiresOn: string | null, remindDays = 30): Promise<void> {
  const cur = await getExpiry(itemId);
  if (!expiresOn) {
    if (cur?.deadlineId) {
      const d = await getDeadline(cur.deadlineId);
      if (d && !d.doneAt) await deleteDeadline(cur.deadlineId);
    }
    await db().execute("DELETE FROM doc_expiry WHERE item_id = ?", [itemId]);
    emitChange("documents");
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) throw new ValidationError("Data de vencimento inválida.");
  if (!REMIND_DAYS.includes(remindDays as (typeof REMIND_DAYS)[number])) throw new ValidationError("Antecedência inválida.");
  const item = await getItem(itemId);
  if (!item) throw new ValidationError("Documento não encontrado.");
  const fields = { title: `Vence: ${item.title || "documento"}`, dueAt: `${expiresOn}T09:00`, remindMinutesBefore: remindDays * 24 * 60 };
  let deadlineId = cur?.deadlineId && (await getDeadline(cur.deadlineId)) ? cur.deadlineId : null;
  if (deadlineId) await updateDeadline(deadlineId, fields);
  else {
    deadlineId = (await createDeadline({ ...fields, description: "Prazo criado pela validade do documento." })).id;
    await linkEntities({ type: "item", id: itemId }, { type: "deadline", id: deadlineId });
  }
  await db().execute(
    `INSERT INTO doc_expiry (item_id, expires_on, remind_days, deadline_id) VALUES (?, ?, ?, ?)
     ON CONFLICT (item_id) DO UPDATE SET expires_on = excluded.expires_on, remind_days = excluded.remind_days, deadline_id = excluded.deadline_id`,
    [itemId, expiresOn, remindDays, deadlineId],
  );
  emitChange("documents");
}

/** Documentos que vencem até `until` (para a lista de Documentos). */
export async function expiringDocs(until: string): Promise<{ itemId: string; title: string; expiresOn: string }[]> {
  return db().select<{ itemId: string; title: string; expiresOn: string }>(
    `SELECT e.item_id AS itemId, i.title, e.expires_on AS expiresOn FROM doc_expiry e JOIN items i ON i.id = e.item_id
     WHERE i.archived_at IS NULL AND e.expires_on <= ? ORDER BY e.expires_on`,
    [until],
  );
}
