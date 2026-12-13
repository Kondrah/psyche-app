import { TxKind } from "../lib/finance";

export type AccountType = "checking" | "savings" | "cash" | "investment" | "wallet" | "other";

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  checking: "Conta corrente",
  savings: "Poupança",
  cash: "Dinheiro em espécie",
  investment: "Investimento",
  wallet: "Carteira digital",
  other: "Outra",
};

export interface Account {
  id: string;
  name: string;
  institution: string;
  type: AccountType;
  /** Centavos. */
  openingBalance: number;
  openingDate: string | null;
  archivedAt: string | null;
  createdAt: string;
}

export interface Card {
  id: string;
  name: string;
  issuer: string;
  limitAmount: number | null;
  closingDay: number;
  dueDay: number;
  paymentAccountId: string | null;
  archivedAt: string | null;
  createdAt: string;
}

export interface FinCategory {
  id: string;
  kind: "expense" | "income";
  name: string;
  position: number;
}

export type TxStatus = "planned" | "cleared";

export const PAYMENT_METHODS = ["Débito", "Crédito", "Pix", "Boleto", "Dinheiro", "Transferência", "Débito automático", "Outro"] as const;

export interface Transaction {
  id: string;
  kind: TxKind;
  status: TxStatus;
  /** Sempre positivo, em centavos; o sentido vem de `kind`. */
  amount: number;
  date: string;
  refMonth: string;
  description: string;
  categoryId: string | null;
  accountId: string | null;
  toAccountId: string | null;
  cardId: string | null;
  statement: string | null;
  paymentMethod: string | null;
  notes: string;
  installmentGroup: string | null;
  installmentNo: number | null;
  installmentTotal: number | null;
  recurrenceId: string | null;
  importId: string | null;
  importRef: string | null;
  attachmentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Recurrence {
  id: string;
  kind: "income" | "expense" | "transfer";
  amount: number;
  description: string;
  categoryId: string | null;
  accountId: string | null;
  toAccountId: string | null;
  cardId: string | null;
  paymentMethod: string | null;
  frequency: "weekly" | "monthly" | "yearly";
  startDate: string;
  endDate: string | null;
  active: boolean;
}

export interface ImportBatch {
  id: string;
  fileName: string;
  storedPath: string | null;
  format: string;
  accountId: string | null;
  cardId: string | null;
  importedCount: number;
  skippedCount: number;
  undoneAt: string | null;
  createdAt: string;
}

export interface StatementSummary {
  statement: string;
  charges: number;
  credits: number;
  paid: number;
  /** charges − credits. */
  total: number;
  closing: string;
  due: string;
  state: "open" | "closed" | "paid" | "overdue";
}
