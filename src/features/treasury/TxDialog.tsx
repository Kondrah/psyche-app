import { useEffect, useMemo, useState } from "react";
import { Paperclip, Repeat, Trash2, X } from "lucide-react";
import { createAttachment, getAttachment } from "../../db/repositories/attachments";
import {
  createRecurrence,
  createTransaction,
  deleteTransaction,
  getTransaction,
  TxInput,
  updateTransaction,
} from "../../db/repositories/finance";
import { today } from "../../lib/dates";
import { monthLabel, statementFor, TX_KIND_LABEL, TxKind, addMonths } from "../../lib/finance";
import { formatMoney, splitInstallments } from "../../lib/money";
import { native } from "../../services/native";
import { useFeedback } from "../../state/feedback";
import { PAYMENT_METHODS, Transaction } from "../../types/finance";
import { Modal } from "../../components/ui/Modal";
import { TagEditor } from "../../components/page/TagEditor";
import { RelationsPanel } from "../../components/relations/RelationsPanel";
import { MoneyInput, useFinRefs } from "./shared";

export interface TxDefaults {
  kind?: TxKind;
  amount?: number;
  accountId?: string | null;
  cardId?: string | null;
  statement?: string | null;
  description?: string;
  date?: string;
}

const KIND_ORDER: TxKind[] = ["expense", "income", "transfer", "card_payment", "refund"];

/** Diálogo de criação e edição de movimentações. Valida as mesmas regras do repositório. */
export function TxDialog({ id, defaults, onClose }: { id?: string | null; defaults?: TxDefaults; onClose: () => void }) {
  const refs = useFinRefs();
  const { fail, confirm, toast } = useFeedback();
  const [orig, setOrig] = useState<Transaction | null>(null);
  const [f, setF] = useState<TxInput>({
    kind: defaults?.kind ?? "expense",
    status: "cleared",
    amount: defaults?.amount ?? 0,
    date: defaults?.date ?? today(),
    description: defaults?.description ?? "",
    accountId: defaults?.accountId ?? null,
    cardId: defaults?.cardId ?? null,
    statement: defaults?.statement ?? null,
    categoryId: null,
    paymentMethod: null,
    notes: "",
    attachmentId: null,
  });
  const [installments, setInstallments] = useState(1);
  const [repeat, setRepeat] = useState<"" | "monthly" | "weekly" | "yearly">("");
  const [attName, setAttName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    getTransaction(id)
      .then((t) => {
        if (!t) return;
        setOrig(t);
        setF({ ...t });
      })
      .catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!f.attachmentId) return setAttName(null);
    getAttachment(f.attachmentId).then((a) => setAttName(a?.originalName ?? null), fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.attachmentId]);

  // Primeira conta como padrão para tipos que exigem conta.
  useEffect(() => {
    if (id || !refs.loaded) return;
    setF((p) => {
      if (p.accountId || p.cardId) return p;
      return { ...p, accountId: refs.accounts[0]?.id ?? null, cardId: p.kind === "card_payment" ? (refs.cards[0]?.id ?? null) : null };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refs.loaded]);

  const set = (patch: Partial<TxInput>) => setF((p) => ({ ...p, ...patch }));
  const card = refs.allCards.find((c) => c.id === f.cardId) ?? null;
  const usesSource = f.kind === "expense" || f.kind === "refund";
  const side = f.kind === "income" ? "income" : "expense";
  const cats = refs.categories.filter((c) => c.kind === side);
  const autoStatement = card && f.kind !== "card_payment" && f.date ? statementFor(f.date, card) : null;
  const statement = f.statement ?? autoStatement;
  const statementOptions = useMemo(() => {
    const base = statement ?? today().slice(0, 7);
    return Array.from({ length: 7 }, (_, i) => addMonths(base, i - 3));
  }, [statement]);

  const changeKind = (kind: TxKind) => {
    const patch: Partial<TxInput> = { kind, categoryId: null };
    if (kind === "income" || kind === "transfer") patch.cardId = null;
    if (kind === "income" || kind === "transfer" || kind === "card_payment") patch.accountId = f.accountId ?? refs.accounts[0]?.id ?? null;
    if (kind === "card_payment") {
      const c = f.cardId ? card : refs.cards[0];
      patch.cardId = c?.id ?? null;
      patch.statement = today().slice(0, 7);
      patch.accountId = c?.paymentAccountId ?? patch.accountId;
    } else patch.statement = null;
    if (kind === "transfer") patch.toAccountId = refs.accounts.find((a) => a.id !== patch.accountId)?.id ?? null;
    if (kind !== "expense") setInstallments(1);
    set(patch);
  };

  const sourceValue = f.cardId && usesSource ? `card:${f.cardId}` : f.accountId ? `acc:${f.accountId}` : "";
  const setSource = (v: string) => {
    const [t, sid] = v.split(":");
    set(t === "card" ? { cardId: sid, accountId: null, statement: null } : { accountId: sid, cardId: null, statement: null });
  };

  const attach = async () => {
    try {
      const file = await native.importAttachment();
      if (!file) return;
      const a = await createAttachment(file);
      set({ attachmentId: a.id });
    } catch (e) {
      fail(e, "Falha ao anexar");
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const input: TxInput = { ...f, statement: f.cardId ? statement : null };
      if (orig) {
        await updateTransaction(orig.id, { ...input, statement: f.statement === orig.statement && f.date === orig.date ? undefined : input.statement });
        toast("Movimentação atualizada.", "ok");
      } else if (repeat) {
        if (f.kind === "card_payment" || f.kind === "refund") throw new Error("Recorrência vale para receitas, despesas e transferências.");
        await createRecurrence({
          kind: f.kind as "income" | "expense" | "transfer",
          amount: f.amount,
          description: f.description,
          categoryId: f.categoryId ?? null,
          accountId: f.accountId ?? null,
          toAccountId: f.toAccountId ?? null,
          cardId: f.cardId ?? null,
          paymentMethod: f.paymentMethod ?? null,
          frequency: repeat,
          startDate: f.date,
          endDate: null,
        });
        toast("Recorrência criada. As próximas ocorrências aparecem como previstas.", "ok");
      } else {
        const ids = await createTransaction({ ...input, installments });
        toast(ids.length > 1 ? `${ids.length} parcelas registradas.` : "Movimentação registrada.", "ok");
      }
      onClose();
    } catch (e) {
      fail(e, "Não foi possível salvar");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!orig) return;
    let whole = false;
    if (orig.installmentGroup) {
      whole = await confirm({
        title: "Excluir todas as parcelas?",
        body: `Esta é a parcela ${orig.installmentNo}/${orig.installmentTotal}. Confirme para excluir a compra inteira; cancele para escolher excluir só esta.`,
        confirmLabel: "Excluir todas",
        danger: true,
      });
    }
    if (!whole && !(await confirm({ title: "Excluir movimentação?", body: `${orig.description || "Sem descrição"} · ${formatMoney(orig.amount)}`, confirmLabel: "Excluir", danger: true })))
      return;
    try {
      const n = await deleteTransaction(orig.id, whole);
      toast(n > 1 ? `${n} parcelas excluídas.` : "Movimentação excluída.");
      onClose();
    } catch (e) {
      fail(e);
    }
  };

  const noAccounts = refs.loaded && refs.accounts.length === 0 && refs.cards.length === 0;

  return (
    <Modal
      title={orig ? "Editar movimentação" : "Nova movimentação"}
      onClose={onClose}
      wide
      footer={
        <>
          {orig && (
            <button className="btn ghost" onClick={remove}>
              <Trash2 /> Excluir
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" onClick={save} disabled={saving || noAccounts}>
            Salvar
          </button>
        </>
      }
    >
      {noAccounts ? (
        <p className="muted">Cadastre uma conta ou um cartão antes de registrar movimentações (aba Contas ou Cartões).</p>
      ) : (
        <>
          <div className="seg wide" role="tablist" style={{ marginBottom: 16 }}>
            {KIND_ORDER.map((k) => (
              <button key={k} className={f.kind === k ? "on" : ""} onClick={() => changeKind(k)} disabled={!!orig?.installmentGroup && k !== "expense"}>
                {TX_KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <p className="kind-help">{KIND_HELP[f.kind]}</p>
          <div className="field-row">
            <div className="field">
              <label>Valor{installments > 1 ? " total" : ""}</label>
              <MoneyInput value={f.amount || null} onChange={(v) => set({ amount: v ?? 0 })} autoFocus />
            </div>
            <div className="field">
              <label>{f.cardId && usesSource ? "Data da compra" : "Data"}</label>
              <input className="input" type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} />
            </div>
            <div className="field">
              <label>Situação</label>
              <select className="select" value={f.status} onChange={(e) => set({ status: e.target.value as TxInput["status"] })}>
                <option value="cleared">Realizada</option>
                <option value="planned">Prevista</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label>Descrição</label>
            <input className="input" value={f.description} placeholder="Ex.: Supermercado, aluguel, salário…" onChange={(e) => set({ description: e.target.value })} />
          </div>

          <div className="field-row">
            {usesSource && (
              <div className="field">
                <label>Conta ou cartão</label>
                <select className="select" value={sourceValue} onChange={(e) => setSource(e.target.value)}>
                  <optgroup label="Contas">
                    {refs.accounts.map((a) => (
                      <option key={a.id} value={`acc:${a.id}`}>
                        {a.name}
                      </option>
                    ))}
                  </optgroup>
                  {refs.cards.length > 0 && (
                    <optgroup label="Cartões">
                      {refs.cards.map((c) => (
                        <option key={c.id} value={`card:${c.id}`}>
                          {c.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
            )}
            {(f.kind === "income" || f.kind === "transfer" || f.kind === "card_payment") && (
              <div className="field">
                <label>{f.kind === "income" ? "Conta que recebeu" : f.kind === "transfer" ? "Conta de origem" : "Conta pagadora"}</label>
                <select className="select" value={f.accountId ?? ""} onChange={(e) => set({ accountId: e.target.value || null })}>
                  <option value="">Escolha…</option>
                  {refs.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {f.kind === "transfer" && (
              <div className="field">
                <label>Conta de destino</label>
                <select className="select" value={f.toAccountId ?? ""} onChange={(e) => set({ toAccountId: e.target.value || null })}>
                  <option value="">Escolha…</option>
                  {refs.accounts
                    .filter((a) => a.id !== f.accountId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </div>
            )}
            {f.kind === "card_payment" && (
              <div className="field">
                <label>Cartão</label>
                <select className="select" value={f.cardId ?? ""} onChange={(e) => set({ cardId: e.target.value || null })}>
                  <option value="">Escolha…</option>
                  {refs.cards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {f.kind !== "transfer" && f.kind !== "card_payment" && (
              <div className="field">
                <label>Categoria</label>
                <select className="select" value={f.categoryId ?? ""} onChange={(e) => set({ categoryId: e.target.value || null })}>
                  <option value="">Sem categoria</option>
                  {cats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {f.cardId && (
            <div className="field-row">
              <div className="field">
                <label>{f.kind === "card_payment" ? "Fatura paga" : "Fatura"}</label>
                <select className="select" value={statement ?? ""} onChange={(e) => set({ statement: e.target.value })}>
                  {statementOptions.map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m)}
                      {m === autoStatement ? " (pelo ciclo do cartão)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              {f.kind === "expense" && !orig && (
                <div className="field">
                  <label>Parcelas</label>
                  <select className="select" value={installments} onChange={(e) => setInstallments(Number(e.target.value))}>
                    {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? "À vista" : `${n}× de ${formatMoney(splitInstallments(f.amount, n)[1] ?? 0)}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
          {!f.cardId && f.kind === "expense" && !orig && !repeat && (
            <div className="field">
              <label>Parcelas (carnê, boleto)</label>
              <select className="select" value={installments} onChange={(e) => setInstallments(Number(e.target.value))}>
                {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? "Pagamento único" : `${n}× mensais de ${formatMoney(splitInstallments(f.amount, n)[1] ?? 0)}`}
                  </option>
                ))}
              </select>
            </div>
          )}
          {orig?.installmentGroup && (
            <p className="muted small">
              Parcela {orig.installmentNo}/{orig.installmentTotal}. As alterações valem só para esta parcela.
            </p>
          )}

          <div className="field-row">
            <div className="field">
              <label>Forma de pagamento</label>
              <select className="select" value={f.paymentMethod ?? ""} onChange={(e) => set({ paymentMethod: e.target.value || null })}>
                <option value="">—</option>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </div>
            {!orig && (f.kind === "income" || f.kind === "expense" || f.kind === "transfer") && installments === 1 && (
              <div className="field">
                <label>
                  <Repeat size={12} /> Repetir
                </label>
                <select className="select" value={repeat} onChange={(e) => setRepeat(e.target.value as typeof repeat)}>
                  <option value="">Não repetir</option>
                  <option value="monthly">Todo mês</option>
                  <option value="weekly">Toda semana</option>
                  <option value="yearly">Todo ano</option>
                </select>
              </div>
            )}
          </div>
          <div className="field">
            <label>Observações</label>
            <textarea className="textarea" style={{ minHeight: 56 }} value={f.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} />
          </div>
          <div className="field">
            <label>Comprovante</label>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {f.attachmentId && attName ? (
                <span className="tag">
                  <Paperclip /> {attName}
                  <button onClick={() => set({ attachmentId: null })} aria-label="Remover comprovante">
                    <X />
                  </button>
                </span>
              ) : (
                <button className="btn small" onClick={attach}>
                  <Paperclip /> Anexar arquivo
                </button>
              )}
            </div>
          </div>
          {orig && (
            <div className="meta" style={{ gridTemplateColumns: "100px 1fr" }}>
              <div className="meta-label">Tags</div>
              <div className="meta-value">
                <TagEditor entity={{ type: "transaction", id: orig.id }} />
              </div>
              <div className="meta-label">Relações</div>
              <div className="meta-value">
                <RelationsPanel entity={{ type: "transaction", id: orig.id }} compact />
              </div>
              {orig.importId && (
                <>
                  <div className="meta-label">Origem</div>
                  <div className="meta-value muted">Importada de arquivo{orig.importRef ? ` (id ${orig.importRef})` : ""}</div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

const KIND_HELP: Record<TxKind, string> = {
  expense: "Saída de dinheiro de uma conta, ou compra no cartão (contada na fatura).",
  income: "Entrada de dinheiro numa conta.",
  transfer: "Dinheiro movido entre suas contas. Não conta como receita nem despesa.",
  card_payment: "Pagamento da fatura. Não é despesa: as compras já foram contadas no cartão.",
  refund: "Estorno ou reembolso. Reduz a despesa da categoria; não conta como receita.",
};
