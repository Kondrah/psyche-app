import { createContext, ReactNode, useContext, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { CalendarPlus, Clock, Plus, Target } from "lucide-react";
import { areaByKey } from "../../config/areas";
import { STUDY_TABS } from "../../config/tabs";
import { getStudyGoals, minutesByDay } from "../../db/repositories/study";
import { useQuery } from "../../hooks/useQuery";
import { startOfWeek, today, addDays } from "../../lib/dates";
import { formatMinutes } from "../../lib/timer";
import { TimerClock, useStudyTimer } from "../../state/studyTimer";
import { PageFrame } from "../../components/layout/PageFrame";
import { AreaHeader } from "../../components/page/AreaHeader";
import { AreaIcon } from "../../components/ui/Icon";
import { SubjectDialog } from "./shared";
import { SessionDialog, SessionDefaults } from "./SessionDialog";
import { StudyDashboard } from "./StudyDashboard";
import { SubjectsView } from "./SubjectsView";
import { SubjectPage } from "./SubjectPage";
import { PlannerView } from "./PlannerView";
import { TimerView } from "./TimerView";
import { ReviewView } from "./ReviewView";
import { ProgressView } from "./ProgressView";

const TABS = STUDY_TABS;

interface StudyCtx {
  planSession: (d?: SessionDefaults) => void;
  editSession: (id: string) => void;
  newSubject: () => void;
}
const Ctx = createContext<StudyCtx | null>(null);
export const useStudy = () => useContext(Ctx)!;

/**
 * Estudos: planejar, executar e acompanhar. A capa e o cabeçalho seguem o padrão editorial;
 * abaixo, um índice próprio. O cronômetro é global e aparece aqui e na barra lateral.
 */
export function StudyPage() {
  const area = areaByKey("estudos")!;
  const { tab = "painel", id } = useParams();
  const timer = useStudyTimer();
  const [session, setSession] = useState<{ id?: string; defaults?: SessionDefaults } | null>(null);
  const [creating, setCreating] = useState(false);
  const t = today();
  const { data: days = new Map<string, number>() } = useQuery(() => minutesByDay(startOfWeek(t), addDays(startOfWeek(t), 6)), [t], ["study"]);
  const { data: goals } = useQuery(getStudyGoals, [], ["study", "settings"]);
  const week = [...days.values()].reduce((a, b) => a + b, 0);

  const ctx: StudyCtx = {
    planSession: (defaults) => setSession({ defaults }),
    editSession: (sid) => setSession({ id: sid }),
    newSubject: () => setCreating(true),
  };

  const current = tab === "materia" ? (["materias", "Matérias"] as const) : (TABS.find(([k]) => k === tab) ?? TABS[0]);
  let body: ReactNode;
  if (tab === "materia" && id) body = <SubjectPage id={id} />;
  else
    switch (current[0]) {
      case "materias":
        body = <SubjectsView />;
        break;
      case "planejador":
        body = <PlannerView />;
        break;
      case "cronometro":
        body = <TimerView />;
        break;
      case "revisao":
        body = <ReviewView />;
        break;
      case "progresso":
        body = <ProgressView />;
        break;
      default:
        body = <StudyDashboard />;
    }

  return (
    <Ctx.Provider value={ctx}>
      <PageFrame
        crumbs={[{ label: area.label, icon: <AreaIcon name={area.icon} size={15} />, to: "/estudos" }, { label: current[1] }]}
        actions={
          <>
            <button className="btn ghost small" onClick={() => setSession({})}>
              <CalendarPlus /> Planejar sessão
            </button>
            <button className="btn small primary" onClick={() => setCreating(true)}>
              <Plus /> Nova matéria
            </button>
          </>
        }
      >
        <div className="page">
          <AreaHeader
            area={area}
            strip={current[0] !== "painel"}
            wide
            meta={
              <>
                <div className="meta-label">
                  <Target /> Semana
                </div>
                <div className="meta-value mono">
                  {formatMinutes(week)}
                  {goals?.weeklyMinutes ? <span className="faint"> de {formatMinutes(goals.weeklyMinutes)}</span> : null}
                </div>
                {timer.state && (
                  <>
                    <div className="meta-label">
                      <Clock /> Em curso
                    </div>
                    <div className="meta-value mono">
                      <NavLink to="/estudos/cronometro" className="link-plain">
                        <TimerClock /> {timer.state.runningSince ? "" : "· pausado"}
                      </NavLink>
                    </div>
                  </>
                )}
              </>
            }
          >
            <nav className="mc-tabs" aria-label="Seções de Estudos">
              {TABS.map(([k, label]) => (
                <NavLink key={k} to={`/estudos/${k}`} className={() => `mc-tab ${current[0] === k ? "on" : ""}`}>
                  {label}
                </NavLink>
              ))}
            </nav>
            {body}
          </AreaHeader>
        </div>
      </PageFrame>
      {session && <SessionDialog id={session.id} defaults={session.defaults} onClose={() => setSession(null)} />}
      {creating && <SubjectDialog subject={null} onClose={() => setCreating(false)} />}
    </Ctx.Provider>
  );
}
