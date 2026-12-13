/**
 * Calendário litúrgico calculado localmente (Rito Romano, forma ordinária), sem internet.
 *
 * O que é calculado com regras fixas e verificável: data da Páscoa (cômputo gregoriano), tempos
 * litúrgicos, semanas, domingos, celebrações móveis, ciclo dominical (A/B/C), ano ferial (I/II) e
 * semana do Saltério. Celebrações fixas vêm de uma tabela embutida com as solenidades, festas e
 * memórias obrigatórias do Calendário Romano Geral (as memórias facultativas e os calendários
 * próprios de dioceses e congregações não estão incluídos). A precedência segue, de forma
 * simplificada, a Tabela dos Dias Litúrgicos das Normas Universais do Ano Litúrgico.
 *
 * Leituras e textos da Liturgia das Horas NÃO são gerados: o app mostra a referência do dia e
 * permite registrar o texto a partir de uma fonte oficial.
 */
import { addDays, parseLocalDate, toLocalDate } from "./dates";

export type Region = "geral" | "brasil";
export type Rank = "solemnity" | "feast" | "memorial" | "sunday" | "weekday";
export type Season = "advent" | "christmas" | "ordinary" | "lent" | "triduum" | "easter";
export type LitColor = "roxo" | "branco" | "verde" | "vermelho" | "rosa";

export const RANK_LABEL: Record<Rank, string> = {
  solemnity: "Solenidade",
  feast: "Festa",
  memorial: "Memória",
  sunday: "Domingo",
  weekday: "Dia de semana",
};

export const SEASON_LABEL: Record<Season, string> = {
  advent: "Advento",
  christmas: "Tempo do Natal",
  ordinary: "Tempo Comum",
  lent: "Quaresma",
  triduum: "Tríduo Pascal",
  easter: "Tempo Pascal",
};

/* ───────────── Datas-base ───────────── */

/** Domingo de Páscoa (algoritmo anônimo gregoriano / Meeus–Jones–Butcher). */
export function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const dow = (d: string) => parseLocalDate(d).getDay();
const diffDays = (a: string, b: string) => Math.round((parseLocalDate(a).getTime() - parseLocalDate(b).getTime()) / 86_400_000);
const sundayOnOrBefore = (d: string) => addDays(d, -dow(d));

/** 1º Domingo do Advento do ano civil `year` (domingo entre 27/nov e 3/dez). */
export function adventStart(year: number): string {
  const christmas = `${year}-12-25`;
  const w = dow(christmas);
  return addDays(christmas, -(w === 0 ? 7 : w) - 21);
}

/** Epifania: 6/jan no calendário geral; no Brasil, o domingo entre 2 e 8 de janeiro. */
export function epiphany(year: number, region: Region): string {
  if (region === "geral") return `${year}-01-06`;
  const jan2 = `${year}-01-02`;
  return addDays(jan2, (7 - dow(jan2)) % 7);
}

/** Batismo do Senhor: domingo depois da Epifania; se a Epifania cair em 7 ou 8/jan, segunda-feira seguinte. */
export function baptism(year: number, region: Region): string {
  const ep = epiphany(year, region);
  const day = Number(ep.slice(8));
  if (dow(ep) === 0 && day >= 7) return addDays(ep, 1);
  return addDays(ep, 7 - dow(ep) || 7);
}

export interface YearKeys {
  easter: string;
  ashWednesday: string;
  palmSunday: string;
  pentecost: string;
  ascension: string;
  christKing: string;
  adventStart: string;
  baptism: string;
  epiphany: string;
}

export function yearKeys(year: number, region: Region): YearKeys {
  const e = easter(year);
  const adv = adventStart(year);
  return {
    easter: e,
    ashWednesday: addDays(e, -46),
    palmSunday: addDays(e, -7),
    pentecost: addDays(e, 49),
    ascension: region === "brasil" ? addDays(e, 42) : addDays(e, 39),
    christKing: addDays(adv, -7),
    adventStart: adv,
    baptism: baptism(year, region),
    epiphany: epiphany(year, region),
  };
}

/* ───────────── Tabela de celebrações fixas ───────────── */

interface Fixed {
  md: string;
  name: string;
  rank: "solemnity" | "feast" | "memorial";
  color: LitColor;
  lord?: boolean;
  region?: Region;
  /** Observação exibida (ex.: transferência costumeira no Brasil). */
  note?: string;
}

const R: LitColor = "vermelho";
const W: LitColor = "branco";

const BR_TRANSFER = "No Brasil, esta solenidade costuma ser transferida para o domingo seguinte. Confira o calendário da sua diocese.";

/** Calendário Romano Geral: solenidades, festas e memórias obrigatórias com data fixa. */
export const FIXED: Fixed[] = [
  { md: "01-01", name: "Santa Maria, Mãe de Deus", rank: "solemnity", color: W },
  { md: "01-02", name: "São Basílio Magno e São Gregório Nazianzeno, bispos e doutores", rank: "memorial", color: W },
  { md: "01-17", name: "Santo Antão, abade", rank: "memorial", color: W },
  { md: "01-21", name: "Santa Inês, virgem e mártir", rank: "memorial", color: R },
  { md: "01-24", name: "São Francisco de Sales, bispo e doutor", rank: "memorial", color: W },
  { md: "01-25", name: "Conversão de São Paulo, apóstolo", rank: "feast", color: W },
  { md: "01-26", name: "São Timóteo e São Tito, bispos", rank: "memorial", color: W },
  { md: "01-28", name: "São Tomás de Aquino, presbítero e doutor", rank: "memorial", color: W },
  { md: "01-31", name: "São João Bosco, presbítero", rank: "memorial", color: W },
  { md: "02-02", name: "Apresentação do Senhor", rank: "feast", color: W, lord: true },
  { md: "02-05", name: "Santa Águeda, virgem e mártir", rank: "memorial", color: R },
  { md: "02-06", name: "São Paulo Miki e companheiros, mártires", rank: "memorial", color: R },
  { md: "02-10", name: "Santa Escolástica, virgem", rank: "memorial", color: W },
  { md: "02-22", name: "Cátedra de São Pedro, apóstolo", rank: "feast", color: W },
  { md: "02-23", name: "São Policarpo, bispo e mártir", rank: "memorial", color: R },
  { md: "03-07", name: "Santas Perpétua e Felicidade, mártires", rank: "memorial", color: R },
  { md: "03-19", name: "São José, esposo da Virgem Maria", rank: "solemnity", color: W },
  { md: "03-25", name: "Anunciação do Senhor", rank: "solemnity", color: W, lord: true },
  { md: "04-25", name: "São Marcos, evangelista", rank: "feast", color: R },
  { md: "04-29", name: "Santa Catarina de Sena, virgem e doutora", rank: "memorial", color: W },
  { md: "05-02", name: "Santo Atanásio, bispo e doutor", rank: "memorial", color: W },
  { md: "05-03", name: "São Filipe e São Tiago, apóstolos", rank: "feast", color: R },
  { md: "05-14", name: "São Matias, apóstolo", rank: "feast", color: R },
  { md: "05-26", name: "São Filipe Néri, presbítero", rank: "memorial", color: W },
  { md: "05-31", name: "Visitação de Nossa Senhora", rank: "feast", color: W },
  { md: "06-01", name: "São Justino, mártir", rank: "memorial", color: R },
  { md: "06-03", name: "São Carlos Lwanga e companheiros, mártires", rank: "memorial", color: R },
  { md: "06-05", name: "São Bonifácio, bispo e mártir", rank: "memorial", color: R },
  { md: "06-11", name: "São Barnabé, apóstolo", rank: "memorial", color: R },
  { md: "06-13", name: "Santo Antônio de Pádua, presbítero e doutor", rank: "memorial", color: W },
  { md: "06-21", name: "São Luís Gonzaga, religioso", rank: "memorial", color: W },
  { md: "06-24", name: "Natividade de São João Batista", rank: "solemnity", color: W },
  { md: "06-28", name: "Santo Irineu, bispo, mártir e doutor", rank: "memorial", color: R },
  { md: "06-29", name: "São Pedro e São Paulo, apóstolos", rank: "solemnity", color: R, note: BR_TRANSFER },
  { md: "07-03", name: "São Tomé, apóstolo", rank: "feast", color: R },
  { md: "07-11", name: "São Bento, abade", rank: "memorial", color: W },
  { md: "07-15", name: "São Boaventura, bispo e doutor", rank: "memorial", color: W },
  { md: "07-22", name: "Santa Maria Madalena", rank: "feast", color: W },
  { md: "07-25", name: "São Tiago, apóstolo", rank: "feast", color: R },
  { md: "07-26", name: "São Joaquim e Sant'Ana, pais de Nossa Senhora", rank: "memorial", color: W },
  { md: "07-29", name: "Santa Marta, Santa Maria e São Lázaro", rank: "memorial", color: W },
  { md: "07-31", name: "Santo Inácio de Loyola, presbítero", rank: "memorial", color: W },
  { md: "08-01", name: "Santo Afonso Maria de Ligório, bispo e doutor", rank: "memorial", color: W },
  { md: "08-04", name: "São João Maria Vianney, presbítero", rank: "memorial", color: W },
  { md: "08-06", name: "Transfiguração do Senhor", rank: "feast", color: W, lord: true },
  { md: "08-08", name: "São Domingos, presbítero", rank: "memorial", color: W },
  { md: "08-10", name: "São Lourenço, diácono e mártir", rank: "feast", color: R },
  { md: "08-11", name: "Santa Clara, virgem", rank: "memorial", color: W },
  { md: "08-14", name: "São Maximiliano Maria Kolbe, presbítero e mártir", rank: "memorial", color: R },
  { md: "08-15", name: "Assunção de Nossa Senhora", rank: "solemnity", color: W, note: BR_TRANSFER },
  { md: "08-20", name: "São Bernardo, abade e doutor", rank: "memorial", color: W },
  { md: "08-21", name: "São Pio X, papa", rank: "memorial", color: W },
  { md: "08-22", name: "Nossa Senhora Rainha", rank: "memorial", color: W },
  { md: "08-24", name: "São Bartolomeu, apóstolo", rank: "feast", color: R },
  { md: "08-27", name: "Santa Mônica", rank: "memorial", color: W },
  { md: "08-28", name: "Santo Agostinho, bispo e doutor", rank: "memorial", color: W },
  { md: "08-29", name: "Martírio de São João Batista", rank: "memorial", color: R },
  { md: "09-03", name: "São Gregório Magno, papa e doutor", rank: "memorial", color: W },
  { md: "09-08", name: "Natividade de Nossa Senhora", rank: "feast", color: W },
  { md: "09-13", name: "São João Crisóstomo, bispo e doutor", rank: "memorial", color: W },
  { md: "09-14", name: "Exaltação da Santa Cruz", rank: "feast", color: R, lord: true },
  { md: "09-15", name: "Nossa Senhora das Dores", rank: "memorial", color: W },
  { md: "09-16", name: "São Cornélio, papa, e São Cipriano, bispo, mártires", rank: "memorial", color: R },
  { md: "09-20", name: "Santo André Kim Taegon, São Paulo Chong Hasang e companheiros, mártires", rank: "memorial", color: R },
  { md: "09-21", name: "São Mateus, apóstolo e evangelista", rank: "feast", color: R },
  { md: "09-23", name: "São Pio de Pietrelcina, presbítero", rank: "memorial", color: W },
  { md: "09-27", name: "São Vicente de Paulo, presbítero", rank: "memorial", color: W },
  { md: "09-29", name: "São Miguel, São Gabriel e São Rafael, arcanjos", rank: "feast", color: W },
  { md: "09-30", name: "São Jerônimo, presbítero e doutor", rank: "memorial", color: W },
  { md: "10-01", name: "Santa Teresinha do Menino Jesus, virgem e doutora", rank: "memorial", color: W },
  { md: "10-02", name: "Santos Anjos da Guarda", rank: "memorial", color: W },
  { md: "10-04", name: "São Francisco de Assis", rank: "memorial", color: W },
  { md: "10-07", name: "Nossa Senhora do Rosário", rank: "memorial", color: W },
  { md: "10-12", name: "Nossa Senhora da Conceição Aparecida, Padroeira do Brasil", rank: "solemnity", color: W, region: "brasil" },
  { md: "10-15", name: "Santa Teresa de Jesus, virgem e doutora", rank: "memorial", color: W },
  { md: "10-17", name: "Santo Inácio de Antioquia, bispo e mártir", rank: "memorial", color: R },
  { md: "10-18", name: "São Lucas, evangelista", rank: "feast", color: R },
  { md: "10-28", name: "São Simão e São Judas, apóstolos", rank: "feast", color: R },
  { md: "11-01", name: "Todos os Santos", rank: "solemnity", color: W, note: BR_TRANSFER },
  { md: "11-02", name: "Comemoração de Todos os Fiéis Defuntos", rank: "solemnity", color: "roxo" },
  { md: "11-04", name: "São Carlos Borromeu, bispo", rank: "memorial", color: W },
  { md: "11-09", name: "Dedicação da Basílica do Latrão", rank: "feast", color: W, lord: true },
  { md: "11-10", name: "São Leão Magno, papa e doutor", rank: "memorial", color: W },
  { md: "11-11", name: "São Martinho de Tours, bispo", rank: "memorial", color: W },
  { md: "11-12", name: "São Josafá, bispo e mártir", rank: "memorial", color: R },
  { md: "11-17", name: "Santa Isabel da Hungria, religiosa", rank: "memorial", color: W },
  { md: "11-21", name: "Apresentação de Nossa Senhora", rank: "memorial", color: W },
  { md: "11-22", name: "Santa Cecília, virgem e mártir", rank: "memorial", color: R },
  { md: "11-24", name: "Santo André Dung-Lac, presbítero, e companheiros, mártires", rank: "memorial", color: R },
  { md: "11-30", name: "Santo André, apóstolo", rank: "feast", color: R },
  { md: "12-03", name: "São Francisco Xavier, presbítero", rank: "memorial", color: W },
  { md: "12-07", name: "Santo Ambrósio, bispo e doutor", rank: "memorial", color: W },
  { md: "12-08", name: "Imaculada Conceição de Nossa Senhora", rank: "solemnity", color: W },
  { md: "12-13", name: "Santa Luzia, virgem e mártir", rank: "memorial", color: R },
  { md: "12-14", name: "São João da Cruz, presbítero e doutor", rank: "memorial", color: W },
  { md: "12-25", name: "Natal do Senhor", rank: "solemnity", color: W, lord: true },
  { md: "12-26", name: "Santo Estêvão, primeiro mártir", rank: "feast", color: R },
  { md: "12-27", name: "São João, apóstolo e evangelista", rank: "feast", color: W },
  { md: "12-28", name: "Santos Inocentes, mártires", rank: "feast", color: R },
];

/* ───────────── Dia litúrgico ───────────── */

export interface Celebration {
  name: string;
  rank: Rank;
  color: LitColor;
  note?: string;
}

export interface LiturgicalDay {
  date: string;
  season: Season;
  /** Semana do tempo (Advento, Quaresma, Páscoa, Comum), quando aplicável. */
  week: number | null;
  /** Nome do dia no calendário temporal ("3º Domingo do Advento", "Terça-feira da 5ª Semana do Tempo Comum"). */
  temporal: string;
  /** Celebração que prevalece. */
  celebration: Celebration;
  /** Celebrações impedidas, exibidas como comemoração (memórias na Quaresma, por exemplo). */
  commemorations: Celebration[];
  color: LitColor;
  sundayCycle: "A" | "B" | "C";
  weekdayCycle: "I" | "II";
  /** Semana do Saltério da Liturgia das Horas (1–4), quando definida pela regra geral. */
  psalterWeek: number | null;
}

const WEEKDAY = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const ord = (n: number) => `${n}º`;

/** Ano litúrgico (identificado pelo ano civil em que termina) que contém a data. */
export const liturgicalYear = (date: string): number => {
  const y = Number(date.slice(0, 4));
  return date >= adventStart(y) ? y + 1 : y;
};

export function cycles(date: string): { sunday: "A" | "B" | "C"; weekday: "I" | "II" } {
  const y = liturgicalYear(date);
  return { sunday: (["C", "A", "B"] as const)[y % 3], weekday: y % 2 === 0 ? "II" : "I" };
}

interface Temporal {
  season: Season;
  week: number | null;
  name: string;
  /** Precedência na Tabela dos Dias Litúrgicos (menor = mais importante; 1,5 = solenidades do Senhor do próprio do tempo, que vencem o domingo). */
  precedence: number;
  color: LitColor;
  rank: Rank;
  psalterWeek: number | null;
  /** Celebração móvel do próprio do tempo, se houver (Sagrada Família, Pentecostes…). */
  movable?: Celebration & { precedence: number };
}

function temporal(date: string, region: Region): Temporal {
  const y = Number(date.slice(0, 4));
  const k = yearKeys(y, region);
  const w = dow(date);
  const isSunday = w === 0;
  const psalter = (n: number) => ((n - 1) % 4) + 1;

  // Advento (do ano civil corrente) até 24/dez.
  if (date >= k.adventStart && date < `${y}-12-25`) {
    const week = 1 + Math.floor(diffDays(date, k.adventStart) / 7);
    const late = date >= `${y}-12-17`;
    return {
      season: "advent",
      week,
      name: isSunday ? `${ord(week)} Domingo do Advento` : `${WEEKDAY[w]} da ${week}ª Semana do Advento`,
      precedence: isSunday ? 2 : late ? 9 : 13,
      color: isSunday && week === 3 ? "rosa" : "roxo",
      rank: isSunday ? "sunday" : "weekday",
      psalterWeek: psalter(week),
    };
  }
  // Tempo do Natal: 25/dez até o Batismo do Senhor.
  const christmasStart = date >= `${y}-12-25` ? `${y}-12-25` : `${y - 1}-12-25`;
  const bapt = date >= `${y}-12-25` ? baptism(y + 1, region) : k.baptism;
  if (date >= christmasStart && date <= bapt) {
    const cy = Number(christmasStart.slice(0, 4));
    const octaveEnd = `${cy + 1}-01-01`;
    const t: Temporal = {
      season: "christmas",
      week: null,
      name: date <= octaveEnd ? `${WEEKDAY[w]} da Oitava do Natal` : isSunday ? "Domingo do Tempo do Natal" : `${WEEKDAY[w]} do Tempo do Natal`,
      precedence: date <= octaveEnd ? 9 : isSunday ? 6 : 13,
      color: "branco",
      rank: isSunday ? "sunday" : "weekday",
      psalterWeek: null,
    };
    // Sagrada Família: domingo na oitava do Natal; se não houver, 30/dez.
    let holyFamily = `${cy}-12-30`;
    for (let d = `${cy}-12-26`; d <= `${cy}-12-31`; d = addDays(d, 1)) if (dow(d) === 0) holyFamily = d;
    const ep = epiphany(cy + 1, region);
    if (date === holyFamily) t.movable = { name: "Sagrada Família de Jesus, Maria e José", rank: "feast", color: "branco", precedence: 5 };
    else if (date === ep) t.movable = { name: "Epifania do Senhor", rank: "solemnity", color: "branco", precedence: 1.5 };
    else if (date === bapt) t.movable = { name: "Batismo do Senhor", rank: "feast", color: "branco", precedence: 5 };
    return t;
  }
  // Quaresma, Tríduo e Páscoa.
  if (date >= k.ashWednesday && date < k.easter) {
    const lent1 = addDays(k.ashWednesday, 4);
    const holyThursday = addDays(k.easter, -3);
    if (date >= holyThursday) {
      const names: Record<number, string> = { 4: "Quinta-feira Santa (à tarde, início do Tríduo Pascal)", 5: "Sexta-feira da Paixão do Senhor", 6: "Sábado Santo" };
      return { season: "triduum", week: null, name: names[w], precedence: 1, color: w === 5 ? "vermelho" : w === 4 ? "branco" : "roxo", rank: "weekday", psalterWeek: null };
    }
    if (date < lent1)
      return {
        season: "lent",
        week: null,
        name: date === k.ashWednesday ? "Quarta-feira de Cinzas" : `${WEEKDAY[w]} depois das Cinzas`,
        precedence: date === k.ashWednesday ? 2 : 9,
        color: "roxo",
        rank: "weekday",
        psalterWeek: 4,
      };
    const week = 1 + Math.floor(diffDays(date, lent1) / 7);
    if (week === 6)
      return {
        season: "lent",
        week,
        name: isSunday ? "Domingo de Ramos da Paixão do Senhor" : `${WEEKDAY[w]} da Semana Santa`,
        precedence: 2,
        color: isSunday ? "vermelho" : "roxo",
        rank: isSunday ? "sunday" : "weekday",
        psalterWeek: 2,
      };
    return {
      season: "lent",
      week,
      name: isSunday ? `${ord(week)} Domingo da Quaresma` : `${WEEKDAY[w]} da ${week}ª Semana da Quaresma`,
      precedence: isSunday ? 2 : 9,
      color: isSunday && week === 4 ? "rosa" : "roxo",
      rank: isSunday ? "sunday" : "weekday",
      psalterWeek: psalter(week),
    };
  }
  if (date >= k.easter && date <= k.pentecost) {
    const week = 1 + Math.floor(diffDays(date, k.easter) / 7);
    const octave = diffDays(date, k.easter) <= 7;
    const t: Temporal = {
      season: "easter",
      week,
      name:
        date === k.easter
          ? "Domingo da Páscoa da Ressurreição do Senhor"
          : octave && !isSunday
            ? `${WEEKDAY[w]} da Oitava da Páscoa`
            : isSunday
              ? `${ord(week)} Domingo da Páscoa`
              : `${WEEKDAY[w]} da ${week}ª Semana da Páscoa`,
      precedence: date === k.easter ? 1 : octave || isSunday ? 2 : 13,
      color: "branco",
      rank: date === k.easter ? "solemnity" : isSunday ? "sunday" : "weekday",
      psalterWeek: psalter(week),
    };
    if (diffDays(date, k.easter) === 7) t.name = "2º Domingo da Páscoa (da Divina Misericórdia)";
    if (date === k.ascension) t.movable = { name: "Ascensão do Senhor", rank: "solemnity", color: "branco", precedence: 1.5 };
    if (date === k.pentecost) {
      t.movable = { name: "Domingo de Pentecostes", rank: "solemnity", color: "vermelho", precedence: 1.5 };
      t.color = "vermelho";
    }
    return t;
  }
  // Tempo Comum (duas partes).
  const ordinaryColor: LitColor = "verde";
  // 1ª parte: o domingo do Batismo conta como 1º domingo. 2ª parte: conta-se para trás a partir
  // de Cristo Rei, que é sempre o 34º domingo.
  const week =
    date < k.ashWednesday
      ? 1 + Math.floor(diffDays(date, sundayOnOrBefore(k.baptism)) / 7)
      : 34 - diffDays(k.christKing, sundayOnOrBefore(date)) / 7;
  const t: Temporal = {
    season: "ordinary",
    week,
    name: isSunday ? `${ord(week)} Domingo do Tempo Comum` : `${WEEKDAY[w]} da ${week}ª Semana do Tempo Comum`,
    precedence: isSunday ? 6 : 13,
    color: ordinaryColor,
    rank: isSunday ? "sunday" : "weekday",
    psalterWeek: psalter(week),
  };
  const e = k.easter;
  const movables: [string, Celebration & { precedence: number }][] = [
    [addDays(e, 50), { name: "Bem-aventurada Virgem Maria, Mãe da Igreja", rank: "memorial", color: "branco", precedence: 10 }],
    [addDays(e, 56), { name: "Santíssima Trindade", rank: "solemnity", color: "branco", precedence: 3 }],
    [addDays(e, 60), { name: "Santíssimo Corpo e Sangue de Cristo", rank: "solemnity", color: "branco", precedence: 3 }],
    [addDays(e, 68), { name: "Sagrado Coração de Jesus", rank: "solemnity", color: "branco", precedence: 3 }],
    [addDays(e, 69), { name: "Imaculado Coração da Virgem Maria", rank: "memorial", color: "branco", precedence: 10 }],
    [k.christKing, { name: "Nosso Senhor Jesus Cristo, Rei do Universo", rank: "solemnity", color: "branco", precedence: 3 }],
  ];
  const mv = movables.find(([d]) => d === date);
  if (mv) t.movable = mv[1];
  return t;
}

const precedenceOf = (f: Fixed) => (f.rank === "solemnity" ? 3 : f.rank === "feast" ? (f.lord ? 5 : 7) : 10);

function fixedFor(md: string, region: Region): Fixed[] {
  return FIXED.filter((f) => f.md === md && (!f.region || f.region === region));
}

/**
 * Para onde vai uma solenidade impedida (Normas Universais, n. 60: o dia livre mais próximo).
 * - Impedida por outra solenidade móvel (ex.: Sagrado Coração × São João Batista em 2022): a
 *   véspera, se estiver livre; foi o que a Santa Sé indicou em 2022.
 * - Impedida pela Semana Santa, oitava da Páscoa ou domingo privilegiado: o primeiro dia livre
 *   seguinte (ex.: Anunciação em 2024 → segunda-feira depois do 2º Domingo da Páscoa).
 */
function transferTarget(src: string, region: Region): string {
  if (temporal(src, region).movable?.rank === "solemnity") {
    const eve = addDays(src, -1);
    if (!impededDay(eve, region)) return eve;
  }
  let target = addDays(src, 1);
  while (impededDay(target, region)) target = addDays(target, 1);
  return target;
}

/** Solenidades impedidas que caem neste dia por transferência. */
function transferredInto(date: string, region: Region): Fixed[] {
  const out: Fixed[] = [];
  // A origem pode estar até 16 dias antes (Semana Santa + oitava) ou no dia seguinte (antecipação).
  for (let delta = -16; delta <= 1; delta++) {
    if (delta === 0) continue;
    const src = addDays(date, delta);
    for (const f of fixedFor(src.slice(5), region)) {
      if (f.rank !== "solemnity" || f.md === "12-25" || f.md === "01-01" || f.md === "11-02") continue;
      if (!impeded(src, f, region)) continue;
      // São José na Semana Santa é antecipado para o sábado antes do Domingo de Ramos (tratado abaixo).
      if (f.md === "03-19" && josephInHolyWeek(Number(src.slice(0, 4)), region)) continue;
      if (transferTarget(src, region) === date) out.push(f);
    }
  }
  const y = Number(date.slice(0, 4));
  if (josephInHolyWeek(y, region) && date === addDays(yearKeys(y, region).palmSunday, -1)) out.push(fixedFor("03-19", region)[0]);
  return out;
}

function josephInHolyWeek(y: number, region: Region): boolean {
  const k = yearKeys(y, region);
  const joseph = `${y}-03-19`;
  return joseph >= k.palmSunday && joseph <= addDays(k.easter, 7);
}

const impeded = (date: string, f: Fixed, region: Region) => {
  const t = temporalWithMovable(date, region);
  if (t.precedence < precedenceOf(f)) return true;
  if (f.rank !== "solemnity") return false;
  // Solenidade fixa × solenidade móvel do Senhor no mesmo dia: a móvel fica, a fixa é transferida.
  return t.precedence <= 2 || t.movable?.rank === "solemnity";
};
const impededDay = (date: string, region: Region) => temporalWithMovable(date, region).precedence <= 2 || fixedFor(date.slice(5), region).some((f) => f.rank === "solemnity");

function temporalWithMovable(date: string, region: Region): Temporal {
  const t = temporal(date, region);
  if (t.movable && t.movable.precedence < t.precedence) return { ...t, precedence: t.movable.precedence };
  return t;
}

export function liturgicalDay(date: string, region: Region = "brasil"): LiturgicalDay {
  const t = temporal(date, region);
  const c = cycles(date);
  const candidates: (Celebration & { precedence: number })[] = [
    { name: t.name, rank: t.rank, color: t.color, precedence: t.precedence },
  ];
  if (t.movable) candidates.push(t.movable);
  const josephAnticipated = josephInHolyWeek(Number(date.slice(0, 4)), region);
  for (const f of fixedFor(date.slice(5), region)) {
    if (f.md === "03-19" && josephAnticipated) continue;
    if (f.rank === "solemnity" && impeded(date, f, region) && f.md !== "11-02") continue;
    candidates.push({ name: f.name, rank: f.rank, color: f.color, note: f.note, precedence: precedenceOf(f) });
  }
  for (const f of transferredInto(date, region))
    candidates.push({ name: `${f.name} (transferida)`, rank: f.rank, color: f.color, note: f.note, precedence: precedenceOf(f) });

  candidates.sort((a, b) => a.precedence - b.precedence);
  const winner = candidates[0];
  // Memórias em dias privilegiados (Quaresma, 17–24/dez, oitava do Natal) viram comemoração.
  const commemorations = candidates.slice(1).filter((x) => x.rank === "memorial" && (t.season === "lent" || t.precedence === 9));
  const { precedence: _p, ...celebration } = winner;
  void _p;
  return {
    date,
    season: t.season,
    week: t.week,
    temporal: t.name,
    celebration: celebration as Celebration,
    commemorations: commemorations.map(({ precedence: _q, ...x }) => (void _q, x as Celebration)),
    color: winner.rank === "memorial" || winner.rank === "feast" || winner.rank === "solemnity" ? winner.color : t.color,
    sundayCycle: c.sunday,
    weekdayCycle: c.weekday,
    psalterWeek: t.psalterWeek,
  };
}

/** Próximas solenidades e festas (para a página inicial e o calendário). */
export function upcomingCelebrations(from: string, days: number, region: Region = "brasil"): { date: string; c: Celebration }[] {
  const out: { date: string; c: Celebration }[] = [];
  for (let i = 0; i <= days; i++) {
    const d = addDays(from, i);
    const l = liturgicalDay(d, region);
    if (l.celebration.rank === "solemnity" || l.celebration.rank === "feast") out.push({ date: d, c: l.celebration });
  }
  return out;
}

export const todayLocal = () => toLocalDate(new Date());

/* ───────────── Mistérios do Rosário ───────────── */

export type MysterySet = "gozosos" | "luminosos" | "dolorosos" | "gloriosos";

export const MYSTERY_SET_LABEL: Record<MysterySet, string> = {
  gozosos: "Mistérios Gozosos",
  luminosos: "Mistérios Luminosos",
  dolorosos: "Mistérios Dolorosos",
  gloriosos: "Mistérios Gloriosos",
};

/** Títulos tradicionais e referências bíblicas (para leitura na Bíblia; o texto não é reproduzido). */
export const MYSTERIES: Record<MysterySet, { title: string; ref: string }[]> = {
  gozosos: [
    { title: "A Anunciação do Anjo a Nossa Senhora", ref: "Lc 1,26-38" },
    { title: "A Visitação de Nossa Senhora a Santa Isabel", ref: "Lc 1,39-56" },
    { title: "O Nascimento de Jesus em Belém", ref: "Lc 2,1-20" },
    { title: "A Apresentação do Menino Jesus no Templo", ref: "Lc 2,22-38" },
    { title: "A Perda e o Encontro do Menino Jesus no Templo", ref: "Lc 2,41-52" },
  ],
  luminosos: [
    { title: "O Batismo de Jesus no Jordão", ref: "Mt 3,13-17" },
    { title: "A Autorrevelação de Jesus nas Bodas de Caná", ref: "Jo 2,1-12" },
    { title: "O Anúncio do Reino de Deus e o convite à conversão", ref: "Mc 1,14-15" },
    { title: "A Transfiguração do Senhor", ref: "Lc 9,28-36" },
    { title: "A Instituição da Eucaristia", ref: "Lc 22,14-20" },
  ],
  dolorosos: [
    { title: "A Agonia de Jesus no Horto", ref: "Lc 22,39-46" },
    { title: "A Flagelação de Jesus", ref: "Jo 19,1" },
    { title: "A Coroação de Espinhos", ref: "Mt 27,27-31" },
    { title: "Jesus carregando a Cruz a caminho do Calvário", ref: "Jo 19,16-17; Lc 23,26-32" },
    { title: "A Crucifixão e Morte de Jesus", ref: "Lc 23,33-46; Jo 19,25-30" },
  ],
  gloriosos: [
    { title: "A Ressurreição de Jesus", ref: "Mt 28,1-10" },
    { title: "A Ascensão de Jesus ao Céu", ref: "At 1,6-11" },
    { title: "A Vinda do Espírito Santo", ref: "At 2,1-13" },
    { title: "A Assunção de Nossa Senhora ao Céu", ref: "Dogma definido por Pio XII (Munificentissimus Deus, 1950)" },
    { title: "A Coroação de Nossa Senhora como Rainha do Céu e da Terra", ref: "cf. Ap 12,1" },
  ],
};

/**
 * Distribuição semanal sugerida por São João Paulo II (Rosarium Virginis Mariae, 2002, n. 38):
 * segunda e sábado, gozosos; terça e sexta, dolorosos; quarta e domingo, gloriosos; quinta,
 * luminosos. O próprio documento lembra que é uma indicação, não uma obrigação.
 */
export function mysteriesFor(date: string): MysterySet {
  return (["gloriosos", "gozosos", "dolorosos", "gloriosos", "luminosos", "dolorosos", "gozosos"] as const)[dow(date)];
}
