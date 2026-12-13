import { useState } from "react";
import { getStudyGoals, minutesByDay, minutesBySubject, reviewsByDay, setStudyGoals, topicsDoneBetween } from "../../db/repositories/study";
import { useQuery } from "../../hooks/useQuery";
import { addDays, formatShortDate, startOfWeek, today } from "../../lib/dates";
import { formatMinutes } from "../../lib/timer";
import { useFeedback } from "../../state/feedback";
import { BarList, GroupedColumns } from "../../components/charts/Charts";
import { Empty } from "../../components/ui/States";
import { StatTile } from "../treasury/shared";
import { useStudyRefs } from "./shared";

const RANGES = [4, 8, 12] as const;

/**
 * Acompanhamento: tempo por semana e por matéria, constância, conteúdos concluídos, revisões e
 * metas. Tudo derivado das sessões registradas; não há pontuação nem comparação com outras pessoas.
 */
/** Rampa dourada em 4 degraus (o dia sem estudo fica na cor da superfície). */
const HEAT = [0.35, 0.55, 0.75, 1];

export function ProgressView() {
  const refs = useStudyRefs();
  const { fail, toast } = useFeedback();
  const [weeks, setWeeks] = useState<(typeof RANGES)[number]>(8);
  const t = today();
  const end = addDays(startOfWeek(t), 6);
  const from = addDays(startOfWeek(t), -7 * (weeks - 1));
  const { data: byDay = new Map<string, number>() } = useQuery(() => minutesByDay(from, end), [from, end], ["study"]);
  const { data: bySubject = new Map<string | null, number>() } = useQuery(() => minutesBySubject(from, end), [from, end], ["study"]);
  const { data: reviews = [] } = useQuery(() => reviewsByDay(from, end), [from, end], ["study"]);
  const { data: topicsDone = 0 } = useQuery(() => topicsDoneBetween(`${from}T00:00:00`, `${addDays(end, 1)}T03:00:00`), [from, end], ["study"]);
  const { data: goals } = useQuery(getStudyGoals, [], ["study", "settings"]);
  const [daily, setDaily] = useState<string | null>(null);
  const [weekly, setWeekly] = useState<string | null>(null);

  const weekStarts = Array.from({ length: weeks }, (_, i) => addDays(from, i * 7));
  const perWeek = weekStarts.map((ws) => Array.from({ length: 7 }, (_, i) => byDay.get(addDays(ws, i)) ?? 0).reduce((a, b) => a + b, 0));
  const total = perWeek.reduce((a, b) => a + b, 0);
  const daysStudied = [...byDay.entries()].filter(([d, m]) => m > 0 && d <= t).length;
  const revTotal = reviews.reduce((a, r) => a + r.total, 0);
  const revOk = reviews.reduce((a, r) => a + r.remembered, 0);
  const goalWeeks = goals?.weeklyMinutes ? perWeek.filter((m, i) => m >= goals.weeklyMinutes! && weekStarts[i] <= t).length : null;
  const max = Math.max(1, ...[...byDay.values()]);
  const last28 = Array.from({ length: 28 }, (_, i) => addDays(t, i - 27));

  const saveGoals = async () => {
    const parse = (v: string | null, current: number | null) => (v == null ? current : v.trim() ? Math.round(Number(v.replace(",", ".")) * 60) : null);
    try {
      await setStudyGoals({ dailyMinutes: parse(daily, goals?.dailyMinutes ?? null), weeklyMinutes: parse(weekly, goals?.weeklyMinutes ?? null) });
      setDaily(null);
      setWeekly(null);
      toast("Metas salvas.", "ok");
    } catch (e) {
      fail(e);
    }
  };

  return (
    <>
      <div className="period-bar">
        <span className="period-label" style={{ textAlign: "left" }}>
          {formatShortDate(from)} – {formatShortDate(end)}
        </span>
        <span className="grow" />
        <div className="seg">
          {RANGES.map((w) => (
            <button key={w} className={w === weeks ? "on" : ""} onClick={() => setWeeks(w)}>
              {w} semanas
            </button>
          ))}
        </div>
      </div>

      <div className="stats">
        <StatTile label="Tempo estudado" value={formatMinutes(total)} sub={`média ${formatMinutes(total / weeks)} por semana`} />
        <StatTile label="Fidelidade" value={`${daysStudied} ${daysStudied === 1 ? "dia" : "dias"}`} sub={`com estudo nas últimas ${weeks} semanas`} />
        <StatTile label="Conteúdos concluídos" value={String(topicsDone)} sub="tópicos marcados como concluídos" />
        <StatTile label="Revisões" value={String(revTotal)} sub={revTotal ? `${Math.round((revOk / revTotal) * 100)}% lembradas` : "nenhuma no período"} />
      </div>

      <div className="mc-grid">
        <section className="mc-panel span-2">
          <header>
            <h3>Tempo por semana</h3>
            {goalWeeks != null && (
              <span className="muted small">
                meta semanal de {formatMinutes(goals!.weeklyMinutes!)} atingida em {goalWeeks} de {weekStarts.filter((w) => w <= t).length} semanas
              </span>
            )}
          </header>
          {total === 0 ? (
            <Empty inline>Nenhuma sessão registrada no período.</Empty>
          ) : (
            <GroupedColumns
              height={200}
              series={[{ key: "min", label: "Tempo", color: "var(--viz-in)" }]}
              format={formatMinutes}
              formatAxis={formatMinutes}
              data={weekStarts.map((w, i) => ({ key: w, label: formatShortDate(w).replace(".", ""), values: [Math.round(perWeek[i])] }))}
            />
          )}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Distribuição por matéria</h3>
          </header>
          {bySubject.size === 0 ? (
            <Empty inline>Sem dados.</Empty>
          ) : (
            <div className="barlist-minutes">
              <BarList
                color="var(--viz-in)"
                format={formatMinutes}
                rows={[...bySubject.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .map(([sid, m]) => ({ key: sid ?? "none", label: refs.subjectName(sid), value: Math.round(m), note: total ? `${Math.round((m / total) * 100)}%` : undefined }))}
              />
            </div>
          )}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Últimos 28 dias</h3>
          </header>
          <div className="streak-grid" role="img" aria-label="Dias com estudo nos últimos 28 dias">
            {last28.map((d) => {
              const m = byDay.get(d) ?? 0;
              return (
                <span
                  key={d}
                  className={`streak-cell ${d === t ? "today" : ""}`}
                  title={`${formatShortDate(d)}: ${m ? formatMinutes(m) : "sem estudo"}`}
                  style={m ? { background: "var(--c-accent)", opacity: HEAT[Math.min(3, Math.floor((m / max) * 4))] } : undefined}
                />
              );
            })}
          </div>
          <p className="muted small">Cada quadrado é um dia; a intensidade acompanha o tempo estudado. Dias em branco não são falhas: são dias sem registro.</p>
        </section>

        <section className="mc-panel span-2">
          <header>
            <h3>Metas</h3>
            <span className="muted small">opcionais · servem de referência, não de cobrança</span>
          </header>
          <div className="field-row" style={{ maxWidth: 520, alignItems: "flex-end" }}>
            <div className="field">
              <label>Por dia (horas)</label>
              <input
                className="input mono"
                inputMode="decimal"
                placeholder="—"
                value={daily ?? (goals?.dailyMinutes ? String(goals.dailyMinutes / 60).replace(".", ",") : "")}
                onChange={(e) => setDaily(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Por semana (horas)</label>
              <input
                className="input mono"
                inputMode="decimal"
                placeholder="—"
                value={weekly ?? (goals?.weeklyMinutes ? String(goals.weeklyMinutes / 60).replace(".", ",") : "")}
                onChange={(e) => setWeekly(e.target.value)}
              />
            </div>
            <div className="field">
              <button className="btn" onClick={saveGoals} disabled={daily == null && weekly == null}>
                Salvar metas
              </button>
            </div>
          </div>
          <p className="muted small">Metas por matéria ficam na própria matéria (menu “…” → Editar).</p>
        </section>
      </div>
    </>
  );
}
