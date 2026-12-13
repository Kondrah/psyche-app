/**
 * Regras financeiras puras, sem banco de dados, testadas isoladamente.
 *
 * Modelo contábil do Tesouro (resolve a dupla contagem):
 * - `expense`: despesa. Sai de uma conta OU entra num cartão. A compra no cartão é a despesa.
 * - `card_payment`: pagamento de fatura. Tira dinheiro da conta e quita o cartão. NÃO é despesa,
 *   porque a despesa já foi contada na compra.
 * - `transfer`: move dinheiro entre contas suas. NÃO é receita nem despesa.
 * - `refund`: estorno ou reembolso. Credita conta ou cartão e REDUZ a despesa da categoria.
 *   NÃO é receita.
 * - `income`: receita.
 *
 * Mês de referência (`ref_month`): para compras no cartão é o mês da fatura (mês de vencimento),
 * para o resto é o mês da data. Assim "despesas de novembro" corresponde ao que de fato pesa em
 * novembro, inclusive cada parcela no mês da sua fatura.
 */
import { parseLocalDate, toLocalDate } from "./dates";

export const TX_KINDS = ["income", "expense", "transfer", "card_payment", "refund"] as const;
export type TxKind = (typeof TX_KINDS)[number];

export const TX_KIND_LABEL: Record<TxKind, string> = {
  income: "Receita",
  expense: "Despesa",
  transfer: "Transferência",
  card_payment: "Pagamento de fatura",
  refund: "Estorno / reembolso",
};

const pad = (n: number) => String(n).padStart(2, "0");

export const monthOf = (date: string): string => date.slice(0, 7);

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

export const daysInMonth = (month: string): number => {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m, 0).getDate();
};

/** Dia do mês ajustado ao tamanho do mês (dia 31 em fevereiro vira 28 ou 29). */
export const dayIn = (month: string, day: number): string => `${month}-${pad(Math.min(Math.max(1, day), daysInMonth(month)))}`;

export const monthLabel = (month: string, style: "long" | "short" = "long"): string => {
  const s = parseLocalDate(`${month}-01`).toLocaleDateString("pt-BR", { month: style, year: "numeric" }).replace(".", "");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const currentMonth = (): string => monthOf(toLocalDate(new Date()));

export interface CardCycle {
  closingDay: number;
  dueDay: number;
}

/**
 * Fatura (identificada pelo mês de vencimento) em que cai uma compra feita em `date`.
 * Compras a partir do dia de fechamento entram na fatura seguinte, que é a convenção da maioria
 * dos cartões brasileiros (o "melhor dia de compra" é o próprio dia de fechamento).
 */
export function statementFor(date: string, card: CardCycle): string {
  const month = monthOf(date);
  const day = parseLocalDate(date).getDate();
  const closingDay = Number(dayIn(month, card.closingDay).slice(8));
  const closingMonth = day < closingDay ? month : addMonths(month, 1);
  return card.dueDay > card.closingDay ? closingMonth : addMonths(closingMonth, 1);
}

/** Datas de fechamento e vencimento da fatura que vence em `statement` (YYYY-MM). */
export function statementDates(statement: string, card: CardCycle): { closing: string; due: string } {
  const closingMonth = card.dueDay > card.closingDay ? statement : addMonths(statement, -1);
  return { closing: dayIn(closingMonth, card.closingDay), due: dayIn(statement, card.dueDay) };
}

/** Período (inclusive) de compras de uma fatura: do dia de fechamento anterior até a véspera do fechamento. */
export function statementPeriod(statement: string, card: CardCycle): { from: string; to: string } {
  const { closing } = statementDates(statement, card);
  const prev = statementDates(addMonths(statement, -1), card).closing;
  const end = parseLocalDate(closing);
  end.setDate(end.getDate() - 1);
  return { from: prev, to: toLocalDate(end) };
}

/** Efeito com sinal de uma movimentação no saldo de uma conta. */
export function accountEffect(
  tx: { kind: TxKind; amount: number; accountId: string | null; toAccountId: string | null; cardId: string | null },
  accountId: string,
): number {
  if (tx.kind === "transfer") {
    if (tx.toAccountId === accountId && tx.accountId === accountId) return 0;
    if (tx.toAccountId === accountId) return tx.amount;
    if (tx.accountId === accountId) return -tx.amount;
    return 0;
  }
  if (tx.accountId !== accountId) return 0;
  switch (tx.kind) {
    case "income":
      return tx.amount;
    case "refund":
      return tx.cardId ? 0 : tx.amount;
    case "expense":
      return tx.cardId ? 0 : -tx.amount;
    case "card_payment":
      return -tx.amount;
  }
}

/** Parte de `whole` representada por `part`, em %, ou null quando não há base de comparação. */
export const percentOf = (part: number, whole: number): number | null => (whole > 0 ? (part / whole) * 100 : null);

/** Variação percentual entre dois valores, ou null quando o anterior é zero (sem base). */
export const changePct = (current: number, previous: number): number | null =>
  previous !== 0 ? ((current - previous) / Math.abs(previous)) * 100 : null;
