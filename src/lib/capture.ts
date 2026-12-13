/**
 * Captura em uma linha (relatório externo, ideia "A Triagem").
 *
 * A regra principal é **não adivinhar demais**: na dúvida, o texto vai para a caixa de entrada e
 * é triado depois. Só vira outra coisa quando há um sinal claro:
 *
 * | Escrito                         | Resultado                                  |
 * |---------------------------------|--------------------------------------------|
 * | `pagar luz sex`                 | tarefa para a próxima sexta                |
 * | `ligar pro João amanhã !`       | tarefa para amanhã, prioridade 1           |
 * | `café 12,50 #alimentação`       | gasto de R$ 12,50, categoria "alimentação" |
 * | `livro R$ 40`                   | gasto de R$ 40,00                          |
 * | `+ bolsa 300,00`                | receita de R$ 300,00                       |
 * | `? o que é tautologia`          | pergunta no Conhecimento                   |
 * | `intenção: pela saúde da avó`   | intenção de oração                         |
 * | `nota: ideia para o TCC`        | página em Anotações (folha solta)          |
 * | `t: revisar slides` / `g: …`    | prefixos explícitos: tarefa / gasto        |
 * | `dentista sex às 15h`           | tarefa para sexta, às 15:00                |
 * | `academia todo dia 18h`         | tarefa recorrente diária, às 18:00         |
 * | `ler capítulo @monografia`      | tarefa sem data no projeto "Monografia…"   |
 * | qualquer outra coisa            | caixa de entrada                           |
 *
 * Um número solto ("ler capítulo 3") **não** vira dinheiro: dinheiro exige "R$" ou centavos com
 * vírgula ("12,50").
 */
import { addDays } from "./dates";
import type { Recurrence } from "./recurrence";

export type CaptureKind = "task" | "expense" | "income" | "question" | "intention" | "note" | "inbox";

export interface Capture {
  kind: CaptureKind;
  /** Texto limpo (sem data, valor, tags e prefixos). */
  title: string;
  /** Texto original, preservado para a caixa de entrada e para desfazer. */
  raw: string;
  date: string | null;
  /** Centavos. */
  amount: number | null;
  tags: string[];
  priority: 0 | 1 | 2 | 3;
  /** HH:MM, quando a linha diz um horário ("às 15h", "18:30"). */
  time: string | null;
  recurrence: Recurrence | null;
  /** Começo do nome de um projeto ("@monografia"); quem grava resolve qual é. */
  project: string | null;
}

/** "15h", "15h30", "15:30", "9h" → "15:00", "15:30", "09:00". */
function parseTimeToken(token: string): string | null {
  const m = /^(\d{1,2})(?:h(\d{2})?|:(\d{2}))h?$/i.exec(token);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? m[3] ?? 0);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** Repetições escritas por extenso; devolvem também o dia da semana, quando dito ("toda segunda"). */
const RECURRENCE_PHRASES: [RegExp, Recurrence, number | null][] = [
  [/^todos? os dias$|^todo dia$|^diariamente$/i, "daily", null],
  [/^dias [uú]teis$/i, "weekdays", null],
  [/^toda semana$|^semanalmente$/i, "weekly", null],
  [/^todo m[eê]s$|^mensalmente$/i, "monthly", null],
  [/^tod[ao]s? (as |os )?dom(ingo)?s?$/i, "weekly", 0],
  [/^tod[ao]s? (as )?seg(unda)?s?(-feiras?)?$/i, "weekly", 1],
  [/^tod[ao]s? (as )?ter[cç]a?s?(-feiras?)?$/i, "weekly", 2],
  [/^tod[ao]s? (as )?qua(rta)?s?(-feiras?)?$/i, "weekly", 3],
  [/^tod[ao]s? (as )?qui(nta)?s?(-feiras?)?$/i, "weekly", 4],
  [/^tod[ao]s? (as )?sex(ta)?s?(-feiras?)?$/i, "weekly", 5],
  [/^tod[ao]s? (os )?s[aá]b(ado)?s?$/i, "weekly", 6],
];

const WEEKDAYS: [RegExp, number][] = [
  [/^dom(ingo)?$/, 0],
  [/^seg(unda(-feira)?)?$/, 1],
  [/^ter([cç]a(-feira)?)?$/, 2],
  [/^qua(rta(-feira)?)?$/, 3],
  [/^qui(nta(-feira)?)?$/, 4],
  [/^sex(ta(-feira)?)?$/, 5],
  [/^s[aá]b(ado)?$/, 6],
];

const PREFIXES: [RegExp, CaptureKind][] = [
  [/^(t|tarefa)\s*:\s*/i, "task"],
  [/^(g|gasto|despesa)\s*:\s*/i, "expense"],
  [/^(r|receita)\s*:\s*/i, "income"],
  [/^(n|nota)\s*:\s*/i, "note"],
  [/^(o|inten[cç][aã]o)\s*:\s*/i, "intention"],
  [/^(k|pergunta)\s*:\s*/i, "question"],
];

const weekdayOf = (date: string) => new Date(`${date}T12:00:00`).getDay();

/** Próxima ocorrência do dia da semana (hoje conta só se for o próprio dia? não: sempre à frente). */
function nextWeekday(ref: string, wd: number): string {
  let d = addDays(ref, 1);
  while (weekdayOf(d) !== wd) d = addDays(d, 1);
  return d;
}

/** Interpreta uma palavra (ou par) de data relativa a `ref`. */
function parseDateToken(token: string, ref: string): string | null {
  const t = token.toLowerCase().normalize("NFC");
  if (t === "hoje") return ref;
  if (t === "amanhã" || t === "amanha") return addDays(ref, 1);
  for (const [re, wd] of WEEKDAYS) if (re.test(t)) return nextWeekday(ref, wd);
  const dm = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(t);
  if (dm) {
    const [, d, m, y] = dm;
    let year = y ? Number(y.length === 2 ? `20${y}` : y) : Number(ref.slice(0, 4));
    const iso = (yy: number) => `${yy}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    if (!y && iso(year) < ref) year += 1; // "05/01" em novembro = janeiro do ano seguinte
    const out = iso(year);
    const check = new Date(`${out}T12:00:00`);
    if (Number.isNaN(check.getTime()) || check.getDate() !== Number(d)) return null;
    return out;
  }
  return null;
}

/** "12,50" → 1250; "R$ 40" → 4000; "1.234,56" → 123456. */
function parseMoneyToken(token: string, hasCurrency: boolean): number | null {
  const t = token.replace(/^r\$/i, "");
  if (/^\d{1,3}(\.\d{3})*,\d{2}$/.test(t) || /^\d+,\d{2}$/.test(t)) return Math.round(Number(t.replace(/\./g, "").replace(",", ".")) * 100);
  if (hasCurrency && /^\d+([.,]\d{1,2})?$/.test(t)) return Math.round(Number(t.replace(",", ".")) * 100);
  return null;
}

export function parseCapture(input: string, ref: string): Capture {
  const raw = input.trim();
  let text = raw;
  let forced: CaptureKind | null = null;

  for (const [re, kind] of PREFIXES)
    if (re.test(text)) {
      forced = kind;
      text = text.replace(re, "");
      break;
    }
  if (!forced && /^\?\s*/.test(text)) {
    forced = "question";
    text = text.replace(/^\?\s*/, "");
  }
  let income = false;
  if (!forced && /^\+\s*/.test(text)) {
    income = true;
    text = text.replace(/^\+\s*/, "");
  }

  const tags: string[] = [];
  let priority: Capture["priority"] = 0;
  let date: string | null = null;
  let amount: number | null = null;
  let time: string | null = null;
  let recurrence: Recurrence | null = null;
  let project: string | null = null;
  const kept: string[] = [];
  const words = text.split(/\s+/).filter(Boolean);

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    // "depois de amanhã" (três palavras)
    if (!date && /^depois$/i.test(w) && /^de$/i.test(words[i + 1] ?? "") && /^amanh[ãa]$/i.test(words[i + 2] ?? "")) {
      date = addDays(ref, 2);
      i += 2;
      continue;
    }
    // Repetição: tenta frases de duas, três e quatro palavras ("todo dia", "toda segunda-feira",
    // "todos os dias", "todas as segundas").
    if (!recurrence && forced !== "question" && forced !== "note" && /^(tod[oa]s?|dias|diariamente|semanalmente|mensalmente)$/i.test(w)) {
      let hit = false;
      for (const n of [4, 3, 2, 1]) {
        const phrase = words.slice(i, i + n).join(" ");
        const r = RECURRENCE_PHRASES.find(([re]) => re.test(phrase));
        if (r) {
          recurrence = r[1];
          if (r[2] !== null && !date) date = weekdayOf(ref) === r[2] ? ref : nextWeekday(ref, r[2]);
          i += n - 1;
          hit = true;
          break;
        }
      }
      if (hit) continue;
    }
    // Horário: "às 15h", "as 9h30", "18:00".
    if (!time && forced !== "question" && forced !== "note") {
      if (/^[àa]s$/i.test(w) && parseTimeToken(words[i + 1] ?? "")) {
        time = parseTimeToken(words[i + 1]);
        i += 1;
        continue;
      }
      const tm = parseTimeToken(w);
      // Sem "às", "1h" ou "2h" quase sempre é duração ("estudar 1h"): só vira horário com ":" ou a partir das 6h.
      if (tm && !/^\d{1,2}$/.test(w) && (w.includes(":") || Number(tm.slice(0, 2)) >= 6)) {
        time = tm;
        continue;
      }
    }
    if (!project && /^@[\p{L}\p{N}_-]{2,}$/u.test(w)) {
      project = w.slice(1);
      continue;
    }
    if (/^#[\p{L}\p{N}_-]+$/u.test(w)) {
      tags.push(w.slice(1).toLowerCase());
      continue;
    }
    if (/^!{1,3}$/.test(w)) {
      priority = w.length as 1 | 2 | 3;
      continue;
    }
    // "R$ 40" (separado) ou "R$40"
    if (/^r\$$/i.test(w) && amount === null) {
      const next = parseMoneyToken(words[i + 1] ?? "", true);
      if (next !== null) {
        amount = next;
        i += 1;
        continue;
      }
    }
    if (amount === null) {
      const m = parseMoneyToken(w, /^r\$/i.test(w));
      if (m !== null) {
        amount = m;
        continue;
      }
    }
    if (!date && forced !== "question" && forced !== "note") {
      const d = parseDateToken(w, ref);
      if (d) {
        date = d;
        continue;
      }
    }
    kept.push(w);
  }

  const title = kept.join(" ").trim();
  let kind: CaptureKind;
  if (forced) kind = forced === "expense" && income ? "income" : forced;
  else if (amount !== null) kind = income ? "income" : "expense";
  else if (date || time || recurrence || project) kind = "task";
  else kind = "inbox";

  // Gasto/receita sem valor não pode ser gravado: volta para a caixa de entrada.
  if ((kind === "expense" || kind === "income") && amount === null) kind = "inbox";
  // Sem texto além do valor/data: usa o original como título.
  // Repetir exige uma data de partida: "todo dia" começa hoje.
  if (kind === "task" && recurrence && !date) date = ref;
  // Horário sem data é para hoje.
  if (kind === "task" && time && !date) date = ref;
  return { kind, title: title || raw, raw, date, amount, tags, priority, time, recurrence, project };
}

export const CAPTURE_LABEL: Record<CaptureKind, string> = {
  task: "Tarefa",
  expense: "Gasto",
  income: "Receita",
  question: "Pergunta (Conhecimento)",
  intention: "Intenção de oração",
  note: "Anotação",
  inbox: "Caixa de entrada",
};
