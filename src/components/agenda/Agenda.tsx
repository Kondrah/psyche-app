import { Check, Flame, GraduationCap, Layers, Play, Wallet } from "lucide-react";
import { useStudyTimer } from "../../state/studyTimer";
import { useNavigate } from "react-router-dom";
import { AgendaEntry, AgendaSource, AGENDA_LABEL } from "../../db/repositories/agenda";
import { setRoutineDone } from "../../db/repositories/prayer";
import { formatShortDate, relativeDay, today } from "../../lib/dates";
import { useFeedback } from "../../state/feedback";

/** Tópicos de dados que alteram a agenda (para recarregar as consultas). */
export const AGENDA_TOPICS = ["study", "finance", "prayer", "tasks"] as const;

const ICON: Record<AgendaSource, typeof Flame> = {
  study: GraduationCap,
  review: Layers,
  finance: Wallet,
  prayer: Flame,
};

export function AgendaIcon({ source, size = 14 }: { source: AgendaSource; size?: number }) {
  const I = ICON[source];
  return <I size={size} aria-label={AGENDA_LABEL[source]} />;
}

/** Marca a rotina de oração da entrada como feita (ou desfaz), na própria área Orações. */
function RoutineCheck({ e }: { e: AgendaEntry }) {
  const { fail } = useFeedback();
  return (
    <button
      className={`task-check ${e.done ? "done" : ""}`}
      role="checkbox"
      aria-checked={e.done}
      aria-label={e.done ? "Desmarcar oração" : "Marcar oração como feita"}
      onClick={(ev) => {
        ev.stopPropagation();
        setRoutineDone(e.routineId!, e.date, !e.done).catch(fail);
      }}
    >
      {e.done && <Check />}
    </button>
  );
}

/** ▶ Inicia o cronômetro já ligado à sessão planejada (e marca-a como cumprida ao registrar). */
export function StartSession({ e }: { e: AgendaEntry }) {
  const timer = useStudyTimer();
  const navigate = useNavigate();
  if (!e.sessionId) return null;
  const busy = !!timer.state;
  return (
    <button
      className="icon-btn small agenda-play"
      title={busy ? "Já há um cronômetro em andamento" : "Começar esta sessão agora (cronômetro)"}
      aria-label="Começar sessão"
      disabled={busy}
      onClick={(ev) => {
        ev.stopPropagation();
        timer.start("pomodoro", { subjectId: e.subjectId ?? null, topicId: null, plannedId: e.sessionId!, goal: e.goal ?? "" });
        navigate("/estudos/cronometro");
      }}
    >
      <Play />
    </button>
  );
}

/** Linha de agenda (Hoje, Prazos, Início): ícone da área, quando, o quê e um atalho para a área. */
export function AgendaRow({ e, showDate }: { e: AgendaEntry; showDate?: boolean }) {
  const navigate = useNavigate();
  const t = today();
  const when = showDate ? (e.date === t ? "hoje" : e.overdue ? relativeDay(e.date, t) : formatShortDate(e.date)) : e.time ?? "";
  return (
    <div
      className={`agenda-row src-${e.source} ${e.done ? "done" : ""} ${e.overdue ? "overdue" : ""}`}
      onClick={() => navigate(e.route)}
      title={`Abrir em ${AGENDA_LABEL[e.source]}`}
    >
      {e.routineId ? (
        <RoutineCheck e={e} />
      ) : (
        <span className="agenda-ic">
          <AgendaIcon source={e.source} />
        </span>
      )}
      <span className="agenda-when">{when}</span>
      <span className="agenda-main">
        <span className="agenda-title">{e.title}</span>
        <span className="agenda-detail">{e.overdue ? `atrasado · ${e.detail}` : e.detail}</span>
      </span>
      <span className="agenda-src">
        <StartSession e={e} />
        {AGENDA_LABEL[e.source]}
      </span>
    </div>
  );
}

/** Cartão compacto para as colunas da Semana. */
export function AgendaCard({ e, compact }: { e: AgendaEntry; compact: boolean }) {
  const navigate = useNavigate();
  return (
    <div className={`week-card agenda-card src-${e.source} ${e.done ? "done" : ""}`} onClick={() => navigate(e.route)} title={`${AGENDA_LABEL[e.source]} · ${e.detail}`}>
      {e.routineId ? (
        <RoutineCheck e={e} />
      ) : (
        <span className="agenda-ic">
          <AgendaIcon source={e.source} size={13} />
        </span>
      )}
      <div className="wt-wrap" style={{ flex: 1, minWidth: 0 }}>
        <div className={`wt ${e.done ? "done" : ""}`}>
          {e.time && <span className="mono agenda-time">{e.time}</span>} {e.title}
        </div>
        {!compact && e.source === "finance" && <div className="notes">{e.detail}</div>}
      </div>
    </div>
  );
}
