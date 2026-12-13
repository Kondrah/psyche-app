/** Preferência e cotação para ver o total do Tesouro em Bitcoin (só exibição). */
import { nowIso, ValidationError } from "../../lib/util";
import { getSetting, setSetting } from "./settings";

export interface BtcSettings {
  /** Mostrar os totais em BTC em vez de reais. */
  show: boolean;
  /** Centavos de real por 1 BTC; null enquanto não houver cotação. */
  rate: number | null;
  /** Quando a cotação foi obtida (ISO). */
  at: string | null;
  /** De onde veio: nome da fonte ou "digitada". */
  source: string | null;
}

const KEY = "finance.btc";
export const getBtc = () => getSetting<BtcSettings>(KEY, { show: false, rate: null, at: null, source: null });

export async function setBtcShow(show: boolean): Promise<void> {
  await setSetting(KEY, { ...(await getBtc()), show });
}

/** Guarda a cotação e, salvo indicação contrária, passa a exibir em BTC. */
export async function setBtcRate(rate: number, source: string, show = true): Promise<void> {
  if (!Number.isInteger(rate) || rate <= 0) throw new ValidationError("A cotação precisa ser maior que zero.");
  await setSetting<BtcSettings>(KEY, { show, rate, at: nowIso(), source });
}
