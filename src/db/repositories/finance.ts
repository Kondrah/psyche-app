/**
 * Repositório do Tesouro. Todas as somas são feitas em SQL sobre centavos inteiros, seguindo o
 * modelo contábil descrito em `lib/finance.ts`. Gravações com várias linhas (parcelas,
 * recorrências, importações) usam uma única instrução INSERT, que é atômica mesmo com o pool de
 * conexões do plugin SQL.
 */
import { getDb, SqlValue, Statement } from "../client";
import { emitChange } from "../../lib/events";
import { addDays, isValidLocalDate, parseLocalDate, today } from "../../lib/dates";
import {
  addMonths,
  dayIn,
  monthOf,
  statementDates,
  statementFor,
  TX_KINDS,
  TxKind,
} from "../../lib/finance";
import { splitInstallments } from "../../lib/money";
import { matchRule, normalizeDescription } from "../../services/finance-import/review";
import { bool, newId, nowIso, optionalText, requireText, ValidationError } from "../../lib/util";
import {
  Account,
  AccountType,
  Card,
  FinCategory,
  ImportBatch,
  Recurrence,
  StatementSummary,
  Transaction,
  TxStatus,
} from "../../types/finance";

const db = () => getDb();
const changed = () => emitChange("finance");
const marks = (n: number) => Array(n).fill("?").join(",");

/* ───────────────────────── Contas ───────────────────────── */

interface AccountRow {
  id: string;
  name: string;
  institution: string;
  type: AccountType;
  opening_balance: number;
  opening_date: string | null;
  archived_at: string | null;
  created_at: string;
}

const toAccount = (r: AccountRow): Account => ({
  id: r.id,
  name: r.name,
  institution: r.institution,
  type: r.type,
  openingBalance: Number(r.opening_balance),
  openingDate: r.opening_date,
  archivedAt: r.archived_at,
  createdAt: r.created_at,
});

export async function listAccounts(includeArchived = false): Promise<Account[]> {
  const rows = await db().select<AccountRow>(
    `SELECT * FROM fin_accounts ${includeArchived ? "" : "WHERE archived_at IS NULL"} ORDER BY position, name COLLATE NOCASE`,
  );
  return rows.map(toAccount);
}

export interface AccountInput {
  name: string;
  institution?: string;
  type?: AccountType;
  openingBalance?: number;
  openingDate?: string | null;
}

function checkMoney(v: number | null | undefined, field: string, allowNegative = true): number {
  const n = Number(v ?? 0);
  if (!Number.isInteger(n)) throw new ValidationError(`${field}: valor inválido.`);
  if (!allowNegative && n < 0) throw new ValidationError(`${field} não pode ser negativo.`);
  if (Math.abs(n) > 1e13) throw new ValidationError(`${field}: valor fora do limite.`);
  return n;
}

function checkDate(d: string | null | undefined, field = "Data"): string {
  if (!d || !isValidLocalDate(d)) throw new ValidationError(`${field} inválida.`);
  return d;
}

export async function createAccount(input: AccountInput): Promise<string> {
  const id = newId();
  const now = nowIso();
  await db().execute(
    `INSERT INTO fin_accounts (id, name, institution, type, opening_balance, opening_date, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM fin_accounts), ?, ?)`,
    [
      id,
      requireText(input.name, "Nome da conta", 80),
      optionalText(input.institution, 80).trim(),
      input.type ?? "checking",
      checkMoney(input.openingBalance, "Saldo inicial"),
      input.openingDate ? checkDate(input.openingDate, "Data do saldo inicial") : null,
      now,
      now,
    ],
  );
  changed();
  return id;
}

export async function updateAccount(id: string, input: AccountInput): Promise<void> {
  await db().execute(
    `UPDATE fin_accounts SET name = ?, institution = ?, type = ?, opening_balance = ?, opening_date = ?, updated_at = ? WHERE id = ?`,
    [
      requireText(input.name, "Nome da conta", 80),
      optionalText(input.institution, 80).trim(),
      input.type ?? "checking",
      checkMoney(input.openingBalance, "Saldo inicial"),
      input.openingDate ? checkDate(input.openingDate, "Data do saldo inicial") : null,
      nowIso(),
      id,
    ],
  );
  changed();
}

export async function setAccountArchived(id: string, archived: boolean): Promise<void> {
  await db().execute("UPDATE fin_accounts SET archived_at = ? WHERE id = ?", [archived ? nowIso() : null, id]);
  changed();
}

/** Exclui só contas sem movimentações. Com histórico, o caminho seguro é arquivar. */
export async function deleteAccount(id: string): Promise<void> {
  const [{ n }] = await db().select<{ n: number }>(
    "SELECT COUNT(*) AS n FROM fin_transactions WHERE account_id = ? OR to_account_id = ?",
    [id, id],
  );
  if (Number(n) > 0) throw new ValidationError(`Esta conta tem ${n} movimentações. Arquive-a para preservar o histórico.`);
  await db().execute("DELETE FROM fin_accounts WHERE id = ?", [id]);
  changed();
}

/** Efeito de uma movimentação `t` no saldo da conta `acc` (expressões SQL). */
const accountEffectSql = (acc: string) => `CASE
    WHEN t.kind = 'transfer' AND t.to_account_id = ${acc} THEN t.amount
    WHEN t.kind = 'transfer' AND t.account_id = ${acc} THEN -t.amount
    WHEN t.account_id = ${acc} AND t.kind = 'income' THEN t.amount
    WHEN t.account_id = ${acc} AND t.kind = 'refund' AND t.card_id IS NULL THEN t.amount
    WHEN t.account_id = ${acc} AND t.kind = 'expense' AND t.card_id IS NULL THEN -t.amount
    WHEN t.account_id = ${acc} AND t.kind = 'card_payment' THEN -t.amount
    ELSE 0 END`;

export interface AccountBalance {
  /** Saldo inicial + movimentações realizadas até hoje. */
  current: number;
  /** Inclui também as previstas (até qualquer data). */
  projected: number;
}

export async function accountBalances(): Promise<Map<string, AccountBalance>> {
  const rows = await db().select<{ id: string; opening: number; cleared: number | null; planned: number | null }>(
    `SELECT a.id, a.opening_balance AS opening,
       (SELECT SUM(${accountEffectSql("a.id")}) FROM fin_transactions t
          WHERE (t.account_id = a.id OR t.to_account_id = a.id) AND t.status = 'cleared' AND t.date <= ?) AS cleared,
       (SELECT SUM(${accountEffectSql("a.id")}) FROM fin_transactions t
          WHERE (t.account_id = a.id OR t.to_account_id = a.id) AND (t.status = 'planned' OR t.date > ?)) AS planned
     FROM fin_accounts a`,
    [today(), today()],
  );
  return new Map(
    rows.map((r) => {
      const current = Number(r.opening) + Number(r.cleared ?? 0);
      return [r.id, { current, projected: current + Number(r.planned ?? 0) }];
    }),
  );
}

/**
 * Ajusta o saldo atual de contas para os valores informados (centavos). A diferença vai para o
 * saldo inicial: não cria movimentação, então receitas e despesas não mudam.
 */
export async function setAccountBalances(targets: Record<string, number>): Promise<void> {
  const balances = await accountBalances();
  const statements: Statement[] = [];
  for (const [id, value] of Object.entries(targets)) {
    const b = balances.get(id);
    if (!b) throw new ValidationError("Conta não encontrada.");
    const diff = checkMoney(value, "Saldo") - b.current;
    if (diff) statements.push({ sql: "UPDATE fin_accounts SET opening_balance = opening_balance + ?, updated_at = ? WHERE id = ?", params: [diff, nowIso(), id] });
  }
  if (!statements.length) return;
  await db().transaction(statements);
  changed();
}

/* ───────────────────────── Cartões ───────────────────────── */

interface CardRow {
  id: string;
  name: string;
  issuer: string;
  limit_amount: number | null;
  closing_day: number;
  due_day: number;
  payment_account_id: string | null;
  archived_at: string | null;
  created_at: string;
}

const toCard = (r: CardRow): Card => ({
  id: r.id,
  name: r.name,
  issuer: r.issuer,
  limitAmount: r.limit_amount == null ? null : Number(r.limit_amount),
  closingDay: Number(r.closing_day),
  dueDay: Number(r.due_day),
  paymentAccountId: r.payment_account_id,
  archivedAt: r.archived_at,
  createdAt: r.created_at,
});

export async function listCards(includeArchived = false): Promise<Card[]> {
  const rows = await db().select<CardRow>(
    `SELECT * FROM fin_cards ${includeArchived ? "" : "WHERE archived_at IS NULL"} ORDER BY position, name COLLATE NOCASE`,
  );
  return rows.map(toCard);
}

export async function getCard(id: string): Promise<Card | null> {
  const rows = await db().select<CardRow>("SELECT * FROM fin_cards WHERE id = ?", [id]);
  return rows[0] ? toCard(rows[0]) : null;
}

export interface CardInput {
  name: string;
  issuer?: string;
  limitAmount?: number | null;
  closingDay: number;
  dueDay: number;
  paymentAccountId?: string | null;
}

function checkDay(d: number, field: string): number {
  const n = Number(d);
  if (!Number.isInteger(n) || n < 1 || n > 31) throw new ValidationError(`${field} deve ser um dia entre 1 e 31.`);
  return n;
}

const cardParams = (input: CardInput): SqlValue[] => [
  requireText(input.name, "Nome do cartão", 80),
  optionalText(input.issuer, 80).trim(),
  input.limitAmount == null ? null : checkMoney(input.limitAmount, "Limite", false),
  checkDay(input.closingDay, "Fechamento"),
  checkDay(input.dueDay, "Vencimento"),
  input.paymentAccountId ?? null,
];

export async function createCard(input: CardInput): Promise<string> {
  const id = newId();
  const now = nowIso();
  await db().execute(
    `INSERT INTO fin_cards (id, name, issuer, limit_amount, closing_day, due_day, payment_account_id, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM fin_cards), ?, ?)`,
    [id, ...cardParams(input), now, now],
  );
  changed();
  return id;
}

/**
 * Atualiza o cartão. Se o ciclo (fechamento/vencimento) mudar, as faturas das compras já
 * lançadas NÃO são recalculadas: elas refletem o ciclo vigente quando foram registradas.
 */
export async function updateCard(id: string, input: CardInput): Promise<void> {
  await db().execute(
    `UPDATE fin_cards SET name = ?, issuer = ?, limit_amount = ?, closing_day = ?, due_day = ?, payment_account_id = ?, updated_at = ? WHERE id = ?`,
    [...cardParams(input), nowIso(), id],
  );
  changed();
}

export async function setCardArchived(id: string, archived: boolean): Promise<void> {
  await db().execute("UPDATE fin_cards SET archived_at = ? WHERE id = ?", [archived ? nowIso() : null, id]);
  changed();
}

export async function deleteCard(id: string): Promise<void> {
  const [{ n }] = await db().select<{ n: number }>("SELECT COUNT(*) AS n FROM fin_transactions WHERE card_id = ?", [id]);
  if (Number(n) > 0) throw new ValidationError(`Este cartão tem ${n} lançamentos. Arquive-o para preservar o histórico.`);
  await db().execute("DELETE FROM fin_cards WHERE id = ?", [id]);
  changed();
}

/** Faturas de um cartão, da mais recente para a mais antiga, calculadas a partir dos lançamentos. */
export async function cardStatements(card: Card, ref = today()): Promise<StatementSummary[]> {
  const rows = await db().select<{ statement: string; charges: number; credits: number; paid: number }>(
    `SELECT statement,
       SUM(CASE WHEN kind = 'expense' THEN amount ELSE 0 END) AS charges,
       SUM(CASE WHEN kind = 'refund' THEN amount ELSE 0 END) AS credits,
       SUM(CASE WHEN kind = 'card_payment' THEN amount ELSE 0 END) AS paid
     FROM fin_transactions WHERE card_id = ? AND statement IS NOT NULL
     GROUP BY statement ORDER BY statement DESC`,
    [card.id],
  );
  const current = statementFor(ref, card);
  const months = new Set(rows.map((r) => r.statement));
  months.add(current);
  const byMonth = new Map(rows.map((r) => [r.statement, r]));
  return [...months]
    .sort()
    .reverse()
    .map((statement) => {
      const r = byMonth.get(statement);
      const charges = Number(r?.charges ?? 0);
      const credits = Number(r?.credits ?? 0);
      const paid = Number(r?.paid ?? 0);
      const total = charges - credits;
      const { closing, due } = statementDates(statement, card);
      let state: StatementSummary["state"];
      if (total > 0 && paid >= total) state = "paid";
      else if (ref < closing) state = "open";
      else if (total <= 0) state = "paid";
      else if (ref > due) state = "overdue";
      else state = "closed";
      return { statement, charges, credits, paid, total, closing, due, state };
    });
}

/** Limite comprometido: compras (inclusive parcelas futuras) − estornos − pagamentos. */
export async function cardUsage(cardId: string): Promise<number> {
  const [r] = await db().select<{ used: number | null }>(
    `SELECT SUM(CASE kind WHEN 'expense' THEN amount WHEN 'refund' THEN -amount WHEN 'card_payment' THEN -amount ELSE 0 END) AS used
     FROM fin_transactions WHERE card_id = ?`,
    [cardId],
  );
  return Math.max(0, Number(r?.used ?? 0));
}

/* ───────────────────────── Categorias ───────────────────────── */

export async function listFinCategories(kind?: "expense" | "income"): Promise<FinCategory[]> {
  const rows = await db().select<{ id: string; kind: "expense" | "income"; name: string; position: number }>(
    `SELECT id, kind, name, position FROM fin_categories ${kind ? "WHERE kind = ?" : ""} ORDER BY kind, position, name`,
    kind ? [kind] : [],
  );
  return rows.map((r) => ({ ...r, position: Number(r.position) }));
}

export async function createFinCategory(kind: "expense" | "income", name: string): Promise<string> {
  const id = newId();
  const n = requireText(name, "Nome da categoria", 60);
  const exists = await db().select("SELECT 1 FROM fin_categories WHERE kind = ? AND name = ? COLLATE NOCASE", [kind, n]);
  if (exists.length) throw new ValidationError(`Já existe a categoria “${n}”.`);
  await db().execute(
    `INSERT INTO fin_categories (id, kind, name, position, created_at)
     VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM fin_categories WHERE kind = ?), ?)`,
    [id, kind, n, kind, nowIso()],
  );
  changed();
  return id;
}

export async function renameFinCategory(id: string, name: string): Promise<void> {
  await db().execute("UPDATE fin_categories SET name = ? WHERE id = ?", [requireText(name, "Nome da categoria", 60), id]);
  changed();
}

/** As movimentações da categoria ficam sem categoria; o orçamento dela é removido. */
export async function deleteFinCategory(id: string): Promise<void> {
  await db().execute("DELETE FROM fin_categories WHERE id = ?", [id]);
  changed();
}

/* ───────────────────────── Movimentações ───────────────────────── */

interface TxRow {
  id: string;
  kind: TxKind;
  status: TxStatus;
  amount: number;
  date: string;
  ref_month: string;
  description: string;
  category_id: string | null;
  account_id: string | null;
  to_account_id: string | null;
  card_id: string | null;
  statement: string | null;
  payment_method: string | null;
  notes: string;
  installment_group: string | null;
  installment_no: number | null;
  installment_total: number | null;
  recurrence_id: string | null;
  import_id: string | null;
  import_ref: string | null;
  attachment_id: string | null;
  created_at: string;
  updated_at: string;
}

const toTx = (r: TxRow): Transaction => ({
  id: r.id,
  kind: r.kind,
  status: r.status,
  amount: Number(r.amount),
  date: r.date,
  refMonth: r.ref_month,
  description: r.description,
  categoryId: r.category_id,
  accountId: r.account_id,
  toAccountId: r.to_account_id,
  cardId: r.card_id,
  statement: r.statement,
  paymentMethod: r.payment_method,
  notes: r.notes,
  installmentGroup: r.installment_group,
  installmentNo: r.installment_no == null ? null : Number(r.installment_no),
  installmentTotal: r.installment_total == null ? null : Number(r.installment_total),
  recurrenceId: r.recurrence_id,
  importId: r.import_id,
  importRef: r.import_ref,
  attachmentId: r.attachment_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export interface TxInput {
  kind: TxKind;
  status?: TxStatus;
  amount: number;
  date: string;
  description: string;
  categoryId?: string | null;
  accountId?: string | null;
  toAccountId?: string | null;
  cardId?: string | null;
  /** Fatura (YYYY-MM). Calculada pelo ciclo do cartão quando omitida. */
  statement?: string | null;
  paymentMethod?: string | null;
  notes?: string;
  attachmentId?: string | null;
  /** Número de parcelas (apenas despesas). */
  installments?: number;
  installmentNo?: number | null;
  installmentTotal?: number | null;
  importId?: string | null;
  importRef?: string | null;
  recurrenceId?: string | null;
}

/** Valida a combinação de campos de cada tipo e devolve a versão normalizada. */
export function normalizeTx(input: TxInput, card: Card | null): Required<Omit<TxInput, "installments">> & { refMonth: string } {
  if (!TX_KINDS.includes(input.kind)) throw new ValidationError("Tipo de movimentação inválido.");
  const amount = checkMoney(input.amount, "Valor", false);
  if (amount <= 0) throw new ValidationError("O valor deve ser maior que zero.");
  const date = checkDate(input.date);
  const description = optionalText(input.description, 300).trim();
  let accountId = input.accountId ?? null;
  let cardId = input.cardId ?? null;
  let toAccountId = input.toAccountId ?? null;
  let categoryId = input.categoryId ?? null;

  switch (input.kind) {
    case "income":
      if (!accountId) throw new ValidationError("Escolha a conta que recebeu o valor.");
      cardId = null;
      toAccountId = null;
      break;
    case "expense":
    case "refund":
      if (!accountId && !cardId) throw new ValidationError("Escolha uma conta ou um cartão.");
      if (cardId) accountId = null;
      toAccountId = null;
      break;
    case "transfer":
      if (!accountId || !toAccountId) throw new ValidationError("Escolha a conta de origem e a de destino.");
      if (accountId === toAccountId) throw new ValidationError("Origem e destino precisam ser contas diferentes.");
      cardId = null;
      categoryId = null;
      break;
    case "card_payment":
      if (!accountId || !cardId) throw new ValidationError("Escolha a conta pagadora e o cartão.");
      toAccountId = null;
      categoryId = null;
      break;
  }
  if (cardId && !card) throw new ValidationError("Cartão não encontrado.");

  let statement: string | null = null;
  if (cardId && card) {
    statement = input.statement ?? (input.kind === "card_payment" ? monthOf(date) : statementFor(date, card));
    if (!/^\d{4}-\d{2}$/.test(statement)) throw new ValidationError("Fatura inválida.");
  }
  const refMonth = cardId && statement && input.kind !== "card_payment" ? statement : monthOf(date);

  return {
    kind: input.kind,
    status: input.status === "planned" ? "planned" : "cleared",
    amount,
    date,
    description,
    categoryId,
    accountId,
    toAccountId,
    cardId,
    statement,
    paymentMethod: input.paymentMethod?.trim() || null,
    notes: optionalText(input.notes, 5000),
    attachmentId: input.attachmentId ?? null,
    installmentNo: input.installmentNo ?? null,
    installmentTotal: input.installmentTotal ?? null,
    importId: input.importId ?? null,
    importRef: input.importRef ?? null,
    recurrenceId: input.recurrenceId ?? null,
    refMonth,
  };
}

const TX_COLUMNS = [
  "id", "kind", "status", "amount", "date", "ref_month", "description", "category_id", "account_id", "to_account_id",
  "card_id", "statement", "payment_method", "notes", "installment_group", "installment_no", "installment_total",
  "recurrence_id", "import_id", "import_ref", "attachment_id", "created_at", "updated_at",
];

type NormalTx = ReturnType<typeof normalizeTx> & { id: string; installmentGroup: string | null };

const txValues = (t: NormalTx, now: string): SqlValue[] => [
  t.id, t.kind, t.status, t.amount, t.date, t.refMonth, t.description, t.categoryId, t.accountId, t.toAccountId,
  t.cardId, t.statement, t.paymentMethod, t.notes, t.installmentGroup, t.installmentNo, t.installmentTotal,
  t.recurrenceId, t.importId, t.importRef, t.attachmentId, now, now,
];

/** Insere várias linhas numa única instrução (atômica). Divide em blocos pelo limite de parâmetros. */
/** INSERTs em lotes (o SQLite limita o número de parâmetros por instrução). */
function insertStatements(rows: NormalTx[], orIgnore = false): Statement[] {
  const now = nowIso();
  const perRow = TX_COLUMNS.length;
  const chunk = Math.floor(30000 / perRow);
  const out: Statement[] = [];
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    out.push({
      sql: `INSERT ${orIgnore ? "OR IGNORE " : ""}INTO fin_transactions (${TX_COLUMNS.join(", ")}) VALUES ${part.map(() => `(${marks(perRow)})`).join(", ")}`,
      params: part.flatMap((t) => txValues(t, now)),
    });
  }
  return out;
}

/** Grava todas as linhas numa transação: ou entram todas as parcelas/lotes, ou nenhuma. */
async function insertMany(rows: NormalTx[], orIgnore = false): Promise<number> {
  const affected = await db().transaction(insertStatements(rows, orIgnore));
  return affected.reduce((a, b) => a + b, 0);
}

async function cardFor(cardId: string | null | undefined): Promise<Card | null> {
  return cardId ? getCard(cardId) : null;
}

/**
 * Cria uma movimentação. Com `installments > 1` (só despesas), gera as parcelas de uma vez:
 * no cartão, cada parcela cai numa fatura seguinte; fora do cartão (carnê, boleto), cada parcela
 * vence um mês depois e as futuras ficam como "previstas".
 */
export async function createTransaction(input: TxInput): Promise<string[]> {
  const card = await cardFor(input.cardId);
  const base = normalizeTx(input, card);
  const n = Math.floor(Number(input.installments ?? 1));
  if (n > 1) {
    if (base.kind !== "expense") throw new ValidationError("Somente despesas podem ser parceladas.");
    if (n > 72) throw new ValidationError("Máximo de 72 parcelas.");
    const group = newId();
    const parts = splitInstallments(base.amount, n);
    const ref = today();
    const rows: NormalTx[] = parts.map((amount, i) => {
      if (base.cardId && base.statement) {
        const statement = addMonths(base.statement, i);
        return { ...base, id: newId(), amount, statement, refMonth: statement, installmentGroup: group, installmentNo: i + 1, installmentTotal: n };
      }
      const date = dayIn(addMonths(monthOf(base.date), i), parseLocalDate(base.date).getDate());
      return {
        ...base,
        id: newId(),
        amount,
        date,
        refMonth: monthOf(date),
        status: i > 0 && date > ref ? "planned" : base.status,
        installmentGroup: group,
        installmentNo: i + 1,
        installmentTotal: n,
      };
    });
    await insertMany(rows);
    changed();
    return rows.map((r) => r.id);
  }
  const id = newId();
  await insertMany([{ ...base, id, installmentGroup: null }]);
  changed();
  return [id];
}

export async function getTransaction(id: string): Promise<Transaction | null> {
  const rows = await db().select<TxRow>("SELECT * FROM fin_transactions WHERE id = ?", [id]);
  return rows[0] ? toTx(rows[0]) : null;
}

/** Edita uma movimentação (uma parcela por vez). Fatura e mês de referência são recalculados. */
export async function updateTransaction(id: string, input: TxInput): Promise<void> {
  const old = await getTransaction(id);
  if (!old) throw new ValidationError("Movimentação não encontrada.");
  const card = await cardFor(input.cardId);
  // Uma parcela mantém a fatura atual se o cartão e a data não mudaram.
  const keepStatement = old.cardId === input.cardId && old.date === input.date && input.statement === undefined;
  const t = normalizeTx({ ...input, statement: keepStatement ? old.statement : input.statement }, card);
  await db().execute(
    `UPDATE fin_transactions SET kind = ?, status = ?, amount = ?, date = ?, ref_month = ?, description = ?, category_id = ?,
       account_id = ?, to_account_id = ?, card_id = ?, statement = ?, payment_method = ?, notes = ?, attachment_id = ?, updated_at = ?
     WHERE id = ?`,
    [
      t.kind, t.status, t.amount, t.date, t.refMonth, t.description, t.categoryId, t.accountId, t.toAccountId, t.cardId,
      t.statement, t.paymentMethod, t.notes, t.attachmentId, nowIso(), id,
    ],
  );
  changed();
}

export async function setTransactionStatus(id: string, status: TxStatus): Promise<void> {
  await db().execute("UPDATE fin_transactions SET status = ?, updated_at = ? WHERE id = ?", [status, nowIso(), id]);
  changed();
}

export async function setTransactionCategory(ids: string[], categoryId: string | null): Promise<void> {
  if (!ids.length) return;
  await db().execute(`UPDATE fin_transactions SET category_id = ?, updated_at = ? WHERE id IN (${marks(ids.length)})`, [
    categoryId,
    nowIso(),
    ...ids,
  ]);
  changed();
}

/** Exclui a movimentação, ou todas as parcelas do grupo. Retorna quantas linhas saíram. */
export async function deleteTransaction(id: string, wholeGroup = false): Promise<number> {
  const t = await getTransaction(id);
  if (!t) return 0;
  const r =
    wholeGroup && t.installmentGroup
      ? await db().execute("DELETE FROM fin_transactions WHERE installment_group = ?", [t.installmentGroup])
      : await db().execute("DELETE FROM fin_transactions WHERE id = ?", [id]);
  changed();
  return r.rowsAffected;
}

export interface TxFilter {
  fromMonth?: string;
  toMonth?: string;
  fromDate?: string;
  toDate?: string;
  kinds?: TxKind[];
  status?: TxStatus;
  categoryId?: string | "none";
  accountId?: string;
  cardId?: string;
  statement?: string;
  importId?: string;
  text?: string;
  order?: "date_desc" | "date_asc" | "amount_desc" | "amount_asc";
  limit?: number;
}

export async function listTransactions(f: TxFilter = {}): Promise<Transaction[]> {
  const where: string[] = [];
  const p: SqlValue[] = [];
  const add = (sql: string, ...v: SqlValue[]) => {
    where.push(sql);
    p.push(...v);
  };
  if (f.fromMonth) add("t.ref_month >= ?", f.fromMonth);
  if (f.toMonth) add("t.ref_month <= ?", f.toMonth);
  if (f.fromDate) add("t.date >= ?", f.fromDate);
  if (f.toDate) add("t.date <= ?", f.toDate);
  if (f.kinds?.length) add(`t.kind IN (${marks(f.kinds.length)})`, ...f.kinds);
  if (f.status) add("t.status = ?", f.status);
  if (f.categoryId === "none") where.push("t.category_id IS NULL");
  else if (f.categoryId) add("t.category_id = ?", f.categoryId);
  if (f.accountId) add("(t.account_id = ? OR t.to_account_id = ?)", f.accountId, f.accountId);
  if (f.cardId) add("t.card_id = ?", f.cardId);
  if (f.statement) add("t.statement = ?", f.statement);
  if (f.importId) add("t.import_id = ?", f.importId);
  if (f.text?.trim()) {
    const like = `%${f.text.trim().replace(/[%_]/g, "")}%`;
    add("(t.description LIKE ? OR t.notes LIKE ? OR t.payment_method LIKE ?)", like, like, like);
  }
  const order = {
    date_desc: "t.date DESC, t.created_at DESC",
    date_asc: "t.date ASC, t.created_at ASC",
    amount_desc: "t.amount DESC",
    amount_asc: "t.amount ASC",
  }[f.order ?? "date_desc"];
  const limit = f.limit ? ` LIMIT ${Math.max(1, Math.floor(f.limit))}` : "";
  const rows = await db().select<TxRow>(
    `SELECT t.* FROM fin_transactions t ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY ${order}${limit}`,
    p,
  );
  return rows.map(toTx);
}

/* ───────────────────────── Análises ───────────────────────── */

export interface MonthTotals {
  income: number;
  expense: number;
  refunds: number;
  /** Despesas − estornos/reembolsos. */
  netExpense: number;
  /** Receitas − despesas líquidas. */
  result: number;
  plannedIncome: number;
  plannedExpense: number;
}

const emptyTotals = (): MonthTotals => ({ income: 0, expense: 0, refunds: 0, netExpense: 0, result: 0, plannedIncome: 0, plannedExpense: 0 });

/** Totais por mês de referência. Transferências e pagamentos de fatura nunca entram aqui. */
export async function monthlyTotals(fromMonth: string, toMonth: string): Promise<Map<string, MonthTotals>> {
  const rows = await db().select<{ m: string; kind: TxKind; status: TxStatus; total: number }>(
    `SELECT ref_month AS m, kind, status, SUM(amount) AS total FROM fin_transactions
     WHERE ref_month BETWEEN ? AND ? AND kind IN ('income','expense','refund')
     GROUP BY ref_month, kind, status`,
    [fromMonth, toMonth],
  );
  const out = new Map<string, MonthTotals>();
  for (let m = fromMonth; m <= toMonth; m = addMonths(m, 1)) out.set(m, emptyTotals());
  for (const r of rows) {
    const t = out.get(r.m) ?? emptyTotals();
    const v = Number(r.total);
    if (r.status === "planned") {
      if (r.kind === "income") t.plannedIncome += v;
      else if (r.kind === "expense") t.plannedExpense += v;
      else t.plannedExpense -= v;
      continue;
    }
    if (r.kind === "income") t.income += v;
    else if (r.kind === "expense") t.expense += v;
    else t.refunds += v;
    out.set(r.m, t);
  }
  for (const t of out.values()) {
    t.netExpense = t.expense - t.refunds;
    t.result = t.income - t.netExpense;
  }
  return out;
}

/**
 * Variação de caixa: quanto o dinheiro nas contas mudou no período, pela data em que saiu ou
 * entrou (não pelo mês da fatura). Compras no cartão não mexem no caixa; o pagamento da fatura,
 * sim. Transferências entre contas próprias se anulam.
 */
export async function cashFlow(fromDate: string, toDate: string): Promise<{ inflow: number; outflow: number; net: number }> {
  const [r] = await db().select<{ inflow: number | null; outflow: number | null }>(
    `SELECT
       SUM(CASE WHEN kind IN ('income','refund') AND account_id IS NOT NULL AND card_id IS NULL THEN amount ELSE 0 END) AS inflow,
       SUM(CASE WHEN (kind = 'expense' AND account_id IS NOT NULL AND card_id IS NULL) OR kind = 'card_payment' THEN amount ELSE 0 END) AS outflow
     FROM fin_transactions WHERE status = 'cleared' AND date BETWEEN ? AND ?`,
    [fromDate, toDate],
  );
  const inflow = Number(r?.inflow ?? 0);
  const outflow = Number(r?.outflow ?? 0);
  return { inflow, outflow, net: inflow - outflow };
}

/**
 * "Quanto ainda posso gastar neste mês?": saldo atual das contas + receitas previstas − contas
 * previstas e faturas com saldo que vencem até o fim do mês. Uma estimativa a partir dos
 * registros, não um saldo bancário.
 */
export async function availableUntilMonthEnd(ref = today()): Promise<{ available: number; balance: number; incoming: number; outgoing: number }> {
  const balances = await accountBalances();
  const balance = [...balances.values()].reduce((s, b) => s + b.current, 0);
  const [y, m] = ref.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  const end = `${ref.slice(0, 7)}-${String(last).padStart(2, "0")}`;
  const days = Math.round((new Date(`${end}T12:00`).getTime() - new Date(`${ref}T12:00`).getTime()) / 86_400_000);
  // Inclui o que já está atrasado: ainda vai sair da conta.
  const items = (await upcoming(days, ref)).filter((u) => u.date <= end);
  const incoming = items.filter((u) => u.direction === "in").reduce((a, u) => a + u.amount, 0);
  const outgoing = items.filter((u) => u.direction === "out").reduce((a, u) => a + u.amount, 0);
  return { available: balance + incoming - outgoing, balance, incoming, outgoing };
}

export interface CategoryTotal {
  categoryId: string | null;
  total: number;
  count: number;
}

/** Despesa líquida (ou receita) por categoria no período, somente realizadas por padrão. */
export async function categoryTotals(
  fromMonth: string,
  toMonth: string,
  side: "expense" | "income" = "expense",
  opts: { includePlanned?: boolean; cardId?: string } = {},
): Promise<CategoryTotal[]> {
  const kinds = side === "expense" ? "('expense','refund')" : "('income')";
  const p: SqlValue[] = [fromMonth, toMonth];
  let extra = opts.includePlanned ? "" : " AND status = 'cleared'";
  if (opts.cardId) {
    extra += " AND card_id = ?";
    p.push(opts.cardId);
  }
  const rows = await db().select<{ category_id: string | null; total: number; n: number }>(
    `SELECT category_id, SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END) AS total, COUNT(*) AS n
     FROM fin_transactions WHERE ref_month BETWEEN ? AND ? AND kind IN ${kinds}${extra}
     GROUP BY category_id ORDER BY total DESC`,
    p,
  );
  return rows.map((r) => ({ categoryId: r.category_id, total: Number(r.total), count: Number(r.n) })).filter((r) => r.total !== 0);
}

/** Gasto (despesa líquida) por cartão no período. */
export async function cardTotals(fromMonth: string, toMonth: string): Promise<{ cardId: string | null; total: number }[]> {
  const rows = await db().select<{ card_id: string | null; total: number }>(
    `SELECT card_id, SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END) AS total
     FROM fin_transactions WHERE ref_month BETWEEN ? AND ? AND kind IN ('expense','refund') AND status = 'cleared'
     GROUP BY card_id ORDER BY total DESC`,
    [fromMonth, toMonth],
  );
  return rows.map((r) => ({ cardId: r.card_id, total: Number(r.total) }));
}

/**
 * Patrimônio registrado ao fim de cada mês: soma dos saldos iniciais + efeito de caixa de todas
 * as movimentações realizadas até o fim do mês. Transferências se anulam entre contas próprias.
 */
export async function balanceSeries(fromMonth: string, toMonth: string): Promise<{ month: string; balance: number }[]> {
  // O saldo inicial de cada conta entra no mês da sua data (sem data: desde sempre).
  const openings = await db().select<{ m: string; amount: number }>(
    "SELECT COALESCE(substr(opening_date, 1, 7), '0000-00') AS m, SUM(opening_balance) AS amount FROM fin_accounts GROUP BY m",
  );
  const rows = await db().select<{ m: string; delta: number }>(
    `SELECT substr(date, 1, 7) AS m, SUM(CASE
        WHEN kind = 'income' THEN amount
        WHEN kind = 'refund' AND card_id IS NULL THEN amount
        WHEN kind = 'expense' AND card_id IS NULL THEN -amount
        WHEN kind = 'card_payment' THEN -amount
        ELSE 0 END) AS delta
     FROM fin_transactions WHERE status = 'cleared' AND substr(date, 1, 7) <= ? GROUP BY m ORDER BY m`,
    [toMonth],
  );
  const deltas = new Map<string, number>();
  for (const r of [...openings.map((o) => ({ m: o.m, delta: o.amount })), ...rows]) deltas.set(r.m, (deltas.get(r.m) ?? 0) + Number(r.delta));
  let running = 0;
  for (const [m, d] of deltas) if (m < fromMonth) running += d;
  const out: { month: string; balance: number }[] = [];
  for (let m = fromMonth; m <= toMonth; m = addMonths(m, 1)) {
    running += deltas.get(m) ?? 0;
    out.push({ month: m, balance: running });
  }
  return out;
}

/** Quantos meses distintos têm movimentações realizadas (para decidir se há base para estimativas). */
export async function monthsWithData(): Promise<string[]> {
  const rows = await db().select<{ m: string }>(
    "SELECT DISTINCT ref_month AS m FROM fin_transactions WHERE status = 'cleared' AND kind IN ('income','expense') ORDER BY m",
  );
  return rows.map((r) => r.m);
}

export interface UpcomingEntry {
  key: string;
  date: string;
  label: string;
  amount: number;
  direction: "in" | "out";
  source: "planned" | "statement";
  txId?: string;
  cardId?: string;
  statement?: string;
}

/** Contas a pagar e a receber: movimentações previstas + faturas em aberto com saldo devedor. */
export async function upcoming(days = 45, ref = today()): Promise<UpcomingEntry[]> {
  const until = addDays(ref, days);
  const planned = await db().select<TxRow>(
    `SELECT * FROM fin_transactions WHERE status = 'planned' AND card_id IS NULL AND kind IN ('income','expense','transfer')
     AND date <= ? ORDER BY date`,
    [until],
  );
  const out: UpcomingEntry[] = planned.map((r) => ({
    key: `tx:${r.id}`,
    date: r.date,
    label: r.description || (r.kind === "income" ? "Receita prevista" : "Despesa prevista"),
    amount: Number(r.amount),
    direction: r.kind === "income" ? "in" : "out",
    source: "planned",
    txId: r.id,
  }));
  for (const card of await listCards()) {
    for (const s of await cardStatements(card, ref)) {
      const due = s.total - s.paid;
      if (due <= 0 || s.due > until || s.due < addDays(ref, -60)) continue;
      out.push({
        key: `st:${card.id}:${s.statement}`,
        date: s.due,
        label: `Fatura ${card.name}`,
        amount: due,
        direction: "out",
        source: "statement",
        cardId: card.id,
        statement: s.statement,
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/* ───────────────────────── Orçamento ───────────────────────── */

export async function getBudgets(month: string): Promise<Map<string, number>> {
  const rows = await db().select<{ category_id: string; amount: number }>("SELECT category_id, amount FROM fin_budgets WHERE month = ?", [month]);
  return new Map(rows.map((r) => [r.category_id, Number(r.amount)]));
}

export async function setBudget(month: string, categoryId: string, amount: number | null): Promise<void> {
  if (amount == null) await db().execute("DELETE FROM fin_budgets WHERE month = ? AND category_id = ?", [month, categoryId]);
  else
    await db().execute(
      "INSERT INTO fin_budgets (month, category_id, amount) VALUES (?, ?, ?) ON CONFLICT (month, category_id) DO UPDATE SET amount = excluded.amount",
      [month, categoryId, checkMoney(amount, "Limite", false)],
    );
  changed();
}

/** Mês mais recente, antes de `month`, que tem orçamento definido. */
export async function previousBudgetMonth(month: string): Promise<string | null> {
  const [r] = await db().select<{ m: string | null }>("SELECT MAX(month) AS m FROM fin_budgets WHERE month < ?", [month]);
  return r?.m ?? null;
}

/** Copia os limites de outro mês sem sobrescrever os que já existem no destino. */
export async function copyBudgets(fromMonth: string, toMonth: string): Promise<number> {
  const r = await db().execute(
    `INSERT OR IGNORE INTO fin_budgets (month, category_id, amount) SELECT ?, category_id, amount FROM fin_budgets WHERE month = ?`,
    [toMonth, fromMonth],
  );
  changed();
  return r.rowsAffected;
}

/* ───────────────────────── Recorrências ───────────────────────── */

interface RecRow {
  id: string;
  kind: Recurrence["kind"];
  amount: number;
  description: string;
  category_id: string | null;
  account_id: string | null;
  to_account_id: string | null;
  card_id: string | null;
  payment_method: string | null;
  frequency: Recurrence["frequency"];
  start_date: string;
  end_date: string | null;
  active: number;
}

const toRec = (r: RecRow): Recurrence => ({
  id: r.id,
  kind: r.kind,
  amount: Number(r.amount),
  description: r.description,
  categoryId: r.category_id,
  accountId: r.account_id,
  toAccountId: r.to_account_id,
  cardId: r.card_id,
  paymentMethod: r.payment_method,
  frequency: r.frequency,
  startDate: r.start_date,
  endDate: r.end_date,
  active: bool(r.active),
});

export async function listRecurrences(): Promise<Recurrence[]> {
  return (await db().select<RecRow>("SELECT * FROM fin_recurrences ORDER BY active DESC, description")).map(toRec);
}

export type RecurrenceInput = Omit<Recurrence, "id" | "active">;

export async function createRecurrence(input: RecurrenceInput): Promise<string> {
  // Valida com as mesmas regras de uma movimentação comum.
  const card = await cardFor(input.cardId);
  const t = normalizeTx({ ...input, date: input.startDate }, card);
  if (input.endDate) checkDate(input.endDate, "Data final");
  if (!t.description) throw new ValidationError("Dê uma descrição à recorrência.");
  const id = newId();
  await db().execute(
    `INSERT INTO fin_recurrences (id, kind, amount, description, category_id, account_id, to_account_id, card_id, payment_method,
       frequency, start_date, end_date, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [id, t.kind, t.amount, t.description, t.categoryId, t.accountId, t.toAccountId, t.cardId, t.paymentMethod, input.frequency, t.date, input.endDate ?? null, nowIso()],
  );
  await materializeRecurrences();
  return id;
}

/**
 * Encerra a recorrência. As ocorrências previstas futuras são removidas; as passadas e as já
 * realizadas permanecem como registro.
 */
export async function stopRecurrence(id: string, ref = today()): Promise<void> {
  await db().transaction([
    { sql: "UPDATE fin_recurrences SET active = 0, end_date = COALESCE(end_date, ?) WHERE id = ?", params: [ref, id] },
    { sql: "DELETE FROM fin_transactions WHERE recurrence_id = ? AND status = 'planned' AND date > ?", params: [id, ref] },
  ]);
  changed();
}

/** Datas de ocorrência entre `start` e `until` (inclusive). */
export function occurrences(r: Pick<Recurrence, "frequency" | "startDate" | "endDate">, until: string): string[] {
  const out: string[] = [];
  const end = r.endDate && r.endDate < until ? r.endDate : until;
  const startDay = parseLocalDate(r.startDate).getDate();
  for (let i = 0; i < 600; i++) {
    let d: string;
    if (r.frequency === "weekly") d = addDays(r.startDate, i * 7);
    else if (r.frequency === "monthly") d = dayIn(addMonths(monthOf(r.startDate), i), startDay);
    else d = dayIn(addMonths(monthOf(r.startDate), i * 12), startDay);
    if (d > end) break;
    out.push(d);
  }
  return out;
}

/**
 * Gera as ocorrências previstas das recorrências ativas até `horizonDays` à frente. É idempotente:
 * a restrição UNIQUE (recurrence_id, date) impede duplicatas e preserva o que o usuário editou.
 */
export async function materializeRecurrences(horizonDays = 62, ref = today()): Promise<number> {
  const until = addDays(ref, horizonDays);
  let created = 0;
  for (const r of (await listRecurrences()).filter((x) => x.active)) {
    const card = await cardFor(r.cardId);
    if (r.cardId && !card) continue;
    const rows: NormalTx[] = occurrences(r, until).map((date) => ({
      ...normalizeTx({ ...r, date, status: "planned", recurrenceId: r.id }, card),
      id: newId(),
      installmentGroup: null,
    }));
    if (rows.length) created += await insertMany(rows, true);
  }
  if (created) changed();
  return created;
}

/* ───────────────────────── Importações ───────────────────────── */

export async function recordImport(
  meta: { fileName: string; storedPath: string | null; format: string; accountId: string | null; cardId: string | null; skipped: number },
  rows: TxInput[],
): Promise<{ importId: string; imported: number }> {
  const importId = newId();
  // Validação antes de gravar qualquer coisa.
  const cards = new Map<string, Card | null>();
  const normal: NormalTx[] = [];
  for (const input of rows) {
    if (input.cardId && !cards.has(input.cardId)) cards.set(input.cardId, await getCard(input.cardId));
    normal.push({ ...normalizeTx({ ...input, importId }, input.cardId ? cards.get(input.cardId)! : null), id: newId(), installmentGroup: null });
  }
  // Lote, linhas e contagem numa única transação: uma importação nunca fica pela metade.
  await db().transaction([
    {
      sql: `INSERT INTO fin_imports (id, file_name, stored_path, format, account_id, card_id, imported_count, skipped_count, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      params: [importId, meta.fileName, meta.storedPath, meta.format, meta.accountId, meta.cardId, meta.skipped, nowIso()],
    },
    ...insertStatements(normal),
    { sql: "UPDATE fin_imports SET imported_count = (SELECT COUNT(*) FROM fin_transactions WHERE import_id = ?) WHERE id = ?", params: [importId, importId] },
  ]);
  changed();
  return { importId, imported: normal.length };
}

export async function listImports(): Promise<ImportBatch[]> {
  const rows = await db().select<{
    id: string;
    file_name: string;
    stored_path: string | null;
    format: string;
    account_id: string | null;
    card_id: string | null;
    imported_count: number;
    skipped_count: number;
    undone_at: string | null;
    created_at: string;
  }>("SELECT * FROM fin_imports ORDER BY created_at DESC");
  return rows.map((r) => ({
    id: r.id,
    fileName: r.file_name,
    storedPath: r.stored_path,
    format: r.format,
    accountId: r.account_id,
    cardId: r.card_id,
    importedCount: Number(r.imported_count),
    skippedCount: Number(r.skipped_count),
    undoneAt: r.undone_at,
    createdAt: r.created_at,
  }));
}

/** Desfaz uma importação inteira: remove as movimentações daquele lote e registra quando foi desfeita. */
export async function undoImport(importId: string): Promise<number> {
  const [removed] = await db().transaction([
    { sql: "DELETE FROM fin_transactions WHERE import_id = ?", params: [importId] },
    { sql: "UPDATE fin_imports SET undone_at = ? WHERE id = ?", params: [nowIso(), importId] },
  ]);
  changed();
  return removed;
}

/** Movimentações existentes na janela de datas, para a detecção de duplicatas da importação. */
export async function existingForDedup(target: { accountId?: string | null; cardId?: string | null }, fromDate: string, toDate: string): Promise<Transaction[]> {
  return listTransactions({
    fromDate: addDays(fromDate, -3),
    toDate: addDays(toDate, 3),
    accountId: target.accountId ?? undefined,
    cardId: target.cardId ?? undefined,
  });
}

/** Histórico descrição → categoria, usado para sugerir categorias na importação. */
export async function categoryHistory(): Promise<{ description: string; categoryId: string }[]> {
  return db().select<{ description: string; categoryId: string }>(
    `SELECT description, category_id AS categoryId FROM fin_transactions
     WHERE category_id IS NOT NULL AND description <> '' ORDER BY updated_at DESC LIMIT 3000`,
  );
}

/* ───────────────────────── Regras de categorização ───────────────────────── */

export interface FinRule {
  id: string;
  pattern: string;
  categoryId: string;
  position: number;
}

export async function listRules(): Promise<FinRule[]> {
  const rows = await db().select<{ id: string; pattern: string; category_id: string; position: number }>(
    "SELECT id, pattern, category_id, position FROM fin_rules ORDER BY position, created_at",
  );
  return rows.map((r) => ({ id: r.id, pattern: r.pattern, categoryId: r.category_id, position: Number(r.position) }));
}

export async function createRule(pattern: string, categoryId: string): Promise<string> {
  const p = requireText(pattern, "Texto da regra", 80);
  if (normalizeDescription(p).length < 2) throw new ValidationError("A regra precisa de pelo menos 2 letras (números e sinais são ignorados).");
  const id = newId();
  await db().execute(
    "INSERT INTO fin_rules (id, pattern, category_id, position, created_at) VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM fin_rules), ?)",
    [id, p, categoryId, nowIso()],
  );
  changed();
  return id;
}

export async function deleteRule(id: string): Promise<void> {
  await db().execute("DELETE FROM fin_rules WHERE id = ?", [id]);
  changed();
}

/**
 * Aplica as regras às movimentações realizadas ou previstas que ainda não têm categoria.
 * Nunca troca uma categoria já escolhida. Tudo numa transação.
 */
export async function applyRulesToUncategorized(): Promise<number> {
  const [rules, cats] = await Promise.all([listRules(), listFinCategories()]);
  if (!rules.length) return 0;
  const rows = await db().select<{ id: string; kind: TxKind; description: string }>(
    "SELECT id, kind, description FROM fin_transactions WHERE category_id IS NULL AND kind IN ('income','expense','refund')",
  );
  const updates: Statement[] = [];
  for (const r of rows) {
    const cat = matchRule(r.description, r.kind === "income" ? "income" : "expense", rules, cats);
    if (cat) updates.push({ sql: "UPDATE fin_transactions SET category_id = ?, updated_at = ? WHERE id = ? AND category_id IS NULL", params: [cat, nowIso(), r.id] });
  }
  const n = (await db().transaction(updates)).reduce((a, b) => a + b, 0);
  if (n) changed();
  return n;
}

