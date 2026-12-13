import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Archive, ArchiveRestore, CalendarPlus, CreditCard, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { createDeadline } from "../../db/repositories/deadlines";
import {
  cardStatements,
  cardUsage,
  CardInput,
  categoryTotals,
  createCard,
  deleteCard,
  listTransactions,
  setCardArchived,
  updateCard,
} from "../../db/repositories/finance";
import { useQuery } from "../../hooks/useQuery";
import { monthLabel, statementFor, statementPeriod } from "../../lib/finance";
import { formatShortDate, today } from "../../lib/dates";
import { formatMoney } from "../../lib/money";
import { useFeedback } from "../../state/feedback";
import { Card } from "../../types/finance";
import { Modal } from "../../components/ui/Modal";
import { useMenu } from "../../components/ui/Menu";
import { Empty } from "../../components/ui/States";
import { BarList } from "../../components/charts/Charts";
import { useTreasury } from "./TreasuryPage";
import { formatDateBr, MoneyInput, SignedAmount, STATEMENT_STATE_LABEL, txDirection, useFinRefs } from "./shared";

export function CardsView() {
  const refs = useFinRefs();
  const [params, setParams] = useSearchParams();
  const { fail, confirm, toast } = useFeedback();
  const { newTx, editTx } = useTreasury();
  const [openMenu, menu] = useMenu();
  const [editing, setEditing] = useState<Card | "new" | null>(null);
  const cardId = params.get("card") ?? refs.cards[0]?.id ?? null;
  const card = refs.allCards.find((c) => c.id === cardId) ?? null;

  useEffect(() => {
    if (params.get("novo")) {
      setEditing("new");
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const { data: statements = [] } = useQuery(async () => (card ? cardStatements(card) : []), [card?.id, card?.closingDay, card?.dueDay], ["finance"]);
  const { data: used = 0 } = useQuery(async () => (card ? cardUsage(card.id) : 0), [card?.id], ["finance"]);
  const current = card ? statementFor(today(), card) : null;
  const selected = params.get("fatura") ?? current;
  const st = statements.find((s) => s.statement === selected) ?? null;
  const { data: purchases = [] } = useQuery(
    async () => (card && selected ? listTransactions({ cardId: card.id, statement: selected, order: "date_asc" }) : []),
    [card?.id, selected],
    ["finance"],
  );
  const { data: byCat = [] } = useQuery(
    async () => (card && selected ? categoryTotals(selected, selected, "expense", { cardId: card.id, includePlanned: true }) : []),
    [card?.id, selected],
    ["finance"],
  );

  const pick = (c: string, f?: string) => setParams(f ? { card: c, fatura: f } : { card: c }, { replace: true });

  const cardActions = (e: React.MouseEvent, c: Card) => {
    e.stopPropagation();
    openMenu(e, [
      { label: "Editar", icon: Pencil, onSelect: () => setEditing(c) },
      { label: c.archivedAt ? "Reativar" : "Arquivar", icon: c.archivedAt ? ArchiveRestore : Archive, onSelect: () => setCardArchived(c.id, !c.archivedAt).catch(fail) },
      {
        label: "Excluir",
        icon: Trash2,
        danger: true,
        onSelect: async () => {
          if (!(await confirm({ title: `Excluir “${c.name}”?`, body: "Só é possível excluir cartões sem lançamentos.", confirmLabel: "Excluir", danger: true }))) return;
          try {
            await deleteCard(c.id);
            toast("Cartão excluído.");
          } catch (err) {
            fail(err);
          }
        },
      },
    ]);
  };

  const remaining = st ? Math.max(0, st.total - st.paid) : 0;
  const future = statements.filter((s) => current && s.statement > current).sort((a, b) => a.statement.localeCompare(b.statement));

  const addDeadline = async () => {
    if (!card || !st) return;
    try {
      await createDeadline({
        title: `Fatura ${card.name} · ${monthLabel(st.statement, "short")}`,
        dueAt: `${st.due}T09:00`,
        description: `Valor calculado no Tesouro: ${formatMoney(remaining)}`,
        priority: 2,
        remindMinutesBefore: 1440,
      });
      toast("Prazo criado em Prazos, com lembrete na véspera.", "ok");
    } catch (e) {
      fail(e);
    }
  };

  return (
    <>
      <div className="section-sub" style={{ marginTop: 0 }}>
        Cartões
        <span className="grow" />
        <button className="btn ghost small" onClick={() => setEditing("new")}>
          <Plus /> Novo cartão
        </button>
      </div>
      {refs.allCards.length === 0 && (
        <Empty title="Nenhum cartão cadastrado.">
          <p className="muted small">Informe os dias de fechamento e de vencimento: é com eles que cada compra é colocada na fatura certa.</p>
          <button className="btn" style={{ marginTop: 12 }} onClick={() => setEditing("new")}>
            <Plus /> Cadastrar cartão
          </button>
        </Empty>
      )}
      <div className="card-strip">
        {refs.allCards.map((c) => (
          <div key={c.id} className={`cc ${c.id === cardId ? "on" : ""} ${c.archivedAt ? "archived" : ""}`} onClick={() => pick(c.id)}>
            <CreditCard className="cc-icon" />
            <div className="cc-main">
              <div className="acct-name">{c.name}</div>
              <div className="muted small">
                fecha dia {c.closingDay} · vence dia {c.dueDay}
              </div>
            </div>
            <button className="icon-btn" onClick={(e) => cardActions(e, c)} aria-label="Ações do cartão">
              <MoreHorizontal />
            </button>
          </div>
        ))}
      </div>

      {card && (
        <div className="cards-layout">
          <aside className="statements">
            <div className="mini-head">Faturas</div>
            {statements.map((s) => (
              <button key={s.statement} className={`st-row ${s.statement === selected ? "on" : ""}`} onClick={() => pick(card.id, s.statement)}>
                <span>{monthLabel(s.statement, "short")}</span>
                <span className={`badge st-${s.state}`}>{STATEMENT_STATE_LABEL[s.state]}</span>
                <span className="mono">{formatMoney(s.total)}</span>
              </button>
            ))}
            {card.limitAmount != null && (
              <div className="limit">
                <div className="mini-head">Limite</div>
                <div className="progress">
                  <div style={{ width: `${Math.min(100, (used / Math.max(1, card.limitAmount)) * 100)}%` }} />
                </div>
                <div className="muted small">
                  {formatMoney(used)} comprometido · {formatMoney(Math.max(0, card.limitAmount - used))} disponível (estimado)
                </div>
              </div>
            )}
          </aside>

          <section className="statement">
            {st && (
              <>
                <h3 className="st-title">
                  Fatura de {monthLabel(st.statement)} <span className={`badge st-${st.state}`}>{STATEMENT_STATE_LABEL[st.state]}</span>
                </h3>
                <div className="muted small">
                  Compras de {formatDateBr(statementPeriod(st.statement, card).from)} a {formatDateBr(statementPeriod(st.statement, card).to)} · fecha{" "}
                  {formatDateBr(st.closing)} · vence {formatDateBr(st.due)}
                </div>
                <div className="stats compact">
                  <div className="stat">
                    <div className="stat-label">Compras</div>
                    <div className="stat-value">{formatMoney(st.charges)}</div>
                  </div>
                  <div className="stat">
                    <div className="stat-label">Estornos</div>
                    <div className="stat-value">{formatMoney(st.credits)}</div>
                  </div>
                  <div className="stat">
                    <div className="stat-label">Pago</div>
                    <div className="stat-value">{formatMoney(st.paid)}</div>
                  </div>
                  <div className="stat">
                    <div className="stat-label">Em aberto</div>
                    <div className="stat-value">{formatMoney(remaining)}</div>
                  </div>
                </div>
                <div className="st-actions">
                  <button
                    className="btn small primary"
                    disabled={remaining <= 0}
                    onClick={() =>
                      newTx({ kind: "card_payment", cardId: card.id, accountId: card.paymentAccountId, statement: st.statement, amount: remaining, description: `Fatura ${card.name}` })
                    }
                  >
                    Registrar pagamento
                  </button>
                  <button className="btn small" onClick={() => newTx({ kind: "expense", cardId: card.id })}>
                    <Plus /> Lançar compra
                  </button>
                  <button className="btn small ghost" onClick={addDeadline} disabled={remaining <= 0}>
                    <CalendarPlus /> Criar prazo do vencimento
                  </button>
                </div>

                {purchases.length === 0 ? (
                  <Empty inline>Nenhum lançamento nesta fatura.</Empty>
                ) : (
                  <table className="ledger">
                    <tbody>
                      {purchases.map((t) => (
                        <tr key={t.id} onClick={() => editTx(t.id)}>
                          <td className="mono" style={{ width: 92 }}>
                            {formatDateBr(t.date)}
                          </td>
                          <td>
                            {t.description || <span className="muted">Sem descrição</span>}
                            {t.installmentTotal && (
                              <span className="badge">
                                {t.installmentNo}/{t.installmentTotal}
                              </span>
                            )}
                            {t.kind === "card_payment" && <span className="badge">pagamento</span>}
                          </td>
                          <td className="muted">{t.kind === "card_payment" ? refs.sourceName(t) : refs.catName(t.categoryId)}</td>
                          <td className="num">
                            <SignedAmount cents={t.amount} direction={t.kind === "card_payment" ? "neutral" : txDirection(t)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {byCat.length > 0 && (
                  <>
                    <div className="mini-head" style={{ marginTop: 20 }}>
                      Por categoria
                    </div>
                    <BarList rows={byCat.map((c) => ({ key: c.categoryId ?? "none", label: refs.catName(c.categoryId), value: c.total }))} />
                  </>
                )}
              </>
            )}
            {future.length > 0 && (
              <>
                <div className="mini-head" style={{ marginTop: 20 }}>
                  Parcelas e lançamentos futuros
                </div>
                {future.map((s) => (
                  <button key={s.statement} className="ledger-row" onClick={() => pick(card.id, s.statement)}>
                    <span className="d">{monthLabel(s.statement, "short")}</span>
                    <span className="t">
                      a cobrar na fatura de {monthLabel(s.statement)} · vence {formatShortDate(s.due)}
                    </span>
                    <span className="amount">{formatMoney(s.total)}</span>
                  </button>
                ))}
              </>
            )}
          </section>
        </div>
      )}
      {menu}
      {editing && <CardDialog card={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function CardDialog({ card, onClose }: { card: Card | null; onClose: () => void }) {
  const refs = useFinRefs();
  const { fail, toast } = useFeedback();
  const [f, setF] = useState<CardInput>(
    card
      ? { name: card.name, issuer: card.issuer, limitAmount: card.limitAmount, closingDay: card.closingDay, dueDay: card.dueDay, paymentAccountId: card.paymentAccountId }
      : { name: "", issuer: "", limitAmount: null, closingDay: 1, dueDay: 10, paymentAccountId: null },
  );
  const save = async () => {
    try {
      if (card) await updateCard(card.id, f);
      else await createCard(f);
      toast(card ? "Cartão atualizado." : "Cartão criado.", "ok");
      onClose();
    } catch (e) {
      fail(e, "Não foi possível salvar");
    }
  };
  const days = Array.from({ length: 31 }, (_, i) => i + 1);
  return (
    <Modal
      title={card ? "Editar cartão" : "Novo cartão"}
      onClose={onClose}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" onClick={save}>
            Salvar
          </button>
        </>
      }
    >
      <div className="field-row">
        <div className="field">
          <label>Nome</label>
          <input className="input" autoFocus value={f.name} placeholder="Ex.: Visa pessoal" onChange={(e) => setF({ ...f, name: e.target.value })} />
        </div>
        <div className="field">
          <label>Emissor</label>
          <input className="input" value={f.issuer} placeholder="Opcional" onChange={(e) => setF({ ...f, issuer: e.target.value })} />
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label>Dia de fechamento</label>
          <select className="select" value={f.closingDay} onChange={(e) => setF({ ...f, closingDay: Number(e.target.value) })}>
            {days.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Dia de vencimento</label>
          <select className="select" value={f.dueDay} onChange={(e) => setF({ ...f, dueDay: Number(e.target.value) })}>
            {days.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label>Limite (opcional)</label>
          <MoneyInput value={f.limitAmount ?? null} onChange={(v) => setF({ ...f, limitAmount: v })} placeholder="—" />
        </div>
        <div className="field">
          <label>Conta que paga a fatura</label>
          <select className="select" value={f.paymentAccountId ?? ""} onChange={(e) => setF({ ...f, paymentAccountId: e.target.value || null })}>
            <option value="">—</option>
            {refs.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="muted small">
        Compras feitas a partir do dia de fechamento entram na fatura seguinte. {card && "Mudar o ciclo não move compras já lançadas."}
      </p>
    </Modal>
  );
}
