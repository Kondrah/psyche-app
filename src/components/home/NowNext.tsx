import { Link, useNavigate } from "react-router-dom";
import { Clock, Play } from "lucide-react";
import { listBlocks } from "../../db/repositories/rule";
import { useQuery } from "../../hooks/useQuery";
import { nowAndNext, RULE_KIND_LABEL } from "../../lib/rule";
import { useStudyTimer } from "../../state/studyTimer";

/**
 * "Agora / Próximo": o Horário consagrado (regra de vida) trazido para o dia. Some quando não há
 * blocos planejados para hoje. Num bloco de estudo, ▶ inicia o cronômetro.
 */
export function NowNext({ date, now }: { date: string; now: Date }) {
  const navigate = useNavigate();
  const timer = useStudyTimer();
  const { data: blocks = [] } = useQuery(listBlocks, [], ["settings", "daily"]);
  const hm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const { now: cur, next } = nowAndNext(blocks, date, hm);
  if (!cur && !next) return null;
  return (
    <div className="now-next" aria-label="Horário consagrado de hoje">
      <Clock size={14} className="faint" aria-hidden />
      {cur && (
        <span>
          <span className="now-next-label">Agora</span> {cur.label || RULE_KIND_LABEL[cur.kind]} <span className="faint">até {cur.end}</span>
          {cur.kind === "study" && !timer.state && (
            <button
              className="icon-btn small"
              aria-label="Iniciar o cronômetro de estudo"
              title="Iniciar o cronômetro de estudo"
              onClick={() => {
                timer.start("pomodoro", { subjectId: null, topicId: null, plannedId: null, goal: cur.label });
                navigate("/estudos/cronometro");
              }}
            >
              <Play />
            </button>
          )}
        </span>
      )}
      {cur && next && <span className="faint" aria-hidden>·</span>}
      {next && (
        <span>
          <span className="now-next-label">{cur ? "Depois" : "Próximo"}</span> {next.start} {next.label || RULE_KIND_LABEL[next.kind]}
        </span>
      )}
      <span className="grow" />
      <Link to="/horario" className="faint small">
        Horário
      </Link>
    </div>
  );
}
