/**
 * Etapa de revisão da importação: transforma linhas brutas em candidatas a movimentação,
 * identifica duplicatas e sugere categorias. Nada aqui grava no banco.
 */
import { TxKind } from "../../lib/finance";
import { Card, FinCategory, Transaction } from "../../types/finance";
import { RawLine } from "./parse";

export interface ImportTarget {
  accountId: string | null;
  card: Card | null;
}

export type DuplicateLevel = "exact" | "probable" | "in-file" | null;

export interface ReviewRow {
  key: string;
  include: boolean;
  date: string | null;
  description: string;
  /** Centavos, sempre positivo. */
  amount: number | null;
  kind: TxKind;
  /** Destino de transferência ou cartão de um pagamento de fatura, quando aplicável. */
  counterpartId: string | null;
  categoryId: string | null;
  categorySuggested: boolean;
  duplicate: DuplicateLevel;
  duplicateHint: string | null;
  note: string | null;
  installment?: { no: number; total: number };
  importRef: string | null;
  raw: string;
}

/** Normaliza descrições para comparar: minúsculas, sem acentos, sem números e prefixos de adquirentes. */
export function normalizeDescription(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(compra|pagamento|pagto|pag|pix|enviado|recebido|transf(erencia)?|deb(ito)?|cred(ito)?|cartao|no|na|em|com)\b/g, " ")
    .replace(/\b(parc(ela)?\.?\s*)?\d{1,2}\s*(\/|de)\s*\d{1,2}\b/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const descKey = (s: string) => normalizeDescription(s).split(" ").filter((w) => w.length > 1).slice(0, 3).join(" ");

function similarity(a: string, b: string): number {
  const A = new Set(normalizeDescription(a).split(" ").filter((w) => w.length > 1));
  const B = new Set(normalizeDescription(b).split(" ").filter((w) => w.length > 1));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / Math.min(A.size, B.size);
}

const dayDiff = (a: string, b: string) => Math.abs(Date.parse(`${a}T12:00:00`) - Date.parse(`${b}T12:00:00`)) / 86_400_000;

/** Regras por palavra-chave, ligadas aos nomes das categorias iniciais. Renomeadas, deixam de casar. */
const KEYWORDS: [RegExp, string][] = [
  [/supermerc|mercado|atacad|assai|carrefour|pao de acucar|hortifruti|sacolao|extra hiper/, "Mercado"],
  [/ifood|ifd|rappi|restaurante|lanchonete|padaria|burger|pizza|cafe|starbucks|mcdonald|outback|sushi|bar e/, "Alimentação fora"],
  [/uber|99app|99 pop|taxi|posto|combust|ipiranga|shell|petrobras|estapar|metro|onibus|sem parar|conectcar|pedagio|bilhete unico/, "Transporte"],
  [/farmac|drogaria|droga|raia|pacheco|panvel|hospital|clinica|laborat|unimed|odonto|amil|bradesco saude/, "Saúde"],
  [/netflix|spotify|prime video|amazon prime|disney|hbo|youtube|apple com|icloud|google one|deezer|globoplay|paramount|chatgpt|openai/, "Assinaturas"],
  [/energia|enel|light|cemig|copel|sabesp|cedae|agua|claro|vivo|tim |internet|telefon|gas natural|comgas/, "Contas e serviços"],
  [/escola|faculdade|universidade|curso|udemy|alura|coursera|livraria|amazon livros|estante virtual/, "Educação"],
  [/cinema|ingresso|steam|playstation|xbox|nintendo|teatro|show|sympla/, "Lazer"],
  [/renner|riachuelo|c a |zara|shein|centauro|netshoes|hering|marisa/, "Vestuário"],
  [/aluguel|condominio|iptu|imobiliaria/, "Moradia"],
  [/dizimo|paroquia|diocese|igreja|doacao|mitra/, "Doações e dízimo"],
  [/hotel|airbnb|booking|latam|gol linhas|azul linhas|decolar|passagem/, "Viagens"],
  [/iof|anuidade|tarifa|juros|multa|imposto|darf|ipva|licenciamento/, "Impostos e taxas"],
  [/barbear|salao|cabeleire|estetica|manicure/, "Cuidados pessoais"],
  [/salario|folha|remuneracao|proventos|pro labore/, "Salário"],
  [/rendimento|dividendo|juros sobre capital|resgate/, "Rendimentos"],
];

/** Regra do usuário: "descrição contém `pattern` → categoria". */
export interface CategoryRule {
  pattern: string;
  categoryId: string;
}

/** Primeira regra do usuário que casa com a descrição (na ordem da lista), do mesmo lado. */
export function matchRule(description: string, side: "expense" | "income", rules: CategoryRule[], categories: FinCategory[]): string | null {
  const plain = ` ${normalizeDescription(description)} `;
  const ownIds = new Set(sideCategories(categories, side).map((c) => c.id));
  for (const r of rules) {
    const p = normalizeDescription(r.pattern);
    if (p && plain.includes(p) && ownIds.has(r.categoryId)) return r.categoryId;
  }
  return null;
}

/** Ordem: regras do usuário → histórico do próprio usuário → palavras-chave embutidas. */
export function suggestCategory(
  description: string,
  side: "expense" | "income",
  history: Map<string, string>,
  categories: FinCategory[],
  rules: CategoryRule[] = [],
): string | null {
  const ruled = matchRule(description, side, rules, categories);
  if (ruled) return ruled;
  const key = descKey(description);
  const own = sideCategories(categories, side);
  const fromHistory = key ? history.get(key) : undefined;
  if (fromHistory && own.some((c) => c.id === fromHistory)) return fromHistory;
  const plain = ` ${normalizeDescription(description)} `;
  for (const [re, name] of KEYWORDS) {
    if (re.test(plain)) {
      const c = own.find((x) => x.name === name);
      if (c) return c.id;
    }
  }
  return null;
}

const sideCategories = (all: FinCategory[], side: "expense" | "income") => all.filter((c) => c.kind === side);

export function buildHistory(rows: { description: string; categoryId: string }[]): Map<string, string> {
  const map = new Map<string, string>();
  // As linhas chegam da mais recente para a mais antiga: a primeira ocorrência vence.
  for (const r of rows) {
    const k = descKey(r.description);
    if (k && !map.has(k)) map.set(k, r.categoryId);
  }
  return map;
}

const CARD_PAYMENT_RE = /pagamento (de )?fatura|pgto fatura|pag fatura|pagamento recebido|pagto cartao|fatura cartao|pagamento cartao/i;

/**
 * Monta as linhas de revisão. Regras de sinal:
 * - Conta: valor negativo é despesa, positivo é receita.
 * - Cartão: valor positivo é compra (despesa), negativo é estorno. Pagamentos de fatura que
 *   aparecem na fatura ficam desmarcados, porque o pagamento é registrado pela conta e contá-lo
 *   aqui também o duplicaria.
 * `invert` troca o sentido para arquivos que usam a convenção oposta.
 */
export function buildReview(
  lines: RawLine[],
  target: ImportTarget,
  existing: Transaction[],
  history: Map<string, string>,
  categories: FinCategory[],
  opts: { invert?: boolean; cards?: Card[]; rules?: CategoryRule[] } = {},
): ReviewRow[] {
  const seen = new Map<string, number>();
  return lines.map((l, i) => {
    const signed = l.amount == null ? null : opts.invert ? -l.amount : l.amount;
    let kind: TxKind;
    let include = true;
    let note: string | null = null;
    let counterpartId: string | null = null;

    if (target.card) {
      kind = signed != null && signed < 0 ? "refund" : "expense";
      if (signed != null && signed < 0 && CARD_PAYMENT_RE.test(l.description)) {
        include = false;
        note = "Pagamento da fatura: registre-o pela conta pagadora para não contar duas vezes.";
      }
    } else {
      kind = signed != null && signed > 0 ? "income" : "expense";
      if (kind === "expense" && CARD_PAYMENT_RE.test(l.description) && opts.cards?.length) {
        const preferred = opts.cards.find((c) => c.paymentAccountId === target.accountId) ?? opts.cards[0];
        kind = "card_payment";
        counterpartId = preferred.id;
        note = "Parece pagamento de fatura: não conta como despesa (as compras já estão no cartão).";
      }
    }

    // Duplicatas no banco: mesmo identificador do banco, ou mesmo valor, data próxima e descrição parecida.
    let duplicate: DuplicateLevel = null;
    let duplicateHint: string | null = null;
    const amount = signed == null ? null : Math.abs(signed);
    if (l.date && amount != null) {
      const exact = l.ref ? existing.find((t) => t.importRef === l.ref) : undefined;
      const probable =
        exact ??
        existing.find(
          (t) => t.amount === amount && dayDiff(t.date, l.date!) <= 2 && (similarity(t.description, l.description) >= 0.5 || t.date === l.date),
        );
      if (exact || probable) {
        const hit = (exact ?? probable)!;
        duplicate = exact ? "exact" : "probable";
        duplicateHint = `Já registrado: ${hit.description || "(sem descrição)"} em ${hit.date.split("-").reverse().join("/")}`;
        include = false;
      } else {
        const k = `${l.date}|${amount}|${descKey(l.description)}`;
        const n = (seen.get(k) ?? 0) + 1;
        seen.set(k, n);
        if (n > 1) {
          duplicate = "in-file";
          duplicateHint = `Aparece ${n}× no arquivo com mesma data, valor e descrição. Confira se são compras distintas.`;
        }
      }
    }

    const side = kind === "income" ? "income" : "expense";
    const categoryId = kind === "card_payment" ? null : suggestCategory(l.description, side, history, categories, opts.rules);
    if (!l.date || amount == null || amount === 0) {
      include = false;
      note = "Data ou valor não reconhecidos. Corrija antes de incluir.";
    }
    return {
      key: `${i}`,
      include,
      date: l.date,
      description: l.description,
      amount,
      kind,
      counterpartId,
      categoryId,
      categorySuggested: categoryId != null,
      duplicate,
      duplicateHint,
      note,
      installment: l.installment,
      importRef: l.ref ?? null,
      raw: l.raw,
    };
  });
}

/** Problema impeditivo de uma linha marcada para importação, ou null se está pronta. */
export function rowProblem(r: ReviewRow): string | null {
  if (!r.date) return "Informe a data.";
  if (!r.amount || r.amount <= 0) return "Informe um valor maior que zero.";
  if ((r.kind === "transfer" || r.kind === "card_payment") && !r.counterpartId)
    return r.kind === "transfer" ? "Escolha a conta de destino." : "Escolha o cartão pago.";
  return null;
}
