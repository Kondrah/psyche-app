/**
 * Dinheiro é sempre guardado em centavos inteiros. Números de ponto flutuante acumulam erros
 * (0,1 + 0,2 ≠ 0,3), o que é inaceitável em saldos. A conversão para reais acontece só na exibição.
 */
const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const NUM = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatMoney = (cents: number): string => BRL.format(cents / 100);

/** "1.234,56" sem símbolo (para campos de edição e tabelas densas). */
export const formatAmount = (cents: number): string => NUM.format(cents / 100);

/** "R$ 1,2 mil" — rótulos de eixo e gráficos. */
export function formatMoneyShort(cents: number): string {
  const v = Math.abs(cents) / 100;
  const sign = cents < 0 ? "−" : "";
  if (v >= 1_000_000) return `${sign}R$ ${(v / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (v >= 1_000) return `${sign}R$ ${(v / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return `${sign}R$ ${Math.round(v)}`;
}

/**
 * Converte o texto digitado ou importado em centavos. Aceita os formatos brasileiro ("1.234,56")
 * e internacional ("1,234.56" ou "1234.56"), o símbolo R$, sinal negativo, parênteses contábeis
 * "(12,00)" e o sufixo "D" ou "C" de alguns extratos. Retorna `null` se não for um valor.
 */
export function parseMoney(input: string | number | null | undefined): number | null {
  if (input == null) return null;
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input * 100) : null;
  let s = input.trim().replace(/ /g, " ");
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  const dc = s.match(/\s*([DC])$/i);
  if (dc) {
    if (dc[1].toUpperCase() === "D") negative = !negative;
    s = s.slice(0, -dc[0].length);
  }
  s = s.replace(/R\$|BRL/gi, "").replace(/\s+/g, "");
  if (/^[-−–]/.test(s)) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith("+")) s = s.slice(1);
  if (/[-−–]$/.test(s)) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let normalized: string;
  if (lastComma >= 0 && lastDot >= 0) {
    // O separador que aparece por último é o decimal.
    normalized = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    const decimals = s.length - lastComma - 1;
    const commas = s.split(",").length - 1;
    normalized = commas === 1 && decimals !== 3 ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if (lastDot >= 0) {
    const decimals = s.length - lastDot - 1;
    const dots = s.split(".").length - 1;
    // "1.234" num contexto brasileiro é milhar; "12.5" ou "12.50" é decimal.
    normalized = dots === 1 && decimals !== 3 ? s : s.replace(/\./g, "");
  } else normalized = s;

  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;
  const cents = Math.round(value * 100);
  return negative ? -cents : cents;
}

/** Divide um total em `n` parcelas inteiras; a diferença de centavos vai para a primeira. */
export function splitInstallments(totalCents: number, n: number): number[] {
  const count = Math.max(1, Math.floor(n));
  const base = Math.trunc(totalCents / count);
  const rest = totalCents - base * count;
  return Array.from({ length: count }, (_, i) => (i === 0 ? base + rest : base));
}
