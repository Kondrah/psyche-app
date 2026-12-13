/**
 * Exibição em Bitcoin: os valores continuam guardados em centavos de real; aqui só se divide pela
 * cotação (centavos por 1 BTC) para mostrar. Nada é convertido nem gravado em BTC.
 */
const BTC = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 8, maximumFractionDigits: 8 });

/** "₿ 0,01234567"; `null` sem cotação válida. */
export function formatBtc(cents: number, rateCents: number | null | undefined): string | null {
  if (!rateCents || !Number.isFinite(rateCents) || rateCents <= 0) return null;
  // Arredonda em satoshis antes de formatar, para um valor minúsculo não virar "−0,00000000".
  const sats = Math.round((Math.abs(cents) / rateCents) * 1e8);
  return `${cents < 0 && sats > 0 ? "−" : ""}₿ ${BTC.format(sats / 1e8)}`;
}

/** Só o número, para o campo de edição: "0,03517044". */
export const formatBtcAmount = (cents: number, rateCents: number): string => {
  const sats = Math.round((Math.abs(cents) / rateCents) * 1e8);
  return `${cents < 0 && sats > 0 ? "-" : ""}${BTC.format(sats / 1e8)}`;
};

/**
 * Texto digitado → satoshis. Vírgula é decimal; sem vírgula, um único ponto também é ("0.5").
 * Retorna `null` se não for um valor.
 */
export function parseBtc(input: string): number | null {
  let s = input.replace(/₿|BTC/gi, "").replace(/\s+/g, "").replace(/^[−–]/, "-");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const sats = Math.round(Number(s) * 1e8);
  // 21 milhões: não existe mais do que isso.
  return Number.isSafeInteger(sats) && Math.abs(sats) <= 21e14 ? sats : null;
}

export const btcToCents = (sats: number, rateCents: number): number => Math.round((sats / 1e8) * rateCents);
