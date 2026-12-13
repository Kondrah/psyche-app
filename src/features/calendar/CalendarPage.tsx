import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarPlus, ChevronLeft, ChevronRight, Hourglass, Repeat } from "lucide-react";
import { areaByKey } from "../../config/areas";
import {
  CALENDAR_LABEL,
  CALENDAR_SOURCES,
  calendarBetween,
  CalendarEntry,
  CalendarSource,
  DEFAULT_CALENDAR_SOURCES,
  Mark,
} from "../../db/repositories/calendar";
import { getSetting, setSetting } from "../../db/repositories/settings";
import { useQuery } from "../../hooks/useQuery";
import { monthGrid } from "../../lib/calendar";
import { addDays, formatLongDate, formatShortDate, parseLocalDate, relativeDay, today } from "../../lib/dates";
import { addMonths, monthLabel } from "../../lib/finance";
import { useOpener } from "../../state/opener";
import { PageFrame } from "../../components/layout/PageFrame";
import { AreaHeader } from "../../components/page/AreaHeader";
import { AreaIcon } from "../../components/ui/Icon";
import { Empty } from "../../components/ui/States";
import { MarkDialog } from "./MarkDialog";

const TOPICS = ["calendar", "deadlines", "finance", "tasks"] as const;
const SOURCES_KEY = "calendar.sources";
const MAX_IN_CELL = 3;
const NEXT_DAYS = 30;

const tone = (e: CalendarEntry) => (e.mark ? `c-${e.mark.color}` : `src-${e.source}`);

/** Calendário do mês: as datas que o usuário marca e as obrigações das outras áreas. */
export function CalendarPage() {
  const area = areaByKey("calendario")!;
  const navigate = useNavigate();
  const { openEntity, newDeadline } = useOpener();
  const t = today();
  const [month, setMonth] = useState(t.slice(0, 7));
  const [selected, setSelected] = useState(t);
  const [dialog, setDialog] = useState<{ mark?: Mark; date: string } | null>(null);
  const [sources, setSources] = useState<CalendarSource[]>(DEFAULT_CALENDAR_SOURCES);
  useEffect(() => {
    getSetting<CalendarSource[]>(SOURCES_KEY, DEFAULT_CALENDAR_SOURCES).then((v) => setSources(v.filter((x) => CALENDAR_SOURCES.includes(x))), () => undefined);
  }, []);
  const toggle = (s: CalendarSource) => {
    const next = sources.includes(s) ? sources.filter((x) => x !== s) : [...sources, s];
    setSources(next);
    setSetting(SOURCES_KEY, next).catch(() => undefined);
  };

  const cells = monthGrid(month);
  const { data: entries = [] } = useQuery(() => calendarBetween(cells[0], cells[cells.length - 1], sources, t), [month, sources.join(), t], [...TOPICS]);
  const { data: ahead = [] } = useQuery(() => calendarBetween(addDays(t, 1), addDays(t, NEXT_DAYS), sources, t), [sources.join(), t], [...TOPICS]);
  const byDay = new Map<string, CalendarEntry[]>();
  for (const e of entries) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const ofDay = byDay.get(selected) ?? [];
  const next = ahead.filter((e) => !e.done).slice(0, 8);

  const goMonth = (n: number) => {
    const m = addMonths(month, n);
    setMonth(m);
    setSelected(m === t.slice(0, 7) ? t : `${m}-01`);
  };
  const pick = (d: string) => {
    setSelected(d);
    if (d.slice(0, 7) !== month) setMonth(d.slice(0, 7));
  };
  const open = (e: CalendarEntry) => {
    if (e.mark) setDialog({ mark: e.mark, date: e.mark.date });
    else if (e.ref) openEntity(e.ref);
    else if (e.route) navigate(e.route);
  };

  const row = (e: CalendarEntry, showDate = false) => (
    <button key={e.key} className={`cal-row ${e.done ? "done" : ""} ${e.overdue ? "overdue" : ""}`} onClick={() => open(e)}>
      <span className={`cal-dot ${tone(e)}`} aria-hidden />
      <span className="cal-row-main">
        <span className="cal-row-title">
          {e.title} {e.mark?.yearly && <Repeat size={11} aria-label="Todo ano" />}
        </span>
        <span className="cal-row-detail">
          {[showDate && `${formatShortDate(e.date)} (${relativeDay(e.date, t)})`, e.time, e.detail || "data marcada"].filter(Boolean).join(" · ")}
        </span>
        {!showDate && e.mark?.notes && <span className="cal-row-notes">{e.mark.notes}</span>}
      </span>
    </button>
  );

  return (
    <PageFrame
      crumbs={[{ label: area.label, icon: <AreaIcon name={area.icon} size={15} /> }]}
      actions={
        <button className="btn small primary" onClick={() => setDialog({ date: selected })}>
          <CalendarPlus /> Marcar data
        </button>
      }
    >
      <div className="page">
        <AreaHeader area={area} strip wide>
          <div className="lit-cal-layout">
            <section>
              <div className="period-bar">
                <button className="icon-btn" onClick={() => goMonth(-1)} aria-label="Mês anterior">
                  <ChevronLeft />
                </button>
                <span className="period-label">{monthLabel(month)}</span>
                <button className="icon-btn" onClick={() => goMonth(1)} aria-label="Próximo mês">
                  <ChevronRight />
                </button>
                {(month !== t.slice(0, 7) || selected !== t) && (
                  <button className="btn ghost small" onClick={() => pick(t)}>
                    Hoje
                  </button>
                )}
                <span className="grow" />
                <div className="agenda-filters" role="group" aria-label="Mostrar no calendário">
                  {CALENDAR_SOURCES.map((s) => (
                    <button key={s} className={`agenda-chip ${sources.includes(s) ? "on" : ""}`} aria-pressed={sources.includes(s)} onClick={() => toggle(s)}>
                      <span className={`cal-dot ${s === "mark" ? "c-gold" : `src-${s}`}`} aria-hidden /> {CALENDAR_LABEL[s]}
                    </button>
                  ))}
                </div>
              </div>
              <div className="lit-cal">
                {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((w) => (
                  <div key={w} className="lit-cal-head">
                    {w}
                  </div>
                ))}
                {cells.map((d) => {
                  const list = byDay.get(d) ?? [];
                  const shown = list.length > MAX_IN_CELL ? list.slice(0, MAX_IN_CELL - 1) : list;
                  return (
                    <button
                      key={d}
                      className={`lit-cell cal-cell ${d.slice(0, 7) !== month ? "out" : ""} ${d === t ? "today" : ""} ${d === selected ? "sel" : ""}`}
                      aria-pressed={d === selected}
                      aria-label={`${formatLongDate(parseLocalDate(d))}${list.length ? `: ${list.map((e) => e.title).join(", ")}` : ""}`}
                      title="Clique duplo: marcar data"
                      onClick={() => pick(d)}
                      onDoubleClick={() => setDialog({ date: d })}
                    >
                      <span className="lit-cell-top">
                        <span className="mono">{Number(d.slice(8))}</span>
                      </span>
                      {shown.map((e) => (
                        <span key={e.key} className={`cal-ev ${tone(e)} ${e.done ? "done" : ""} ${e.overdue ? "overdue" : ""}`}>
                          {e.title}
                        </span>
                      ))}
                      {list.length > shown.length && <span className="cal-more">mais {list.length - shown.length}</span>}
                    </button>
                  );
                })}
              </div>
            </section>

            <aside className="lit-detail">
              <div className="lit-kicker">{relativeDay(selected, t)}</div>
              <h3 className="serif-title big">{formatLongDate(parseLocalDate(selected))}</h3>
              {ofDay.length === 0 ? <Empty inline>Nada marcado neste dia.</Empty> : ofDay.map((e) => row(e))}
              <div className="toolbar" style={{ marginTop: 12 }}>
                <button className="btn small" onClick={() => setDialog({ date: selected })}>
                  <CalendarPlus /> Marcar data
                </button>
                <button className="btn ghost small" onClick={() => newDeadline({ dueAt: `${selected}T18:00` })}>
                  <Hourglass /> Novo prazo
                </button>
              </div>
              <div className="section-sub">Próximos {NEXT_DAYS} dias</div>
              {next.length === 0 ? <Empty inline>Nada à frente.</Empty> : next.map((e) => row(e, true))}
            </aside>
          </div>
        </AreaHeader>
      </div>
      {dialog && (
        <MarkDialog
          mark={dialog.mark}
          date={dialog.date}
          onClose={() => setDialog(null)}
          onSaved={(d) => {
            setDialog(null);
            if (!dialog.mark) pick(d);
          }}
        />
      )}
    </PageFrame>
  );
}
