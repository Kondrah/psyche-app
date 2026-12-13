import { useState } from "react";
import { Maximize2, Pause, Play, SkipForward, Square, X } from "lucide-react";
import { listSessions } from "../../db/repositories/study";
import { useQuery } from "../../hooks/useQuery";
import { today } from "../../lib/dates";
import { focusElapsed, formatClock, formatMinutes, phaseElapsed, phaseTarget, TimerMode, TimerState } from "../../lib/timer";
import { useFeedback } from "../../state/feedback";
import { useStudyTimer, useTimerNow } from "../../state/studyTimer";
import { useStudy } from "./StudyPage";
import { Dot, topicOptions, useStudyRefs } from "./shared";

const MODE_LABEL: Record<TimerMode, string> = { pomodoro: "Pomodoro", countdown: "Regressivo", free: "Livre" };
const MODE_HELP: Record<TimerMode, string> = {
  pomodoro: "Blocos de foco com intervalos curtos e, a cada ciclo completo, um intervalo longo. Só o foco conta como estudo.",
  countdown: "Uma duração fixa. Ao terminar, o cronômetro para e avisa.",
  free: "Cronômetro crescente, sem alvo. Encerre quando quiser.",
};

/** O que o relógio grande mostra: tempo restante da fase, ou decorrido no modo livre. */
export function clockView(s: TimerState, now: number) {
  const target = phaseTarget(s);
  const elapsed = phaseElapsed(s, now);
  return {
    big: target != null ? formatClock(Math.max(0, target - elapsed)) : formatClock(elapsed),
    pct: target ? Math.min(100, (elapsed / target) * 100) : null,
    phase: s.mode === "pomodoro" ? (s.phase === "focus" ? `Foco · ciclo ${s.cycle}` : "Intervalo") : s.mode === "countdown" ? "Sessão" : "Tempo decorrido",
  };
}

export function TimerView() {
  const refs = useStudyRefs();
  const timer = useStudyTimer();
  const now = useTimerNow();
  const { confirm } = useFeedback();
  const { editSession } = useStudy();
  const [mode, setMode] = useState<TimerMode>("pomodoro");
  const [subjectId, setSubjectId] = useState<string>("");
  const [topicId, setTopicId] = useState<string | null>(null);
  const [goal, setGoal] = useState("");
  const cfg = timer.config;
  const { data: todays = [] } = useQuery(() => listSessions({ from: today(), to: today(), status: "done" }), [], ["study"]);
  const sid = subjectId || refs.subjects[0]?.id || "";

  if (!timer.state) {
    const num = (k: keyof typeof cfg, label: string, min = 1, max = 240) => (
      <div className="field">
        <label>{label}</label>
        <input
          className="input mono"
          type="number"
          min={min}
          max={max}
          value={cfg[k]}
          onChange={(e) => timer.setConfig({ ...cfg, [k]: Math.max(min, Math.min(max, Number(e.target.value) || min)) })}
        />
      </div>
    );
    return (
      <div className="timer-setup">
        <div className="seg wide" style={{ marginBottom: 8 }}>
          {(Object.keys(MODE_LABEL) as TimerMode[]).map((m) => (
            <button key={m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
        <p className="kind-help" style={{ marginTop: 0 }}>
          {MODE_HELP[mode]}
        </p>
        <div className="field-row">
          <div className="field">
            <label>Matéria</label>
            <select
              className="select"
              value={sid}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setTopicId(null);
              }}
            >
              <option value="">Sem matéria</option>
              {refs.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Conteúdo</label>
            <select className="select" value={topicId ?? ""} onChange={(e) => setTopicId(e.target.value || null)} disabled={!sid}>
              <option value="">Geral</option>
              {topicOptions(refs.topicsOf(sid || null)).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label>Objetivo desta sessão</label>
          <input className="input" value={goal} placeholder="Ex.: ler o capítulo 3 e fazer o resumo" onChange={(e) => setGoal(e.target.value)} />
        </div>
        {mode === "pomodoro" && (
          <div className="field-row">
            {num("focusMinutes", "Foco (min)", 5, 180)}
            {num("breakMinutes", "Intervalo (min)", 1, 60)}
            {num("longBreakMinutes", "Intervalo longo (min)", 1, 90)}
            {num("cyclesBeforeLong", "Ciclos até o longo", 2, 12)}
          </div>
        )}
        {mode === "countdown" && <div className="field-row">{num("countdownMinutes", "Duração (min)", 5, 480)}</div>}
        <button className="btn primary" onClick={() => timer.start(mode, { subjectId: sid || null, topicId, plannedId: null, goal })}>
          <Play /> Começar
        </button>
        {todays.length > 0 && (
          <>
            <div className="mini-head" style={{ marginTop: 28 }}>
              Hoje · {formatMinutes(todays.reduce((a, s) => a + (s.durationSeconds ?? 0) / 60, 0))}
            </div>
            {todays.map((s) => (
              <button key={s.id} className="ledger-row" onClick={() => editSession(s.id)}>
                <span className="d">{s.startedAt ? new Date(s.startedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : ""}</span>
                <span className="t">
                  <Dot color={refs.subjectColor(s.subjectId)} /> {s.taskId ? s.goal : refs.subjectName(s.subjectId)}
                  {s.topicId && <span className="muted"> · {refs.topicTitle(s.topicId)}</span>}
                </span>
                <span className="mono small">{formatMinutes((s.durationSeconds ?? 0) / 60)}</span>
              </button>
            ))}
          </>
        )}
      </div>
    );
  }

  const s = timer.state;
  const v = clockView(s, now);
  const running = s.runningSince != null;
  return (
    <div className="timer-live">
      <div className="timer-subject">
        <Dot color={refs.subjectColor(s.subjectId)} />
        <select
          className="select compact bare-select"
          value={s.subjectId ?? ""}
          onChange={(e) => timer.update({ subjectId: e.target.value || null, topicId: null })}
          aria-label="Matéria da sessão"
        >
          <option value="">Sem matéria</option>
          {refs.subjects.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        {s.topicId && <span className="muted">· {refs.topicTitle(s.topicId)}</span>}
      </div>
      <div className="timer-phase">
        {MODE_LABEL[s.mode]} · {v.phase}
        {!running && " · pausado"}
      </div>
      <div className={`timer-clock ${s.phase === "break" ? "break" : ""}`}>{v.big}</div>
      {v.pct != null && (
        <div className="progress timer-progress">
          <div style={{ width: `${v.pct}%` }} />
        </div>
      )}
      <div className="muted small">Estudo efetivo nesta sessão: {formatClock(focusElapsed(s, now))}</div>
      <input className="input bare timer-goal" value={s.goal} placeholder="Objetivo da sessão (opcional)" onChange={(e) => timer.update({ goal: e.target.value })} />
      <div className="timer-controls">
        {running ? (
          <button className="btn" onClick={timer.pause}>
            <Pause /> Pausar
          </button>
        ) : (
          <button className="btn primary" onClick={timer.resume}>
            <Play /> Retomar
          </button>
        )}
        {s.mode === "pomodoro" && (
          <button className="btn ghost" onClick={timer.skipPhase} title="Ir para a próxima fase">
            <SkipForward /> {s.phase === "focus" ? "Intervalo" : "Voltar ao foco"}
          </button>
        )}
        <button className="btn" onClick={timer.finish}>
          <Square /> Encerrar e registrar
        </button>
        <button className="btn ghost" onClick={() => timer.setFocusMode(true)}>
          <Maximize2 /> Modo foco
        </button>
        <button
          className="btn ghost"
          onClick={async () => {
            if (await confirm({ title: "Descartar esta sessão?", body: "O tempo não será registrado.", confirmLabel: "Descartar", danger: true })) timer.discard();
          }}
        >
          <X /> Descartar
        </button>
      </div>
      <p className="muted small" style={{ marginTop: 24, maxWidth: 520, textAlign: "center" }}>
        O tempo é calculado pelo relógio do sistema: continua correto com a janela em segundo plano, ao trocar de área ou ao fechar e reabrir o
        Psyché.
      </p>
    </div>
  );
}
