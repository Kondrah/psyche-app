import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { FileText, Minimize2, Pause, Play, Square } from "lucide-react";
import { relatedTo } from "../../db/repositories/relations";
import { listTopics } from "../../db/repositories/study";
import { useQuery } from "../../hooks/useQuery";
import { focusElapsed, formatClock } from "../../lib/timer";
import { useStudyTimer, useTimerNow } from "../../state/studyTimer";
import { clockView } from "./TimerView";
import { useStudyRefs } from "./shared";

/**
 * Ambiente de foco: cobre a navegação e deixa só o essencial (relógio, matéria, objetivo,
 * próximo conteúdo e as notas relacionadas). Esc ou o botão de reduzir saem do modo.
 */
export function FocusOverlay() {
  const timer = useStudyTimer();
  const now = useTimerNow();
  const refs = useStudyRefs();
  const navigate = useNavigate();
  const s = timer.state;
  const { data: topics = [] } = useQuery(async () => (s?.subjectId ? listTopics(s.subjectId) : []), [s?.subjectId], ["study"]);
  const { data: related = [] } = useQuery(
    async () => (s?.subjectId ? (await relatedTo({ type: "subject", id: s.subjectId })).filter((r) => r.ref.type === "item") : []),
    [s?.subjectId],
    ["relations", "items"],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && timer.setFocusMode(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [timer]);

  if (!timer.focusMode || !s) return null;
  const v = clockView(s, now);
  const running = s.runningSince != null;
  const leaves = topics.filter((t) => !topics.some((c) => c.parentId === t.id));
  const nextTopic = leaves.find((t) => t.status !== "done" && t.id !== s.topicId);

  return (
    <div className="focus-overlay" role="dialog" aria-label="Modo foco">
      <button className="icon-btn focus-exit" onClick={() => timer.setFocusMode(false)} title="Sair do modo foco (Esc)">
        <Minimize2 />
      </button>
      <div className="focus-center">
        <div className="timer-subject">
          {s.taskId ? s.goal : refs.subjectName(s.subjectId)}
          {s.topicId && <span className="muted"> · {refs.topicTitle(s.topicId)}</span>}
        </div>
        <div className="timer-phase">
          {v.phase}
          {!running && " · pausado"}
        </div>
        <div className={`timer-clock xl ${s.phase === "break" ? "break" : ""}`}>{v.big}</div>
        {v.pct != null && (
          <div className="progress timer-progress">
            <div style={{ width: `${v.pct}%` }} />
          </div>
        )}
        {s.goal && <div className="focus-goal">{s.goal}</div>}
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
          <button className="btn" onClick={timer.finish}>
            <Square /> Encerrar
          </button>
        </div>
        <div className="muted small">estudo efetivo {formatClock(focusElapsed(s, now))}</div>
      </div>
      <aside className="focus-side">
        {nextTopic && (
          <>
            <div className="mini-head">Próxima etapa</div>
            <p>{nextTopic.title}</p>
          </>
        )}
        {related.length > 0 && (
          <>
            <div className="mini-head">Notas e materiais da matéria</div>
            {related.slice(0, 8).map((r) => (
              <button
                key={r.ref.id}
                className="ledger-row"
                onClick={() => {
                  timer.setFocusMode(false);
                  navigate(`/item/${r.ref.id}`);
                }}
              >
                <FileText size={13} />
                <span className="t">{r.title || "Sem título"}</span>
              </button>
            ))}
          </>
        )}
      </aside>
    </div>
  );
}
