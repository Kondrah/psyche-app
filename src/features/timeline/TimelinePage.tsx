import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { GitCommitVertical } from "lucide-react";
import { getBigExpense, setBigExpense, TIMELINE_AREA_LABEL, timelineBetween, TimelineArea, TimelineEvent } from "../../db/repositories/timeline";
import { getRegion } from "../../db/repositories/prayer";
import { useQuery } from "../../hooks/useQuery";
import { addDays, formatShortDate, formatWeekday, startOfWeek, today } from "../../lib/dates";
import { addMonths, monthLabel } from "../../lib/finance";
import { formatMoney } from "../../lib/money";
import { useFeedback } from "../../state/feedback";
import { useOpener } from "../../state/opener";
import { PageFrame } from "../../components/layout/PageFrame";
import { Empty } from "../../components/ui/States";
import { MoneyInput } from "../treasury/shared";

type Zoom = "week" | "month" | "year";
const AREAS = Object.keys(TIMELINE_AREA_LABEL) as TimelineArea[];

function range(zoom: Zoom, anchor: string): [string, string, string] {
  if (zoom === "week") {
    const s = startOfWeek(anchor);
    return [s, addDays(s, 6), `${formatShortDate(s)} a ${formatShortDate(addDays(s, 6))}`];
  }
  if (zoom === "month") {
    const m = anchor.slice(0, 7);
    return [`${m}-01`, addDays(`${addMonths(m, 1)}-01`, -1), monthLabel(m)];
  }
  const y = anchor.slice(0, 4);
  return [`${y}-01-01`, `${y}-12-31`, y];
}

const shift = (zoom: Zoom, anchor: string, dir: 1 | -1) =>
  zoom === "week" ? addDays(anchor, 7 * dir) : zoom === "month" ? `${addMonths(anchor.slice(0, 7), dir)}-01` : `${Number(anchor.slice(0, 4)) + dir}-01-01`;

/** Linha da vida: tudo por data, com zoom de semana, mês ou ano e filtros por área. */
export function TimelinePage() {
  const navigate = useNavigate();
  const { openEntity } = useOpener();
  const { fail } = useFeedback();
  const [zoom, setZoom] = useState<Zoom>("month");
  const [anchor, setAnchor] = useState(today());
  const [hidden, setHidden] = useState<Set<TimelineArea>>(new Set());
  const [from, to, label] = range(zoom, anchor);
  const { data: big = 30000, reload: reloadBig } = useQuery(getBigExpense, [], ["settings"]);
  const { data: events = [], loading } = useQuery(async () => timelineBetween(from, to, { bigExpense: big, region: await getRegion() }), [from, to, big], ["items", "finance", "study", "prayer", "knowledge"]);
  const shown = events.filter((e) => !hidden.has(e.area));

  const groups = new Map<string, TimelineEvent[]>();
  for (const e of shown) {
    const k = zoom === "year" ? e.date.slice(0, 7) : e.date;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const open = (e: TimelineEvent) => (e.ref ? openEntity(e.ref) : e.route ? navigate(e.route) : undefined);

  return (
    <PageFrame crumbs={[{ label: "Início", to: "/" }, { label: "Linha da vida", icon: <GitCommitVertical size={15} /> }]}>
      <div className="page">
        <div className="page-body timeline">
          <h1 className="page-title" style={{ marginTop: "var(--sp-10)" }}>
            Linha da vida
          </h1>
          <div className="toolbar" style={{ gap: 8, flexWrap: "wrap" }}>
            <button className="btn ghost small" onClick={() => setAnchor(shift(zoom, anchor, -1))} aria-label="Anterior">
              ←
            </button>
            <span className="serif-title">{label}</span>
            <button className="btn ghost small" onClick={() => setAnchor(shift(zoom, anchor, 1))} aria-label="Seguinte">
              →
            </button>
            <span className="grow" />
            <div className="seg" style={{ height: 30 }}>
              {(
                [
                  ["week", "Semana"],
                  ["month", "Mês"],
                  ["year", "Ano"],
                ] as const
              ).map(([z, l]) => (
                <button key={z} className={zoom === z ? "on" : ""} onClick={() => setZoom(z)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          <div className="timeline-filters" role="group" aria-label="Áreas">
            {AREAS.map((a) => (
              <button
                key={a}
                className={`chip ${hidden.has(a) ? "" : "on"} t-${a}`}
                aria-pressed={!hidden.has(a)}
                onClick={() => setHidden((h) => (h.has(a) ? new Set([...h].filter((x) => x !== a)) : new Set([...h, a])))}
              >
                {TIMELINE_AREA_LABEL[a]}
              </button>
            ))}
            {!hidden.has("money") && (
              <span className="muted small timeline-big">
                gastos a partir de{" "}
                <span style={{ display: "inline-block", width: 110 }}>
                  <MoneyInput value={big} onChange={() => undefined} onCommit={(v) => v && setBigExpense(v).then(reloadBig, fail)} />
                </span>
              </span>
            )}
          </div>

          {!loading && shown.length === 0 && (
            <Empty title="Nada registrado neste período." vignette={{ cover: "semana", at: [55, 40] }}>
              <p className="muted small">A linha da vida só mostra o que foi registrado: páginas, leituras, estudo, gastos, celebrações e intenções.</p>
            </Empty>
          )}
          <ol className="timeline-list">
            {[...groups].map(([k, list]) => (
              <li key={k} className="timeline-day">
                <div className="timeline-date">{zoom === "year" ? monthLabel(k) : `${formatWeekday(k, "short")}, ${formatShortDate(k)}`}</div>
                <ul>
                  {(zoom === "year" ? list.slice(0, 12) : list).map((e, i) => (
                    <li key={i} className={`timeline-ev t-${e.area}`}>
                      <button className="linklike" onClick={() => open(e)}>
                        {e.title}
                      </button>
                      {e.detail && <span className="muted small"> · {e.detail}</span>}
                      {zoom === "year" && <span className="faint small"> · {formatShortDate(e.date)}</span>}
                    </li>
                  ))}
                  {zoom === "year" && list.length > 12 && <li className="faint small">e mais {list.length - 12} neste mês</li>}
                </ul>
              </li>
            ))}
          </ol>
          {big && <span className="sr-only">Limite de gasto grande: {formatMoney(big)}</span>}
        </div>
      </div>
    </PageFrame>
  );
}
