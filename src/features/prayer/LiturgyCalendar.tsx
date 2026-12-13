import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getLiturgyNote, getRegion, liturgyNoteDates, PrayerRegion, setLiturgyNote, setRegion } from "../../db/repositories/prayer";
import { useQuery } from "../../hooks/useQuery";
import { addDays, formatLongDate, parseLocalDate, today } from "../../lib/dates";
import { addMonths, daysInMonth, monthLabel } from "../../lib/finance";
import { liturgicalDay, RANK_LABEL, SEASON_LABEL } from "../../lib/liturgy";
import { useFeedback } from "../../state/feedback";
import { COLOR_LABEL } from "./PrayerPage";

const RANK_MARK = { solemnity: "S", feast: "F", memorial: "M", sunday: "", weekday: "" } as const;

/** Calendário litúrgico mensal, calculado localmente, com o detalhe do dia e as notas registradas. */
export function LiturgyCalendar() {
  const { fail, toast } = useFeedback();
  const t = today();
  const [month, setMonth] = useState(t.slice(0, 7));
  const [selected, setSelected] = useState(t);
  const { data: region = "brasil" } = useQuery(getRegion, [], ["prayer"]);
  const first = `${month}-01`;
  const last = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
  const { data: noted = new Set<string>() } = useQuery(() => liturgyNoteDates(first, last), [month], ["prayer"]);
  const { data: note } = useQuery(() => getLiturgyNote(selected), [selected], ["prayer"]);
  const [readings, setReadings] = useState("");
  const [notes, setNotes] = useState("");
  useEffect(() => {
    setReadings(note?.readings ?? "");
    setNotes(note?.notes ?? "");
  }, [note, selected]);

  // A grade começa no domingo, como nos calendários litúrgicos.
  const start = addDays(first, -parseLocalDate(first).getDay());
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i)).filter((d, i) => i < 35 || d.slice(0, 7) === month);
  const day = liturgicalDay(selected, region);

  return (
    <div className="lit-cal-layout">
      <section>
        <div className="period-bar">
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, -1))} aria-label="Mês anterior">
            <ChevronLeft />
          </button>
          <span className="period-label">{monthLabel(month)}</span>
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, 1))} aria-label="Próximo mês">
            <ChevronRight />
          </button>
          {month !== t.slice(0, 7) && (
            <button className="btn ghost small" onClick={() => (setMonth(t.slice(0, 7)), setSelected(t))}>
              Hoje
            </button>
          )}
          <span className="grow" />
          <div className="seg" title="Calendário aplicado">
            {(["brasil", "geral"] as PrayerRegion[]).map((r) => (
              <button key={r} className={region === r ? "on" : ""} onClick={() => setRegion(r).catch(fail)}>
                {r === "brasil" ? "Brasil" : "Romano Geral"}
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
            const l = liturgicalDay(d, region);
            const out = d.slice(0, 7) !== month;
            const show = l.celebration.rank !== "weekday";
            return (
              <button
                key={d}
                className={`lit-cell ${out ? "out" : ""} ${d === t ? "today" : ""} ${d === selected ? "sel" : ""} rank-${l.celebration.rank}`}
                onClick={() => setSelected(d)}
                title={l.celebration.name}
              >
                <span className="lit-cell-top">
                  <span className="mono">{Number(d.slice(8))}</span>
                  <span className={`lit-dot lit-${l.color}`} />
                  {RANK_MARK[l.celebration.rank] && <span className="lit-rank">{RANK_MARK[l.celebration.rank]}</span>}
                  {noted.has(d) && <span className="lit-noted" title="Há leituras ou notas registradas" />}
                </span>
                {show && <span className="lit-cell-name">{l.celebration.name}</span>}
              </button>
            );
          })}
        </div>
        <p className="muted small" style={{ marginTop: 10 }}>
          S solenidade · F festa · M memória obrigatória · a bolinha indica a cor litúrgica. Calculado localmente a partir das normas do Ano
          Litúrgico e do Calendário Romano Geral; memórias facultativas e calendários diocesanos não estão incluídos.
        </p>
      </section>

      <aside className="lit-detail">
        <div className="lit-kicker">{formatLongDate(parseLocalDate(selected))}</div>
        <h3 className="serif-title big">{day.celebration.name}</h3>
        <div className="lit-sub">
          {RANK_LABEL[day.celebration.rank]} · <span className={`lit-dot lit-${day.color}`} /> {COLOR_LABEL[day.color]}
        </div>
        <dl className="lit-facts">
          <dt>Tempo</dt>
          <dd>
            {SEASON_LABEL[day.season]}
            {day.week ? `, ${day.week}ª semana` : ""}
          </dd>
          {day.celebration.name !== day.temporal && (
            <>
              <dt>Dia</dt>
              <dd>{day.temporal}</dd>
            </>
          )}
          <dt>Leituras</dt>
          <dd>
            Ano {day.sundayCycle} (domingos) · Ano {day.weekdayCycle} (dias de semana)
          </dd>
          <dt>Saltério</dt>
          <dd>{day.psalterWeek ? `Semana ${["I", "II", "III", "IV"][day.psalterWeek - 1]}` : "próprio do tempo"}</dd>
          {day.commemorations.length > 0 && (
            <>
              <dt>Comemoração</dt>
              <dd>{day.commemorations.map((c) => c.name).join("; ")}</dd>
            </>
          )}
        </dl>
        {day.celebration.note && <p className="muted small">{day.celebration.note}</p>}
        <div className="field">
          <label>Leituras do dia (texto ou referências de uma fonte oficial)</label>
          <textarea className="textarea serif-text" value={readings} onChange={(e) => setReadings(e.target.value)} placeholder="Ex.: 1ª leitura, salmo, evangelho…" />
        </div>
        <div className="field">
          <label>Notas pessoais</label>
          <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <button
          className="btn small"
          disabled={readings === (note?.readings ?? "") && notes === (note?.notes ?? "")}
          onClick={() => setLiturgyNote(selected, readings, notes).then(() => toast("Salvo.", "ok"), fail)}
        >
          Salvar
        </button>
      </aside>
    </div>
  );
}
