/**
 * Livro do Ano Litúrgico: os números reais do ano por tempo, os propósitos cumpridos, as leituras
 * concluídas, os trechos do Florilégio guardados no ano e as páginas do Diário que o usuário
 * escolher. Só reúne o que já existe; a diagramação e o PDF ficam na tela de impressão.
 */
import { getDb } from "../client";
import { seasonPeriods, PeriodKey } from "../../lib/seasons";
import { listFlorilegium, Excerpt } from "./florilegium";
import { getPurposeReview, listPurposes, PeriodReport, Purpose, seasonReport } from "./seasons";
import { Region } from "../../lib/liturgy";

export interface YearBook {
  year: number;
  from: string;
  to: string;
  seasons: PeriodReport[];
  purposes: { period: PeriodKey; items: Purpose[]; review: string }[];
  readings: { title: string; author: string; finishedOn: string }[];
  florilegium: Excerpt[];
  journal: { id: string; title: string; content: string; createdAt: string }[];
}

export async function yearBook(year: number, region: Region = "brasil"): Promise<YearBook> {
  const periods = seasonPeriods(year, region);
  const from = periods[0].from;
  const to = periods[periods.length - 1].to;
  const db = getDb();
  const purposes = [];
  for (const p of periods) {
    const items = await listPurposes(year, p.key);
    const review = await getPurposeReview(year, p.key);
    if (items.length || review) purposes.push({ period: p.key, items, review });
  }
  const readings = await db.select<{ title: string; fields: string | null; finished_on: string }>(
    `SELECT i.title, m.fields, b.finished_on FROM reading_books b JOIN items i ON i.id = b.item_id LEFT JOIN kn_meta m ON m.item_id = b.item_id
     WHERE b.finished_on BETWEEN ? AND ? ORDER BY b.finished_on`,
    [from, to],
  );
  const inYear = (iso: string) => {
    const d = new Date(iso);
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return local >= from && local <= to;
  };
  const journal = await db.select<{ id: string; title: string; content: string; created_at: string }>(
    "SELECT id, title, content, created_at FROM items WHERE kind = 'prayer' AND subtype = 'journal' AND archived_at IS NULL ORDER BY created_at",
  );
  return {
    year,
    from,
    to,
    seasons: await seasonReport(year, region),
    purposes,
    readings: readings.map((r) => {
      let author = "";
      try {
        author = String(JSON.parse(r.fields ?? "{}").author ?? "");
      } catch {
        /* campos ilegíveis */
      }
      return { title: r.title, author, finishedOn: r.finished_on };
    }),
    florilegium: (await listFlorilegium()).filter((x) => inYear(x.createdAt)),
    journal: journal.filter((j) => inYear(j.created_at)).map((j) => ({ id: j.id, title: j.title, content: j.content, createdAt: j.created_at })),
  };
}
