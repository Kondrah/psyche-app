import { ReactNode, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { listAccounts, listCards, listFinCategories } from "../../db/repositories/finance";
import { useQuery } from "../../hooks/useQuery";
import { addMonths, currentMonth, monthLabel } from "../../lib/finance";
import { formatAmount, formatMoney, parseMoney } from "../../lib/money";
import { Account, Card, FinCategory, Transaction } from "../../types/finance";

export interface FinRefs {
  accounts: Account[];
  allAccounts: Account[];
  cards: Card[];
  allCards: Card[];
  categories: FinCategory[];
  catName: (id: string | null) => string;
  sourceName: (t: Pick<Transaction, "accountId" | "cardId" | "toAccountId" | "kind">) => string;
  loaded: boolean;
}

/** Contas, cartões e categorias, recarregados quando algo muda no Tesouro. */
export function useFinRefs(): FinRefs {
  const acc = useQuery(() => listAccounts(true), [], ["finance"]);
  const crd = useQuery(() => listCards(true), [], ["finance"]);
  const cat = useQuery(() => listFinCategories(), [], ["finance"]);
  const allAccounts = acc.data ?? [];
  const allCards = crd.data ?? [];
  const categories = cat.data ?? [];
  const accName = (id: string | null) => allAccounts.find((a) => a.id === id)?.name ?? "—";
  const cardName = (id: string | null) => allCards.find((c) => c.id === id)?.name ?? "—";
  return {
    accounts: allAccounts.filter((a) => !a.archivedAt),
    allAccounts,
    cards: allCards.filter((c) => !c.archivedAt),
    allCards,
    categories,
    catName: (id) => (id ? (categories.find((c) => c.id === id)?.name ?? "—") : "Sem categoria"),
    sourceName: (t) => {
      if (t.kind === "transfer") return `${accName(t.accountId)} → ${accName(t.toAccountId)}`;
      if (t.kind === "card_payment") return `${accName(t.accountId)} → ${cardName(t.cardId)}`;
      return t.cardId ? cardName(t.cardId) : accName(t.accountId);
    },
    loaded: !!acc.data && !!crd.data && !!cat.data,
  };
}

/** Campo de valor em reais: aceita "1.234,56", guarda centavos. */
export function MoneyInput({
  value,
  onChange,
  autoFocus,
  allowNegative,
  placeholder = "0,00",
  onCommit,
}: {
  value: number | null;
  onChange: (cents: number | null) => void;
  autoFocus?: boolean;
  allowNegative?: boolean;
  placeholder?: string;
  onCommit?: (cents: number | null) => void;
}) {
  const [text, setText] = useState(value == null ? "" : formatAmount(value));
  useEffect(() => {
    // Sincroniza quando o valor muda por fora (ex.: preenchimento automático).
    setText((t) => (parseMoney(t) === value ? t : value == null ? "" : formatAmount(value)));
  }, [value]);
  return (
    <label className="money-input">
      <span>R$</span>
      <input
        className="input mono"
        inputMode="decimal"
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const v = parseMoney(e.target.value);
          onChange(v == null ? null : allowNegative ? v : Math.abs(v));
        }}
        onBlur={() => {
          const v = parseMoney(text);
          const final = v == null ? null : allowNegative ? v : Math.abs(v);
          if (final != null) setText(formatAmount(final));
          onCommit?.(final);
        }}
      />
    </label>
  );
}

/** Valor com sinal: entradas com "+", saídas com "−". A cor não é o único indicador. */
export function SignedAmount({ cents, direction }: { cents: number; direction: "in" | "out" | "neutral" }) {
  const sign = direction === "in" ? "+ " : direction === "out" ? "− " : "";
  return <span className={`amount ${direction}`}>{sign}{formatMoney(Math.abs(cents))}</span>;
}

export const txDirection = (t: Pick<Transaction, "kind">): "in" | "out" | "neutral" =>
  t.kind === "income" || t.kind === "refund" ? "in" : t.kind === "expense" ? "out" : "neutral";

export type RangeSize = 1 | 3 | 6 | 12;

/** Seletor de período: mês final + quantidade de meses. */
export function PeriodBar({
  month,
  size,
  onChange,
  sizes = [1, 3, 6, 12],
  children,
}: {
  month: string;
  size: RangeSize;
  onChange: (month: string, size: RangeSize) => void;
  sizes?: RangeSize[];
  children?: ReactNode;
}) {
  const from = addMonths(month, -(size - 1));
  return (
    <div className="period-bar">
      <button className="icon-btn" onClick={() => onChange(addMonths(month, -1), size)} aria-label="Mês anterior">
        <ChevronLeft />
      </button>
      <span className="period-label">{size === 1 ? monthLabel(month) : `${monthLabel(from, "short")} – ${monthLabel(month, "short")}`}</span>
      <button className="icon-btn" onClick={() => onChange(addMonths(month, 1), size)} aria-label="Próximo mês">
        <ChevronRight />
      </button>
      {month !== currentMonth() && (
        <button className="btn ghost small" onClick={() => onChange(currentMonth(), size)}>
          Mês atual
        </button>
      )}
      <span className="grow" />
      {children}
      {sizes.length > 1 && (
        <div className="seg">
          {sizes.map((s) => (
            <button key={s} className={s === size ? "on" : ""} onClick={() => onChange(month, s)}>
              {s === 1 ? "Mês" : `${s} meses`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function StatTile({ label, value, sub, hint }: { label: ReactNode; value: ReactNode; sub?: ReactNode; hint?: string }) {
  return (
    <div className="stat" title={hint}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export const STATEMENT_STATE_LABEL = { open: "Aberta", closed: "Fechada", paid: "Paga", overdue: "Vencida" } as const;

export const formatDateBr = (d: string) => d.split("-").reverse().join("/");

/** Variação textual frente ao período anterior; sem base de comparação, diz isso. */
export function changeText(current: number, previous: number, lowerIsBetter = false): ReactNode {
  if (previous === 0) return current === 0 ? "sem movimento" : "sem base no período anterior";
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  const arrow = pct > 0 ? "▲" : pct < 0 ? "▼" : "=";
  const good = lowerIsBetter ? pct < 0 : pct > 0;
  return (
    <span className={Math.abs(pct) < 0.5 ? "" : good ? "trend-good" : "trend-bad"}>
      {arrow} {Math.abs(pct).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% vs. anterior
    </span>
  );
}
