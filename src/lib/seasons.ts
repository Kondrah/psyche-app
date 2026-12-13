/**
 * O ano litúrgico como unidade de tempo (relatório externo, ideia 4): os períodos de um ano
 * litúrgico, do 1º Domingo do Advento ao sábado antes do Advento seguinte.
 */
import { addDays } from "./dates";
import { adventStart, baptism, easter, Region } from "./liturgy";

export type PeriodKey = "advent" | "christmas" | "ordinary1" | "lent" | "triduum" | "easter" | "ordinary2";

export const PERIOD_LABEL: Record<PeriodKey, string> = {
  advent: "Advento",
  christmas: "Tempo do Natal",
  ordinary1: "Tempo Comum (1ª parte)",
  lent: "Quaresma",
  triduum: "Tríduo Pascal",
  easter: "Tempo Pascal",
  ordinary2: "Tempo Comum (2ª parte)",
};

export interface Period {
  key: PeriodKey;
  from: string;
  to: string;
}

/** Períodos do ano litúrgico `year` (o ano civil em que ele termina: 2027 = Advento de 2026 em diante). */
export function seasonPeriods(year: number, region: Region = "brasil"): Period[] {
  const start = adventStart(year - 1);
  const e = easter(year);
  const bapt = baptism(year, region);
  const ash = addDays(e, -46);
  const holyThursday = addDays(e, -3);
  const pentecost = addDays(e, 49);
  return [
    { key: "advent", from: start, to: `${year - 1}-12-24` },
    { key: "christmas", from: `${year - 1}-12-25`, to: bapt },
    { key: "ordinary1", from: addDays(bapt, 1), to: addDays(ash, -1) },
    { key: "lent", from: ash, to: addDays(holyThursday, -1) },
    { key: "triduum", from: holyThursday, to: addDays(e, -1) },
    { key: "easter", from: e, to: pentecost },
    { key: "ordinary2", from: addDays(pentecost, 1), to: addDays(adventStart(year), -1) },
  ];
}

/** Ano litúrgico que contém a data. */
export const liturgicalYearOf = (date: string): number => {
  const y = Number(date.slice(0, 4));
  return date >= adventStart(y) ? y + 1 : y;
};
