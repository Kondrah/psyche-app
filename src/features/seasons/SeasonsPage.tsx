import { useState } from "react";
import { BookMarked, ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { seasonReport } from "../../db/repositories/seasons";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, today } from "../../lib/dates";
import { formatMoney } from "../../lib/money";
import { liturgicalYearOf, PERIOD_LABEL } from "../../lib/seasons";
import { PageFrame } from "../../components/layout/PageFrame";
import { Purposes } from "./Purposes";
import { ConstancyMap } from "./ConstancyMap";
import { getRegion } from "../../db/repositories/prayer";
import { seasonPeriods, PeriodKey } from "../../lib/seasons";

const hours = (m: number) => (m ? (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`) : "—");

/**
 * O ano litúrgico como segundo relógio (relatório externo, ideia 4): estudo, gastos, oração e
 * escrita agrupados por Advento, Natal, Quaresma, Páscoa e Tempo Comum.
 */
export function SeasonsPage() {
  const t = today();
  const [year, setYear] = useState(liturgicalYearOf(t));
  const { data: rows = [] } = useQuery(() => seasonReport(year), [year], ["study", "finance", "prayer", "items"]);
  const current = (from: string, to: string) => t >= from && t <= to;
  const [picked, setPicked] = useState<PeriodKey | null>(null);
  const periods = seasonPeriods(year);
  const { data: region = "brasil" } = useQuery(getRegion, [], ["settings"]);
  const selected = periods.find((p) => p.key === picked) ?? periods.find((p) => current(p.from, p.to)) ?? periods[0];

  return (
    <PageFrame crumbs={[{ label: "Início", to: "/" }, { label: "O ano litúrgico" }]}>
      <div className="page">
        <div className="page-body wide">
          <h1 className="page-title" style={{ marginTop: "var(--sp-10)" }}>
            O ano litúrgico
          </h1>
          <p className="serif-text muted" style={{ maxWidth: 680 }}>
            O mesmo ano, contado por outro relógio: do 1º Domingo do Advento ao sábado antes do Advento seguinte. Os números vêm só dos seus registros; tempos em branco
            são tempos sem registro, não tempos perdidos.
          </p>
          <div className="toolbar" style={{ margin: "16px 0" }}>
            <button className="icon-btn" aria-label="Ano anterior" onClick={() => (setYear(year - 1), setPicked(null))}>
              <ChevronLeft />
            </button>
            <span className="serif-title">
              Ano litúrgico {year - 1}–{year}
            </span>
            <button className="icon-btn" aria-label="Ano seguinte" onClick={() => (setYear(year + 1), setPicked(null))} disabled={year >= liturgicalYearOf(t)}>
              <ChevronRight />
            </button>
            <span className="grow" />
            <Link className="btn small" to={`/ano-liturgico/livro/${year}`}>
              <BookMarked /> Livro do ano
            </Link>
          </div>
          <table className="ledger seasons-table">
            <thead>
              <tr>
                <th scope="col">Tempo</th>
                <th scope="col">Período</th>
                <th scope="col">Estudo</th>
                <th scope="col">Gastos</th>
                <th scope="col">Dias com oração</th>
                <th scope="col">Páginas escritas</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={`${current(r.from, r.to) ? "on" : ""} ${selected.key === r.key ? "picked" : ""}`} aria-current={current(r.from, r.to) ? "date" : undefined}>
                  <th scope="row" className={`season-name s-${r.key}`}>
                    <button className="link-plain" onClick={() => setPicked(r.key)} title="Ver os propósitos deste tempo">
                      {PERIOD_LABEL[r.key]}
                    </button>
                  </th>
                  <td className="mono">
                    {formatShortDate(r.from)} – {formatShortDate(r.to)} <span className="faint">({r.days} d)</span>
                  </td>
                  <td className="mono">{hours(r.studyMinutes)}</td>
                  <td className="mono">{r.spent ? formatMoney(r.spent) : "—"}</td>
                  <td className="mono">{r.prayerDays ? `${r.prayerDays} de ${r.days}` : "—"}</td>
                  <td className="mono">{r.pagesWritten || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ConstancyMap from={periods[0].from} to={periods[periods.length - 1].to} region={region} />
          <Purposes year={year} period={selected} />
        </div>
      </div>
    </PageFrame>
  );
}
