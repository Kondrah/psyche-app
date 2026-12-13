import { useNavigate } from "react-router-dom";
import { BookOpen, Layers, Play } from "lucide-react";
import { dueCountBySubject, getStudyGoals, listSessions, minutesByDay, minutesBySubject, topicProgress } from "../../db/repositories/study";
import { useQuery } from "../../hooks/useQuery";
import { addDays, formatShortDate, relativeDay, startOfWeek, today } from "../../lib/dates";
import { formatMinutes } from "../../lib/timer";
import { useStudyTimer } from "../../state/studyTimer";
import { Empty } from "../../components/ui/States";
import { StatTile } from "../treasury/shared";
import { useStudy } from "./StudyPage";
import { Dot, useStudyRefs } from "./shared";

export function StudyDashboard() {
  const refs = useStudyRefs();
  const navigate = useNavigate();
  const { planSession, editSession, newSubject } = useStudy();
  const timer = useStudyTimer();
  const t = today();
  const ws = startOfWeek(t);
  const { data: byDay = new Map<string, number>() } = useQuery(() => minutesByDay(ws, addDays(ws, 6)), [ws], ["study"]);
  const { data: weekBySubject = new Map<string | null, number>() } = useQuery(() => minutesBySubject(ws, addDays(ws, 6)), [ws], ["study"]);
  const { data: progress = new Map() } = useQuery(topicProgress, [], ["study"]);
  const { data: due = new Map<string, number>() } = useQuery(() => dueCountBySubject(t), [t], ["study"]);
  const { data: next = [] } = useQuery(() => listSessions({ status: "planned", from: addDays(t, -7), limit: 8 }), [t], ["study", "tasks"]);
  const { data: recent = [] } = useQuery(() => listSessions({ status: "done", limit: 6 }), [], ["study"]);
  const { data: goals } = useQuery(getStudyGoals, [], ["study", "settings"]);

  if (!refs.loaded) return null;
  if (refs.subjects.length === 0) {
    return (
      <div className="mc-start">
        <div className="mc-start-title">Um gabinete de estudos, ainda sem livros abertos.</div>
        <p>Os números desta área nascem das suas sessões registradas. Para começar:</p>
        <ol>
          <li>
            <b>Crie uma matéria</b> e organize os conteúdos em módulos, unidades e tópicos.
          </li>
          <li>
            <b>Planeje sessões</b> na semana. Cada uma pode gerar uma tarefa em Hoje.
          </li>
          <li>
            <b>Estude com o cronômetro</b> (Pomodoro, regressivo ou livre): o tempo efetivo é registrado.
          </li>
          <li>
            <b>Crie cartões de revisão</b> para retomar o que precisa ser lembrado.
          </li>
        </ol>
        <div className="mc-start-actions">
          <button className="btn primary" onClick={newSubject}>
            <BookOpen /> Criar matéria
          </button>
        </div>
      </div>
    );
  }

  const todayMin = byDay.get(t) ?? 0;
  const weekMin = [...byDay.values()].reduce((a, b) => a + b, 0);
  const dueTotal = [...due.values()].reduce((a, b) => a + b, 0);
  const overdue = next.filter((s) => s.date < t);

  return (
    <>
      <div className="stats">
        <StatTile label="Hoje" value={formatMinutes(todayMin)} sub={goals?.dailyMinutes ? `meta: ${formatMinutes(goals.dailyMinutes)}` : "sem meta diária"} />
        <StatTile
          label="Esta semana"
          value={formatMinutes(weekMin)}
          sub={goals?.weeklyMinutes ? `${Math.round((weekMin / goals.weeklyMinutes) * 100)}% de ${formatMinutes(goals.weeklyMinutes)}` : "sem meta semanal"}
        />
        <StatTile label="Revisões pendentes" value={String(dueTotal)} sub={dueTotal ? "cartões para hoje" : "nada pendente"} />
        <StatTile label="Planejadas" value={String(next.filter((s) => s.date >= t).length)} sub={overdue.length ? `${overdue.length} ficaram para trás` : "próximas sessões"} />
      </div>

      <div className="mc-grid">
        <section className="mc-panel span-2">
          <header>
            <h3>Matérias em andamento</h3>
            <span className="muted small">conteúdos concluídos e tempo nesta semana</span>
          </header>
          <div className="subject-rows">
            {refs.subjects.map((s) => {
              const p = progress.get(s.id);
              const min = weekBySubject.get(s.id) ?? 0;
              const pct = p && p.total ? Math.round((p.done / p.total) * 100) : null;
              return (
                <button key={s.id} className="subject-row" onClick={() => navigate(`/estudos/materia/${s.id}`)}>
                  <Dot color={refs.subjectColor(s.id)} />
                  <span className="t">{s.name}</span>
                  <span className="progress" style={{ width: 120 }} title={pct != null ? `${pct}% dos tópicos` : "sem conteúdos"}>
                    <div style={{ width: `${pct ?? 0}%` }} />
                  </span>
                  <span className="muted small mono" style={{ width: 70 }}>
                    {p ? `${p.done}/${p.total}` : "—"}
                  </span>
                  <span className="mono small" style={{ width: 120, textAlign: "right" }}>
                    {formatMinutes(min)}
                    {s.weeklyGoalMinutes ? <span className="faint"> / {formatMinutes(s.weeklyGoalMinutes)}</span> : ""}
                  </span>
                  <span className="small muted" style={{ width: 70, textAlign: "right" }}>
                    {due.get(s.id) ? `${due.get(s.id)} rev.` : ""}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="mc-panel">
          <header>
            <h3>Próximas sessões</h3>
            <span className="grow" />
            <button className="btn ghost small" onClick={() => planSession()}>
              Planejar
            </button>
          </header>
          {next.length === 0 && <Empty inline>Nenhuma sessão planejada.</Empty>}
          {next.map((s) => (
            <div key={s.id} className={`ledger-row ${s.date < t ? "late" : ""}`}>
              <span className="d">{s.date === t ? "hoje" : formatShortDate(s.date)}</span>
              <button className="t link-plain" onClick={() => editSession(s.id)}>
                <Dot color={refs.subjectColor(s.subjectId)} /> {refs.subjectName(s.subjectId)}
                {s.topicId && <span className="muted"> · {refs.topicTitle(s.topicId)}</span>}
                {s.date < t && <span className="muted small"> ({relativeDay(s.date, t)})</span>}
              </button>
              <span className="muted small">{s.plannedMinutes ? formatMinutes(s.plannedMinutes) : ""}</span>
              <button
                className="icon-btn small"
                title="Começar agora no cronômetro"
                disabled={!!timer.state}
                onClick={() => {
                  timer.start("pomodoro", { subjectId: s.subjectId, topicId: s.topicId, plannedId: s.id, goal: s.goal });
                  navigate("/estudos/cronometro");
                }}
              >
                <Play />
              </button>
            </div>
          ))}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Sessões recentes</h3>
          </header>
          {recent.length === 0 && <Empty inline>Nenhuma sessão registrada ainda.</Empty>}
          {recent.map((s) => (
            <button key={s.id} className="ledger-row" onClick={() => editSession(s.id)}>
              <span className="d">{formatShortDate(s.date)}</span>
              <span className="t">
                <Dot color={refs.subjectColor(s.subjectId)} /> {refs.subjectName(s.subjectId)}
                {s.notes && <span className="muted small"> · {s.notes.slice(0, 60)}</span>}
              </span>
              <span className="mono small">{formatMinutes((s.durationSeconds ?? 0) / 60)}</span>
            </button>
          ))}
          {dueTotal > 0 && (
            <button className="btn small" style={{ marginTop: 12 }} onClick={() => navigate("/estudos/revisao")}>
              <Layers /> Revisar {dueTotal} {dueTotal === 1 ? "cartão" : "cartões"}
            </button>
          )}
        </section>
      </div>
    </>
  );
}
