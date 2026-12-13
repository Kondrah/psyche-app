import { createContext, ReactNode, useContext, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { CalendarDays, Palette } from "lucide-react";
import { areaByKey } from "../../config/areas";
import { PRAYER_TABS } from "../../config/tabs";
import { getRegion } from "../../db/repositories/prayer";
import { useQuery } from "../../hooks/useQuery";
import { formatLongDate, parseLocalDate, today } from "../../lib/dates";
import { liturgicalDay } from "../../lib/liturgy";
import { PageFrame } from "../../components/layout/PageFrame";
import { AreaHeader } from "../../components/page/AreaHeader";
import { AreaIcon } from "../../components/ui/Icon";
import { Reader, ReaderContent } from "./Reader";
import { PrayerToday } from "./PrayerToday";
import { PrayerLibrary } from "./PrayerLibrary";
import { RosaryView } from "./RosaryView";
import { LiturgyCalendar } from "./LiturgyCalendar";
import { IntentionsView } from "./IntentionsView";
import { JournalView } from "./JournalView";
import { RoutineView } from "./RoutineView";
import { NovenasView } from "./NovenasView";

const TABS = PRAYER_TABS;

interface PrayerCtx {
  read: (c: ReaderContent) => void;
}
const Ctx = createContext<PrayerCtx | null>(null);
export const usePrayer = () => useContext(Ctx)!;

export const COLOR_LABEL: Record<string, string> = { roxo: "Roxo", branco: "Branco", verde: "Verde", vermelho: "Vermelho", rosa: "Rosa (ou roxo)" };

/**
 * Orações: um ambiente de oração católica. Capa e cabeçalho seguem a identidade do app; a
 * personalidade vem da tipografia serifada, do ritmo mais lento e do calendário litúrgico.
 */
export function PrayerPage() {
  const area = areaByKey("oracoes")!;
  const { tab = "hoje" } = useParams();
  const [reading, setReading] = useState<ReaderContent | null>(null);
  const { data: region = "brasil" } = useQuery(getRegion, [], ["prayer"]);
  const t = today();
  const day = liturgicalDay(t, region);
  const current = TABS.find(([k]) => k === tab) ?? TABS[0];

  let body: ReactNode;
  switch (current[0]) {
    case "biblioteca":
      body = <PrayerLibrary />;
      break;
    case "rosario":
      body = <RosaryView />;
      break;
    case "calendario":
      body = <LiturgyCalendar />;
      break;
    case "intencoes":
      body = <IntentionsView />;
      break;
    case "diario":
      body = <JournalView />;
      break;
    case "novenas":
      body = <NovenasView />;
      break;
    case "rotina":
      body = <RoutineView />;
      break;
    default:
      body = <PrayerToday />;
  }

  return (
    <Ctx.Provider value={{ read: setReading }}>
      <PageFrame crumbs={[{ label: area.label, icon: <AreaIcon name={area.icon} size={15} />, to: "/oracoes" }, { label: current[1] }]}>
        <div className="page prayer-area">
          <AreaHeader
            area={area}
            strip={current[0] !== "hoje"}
            wide
            meta={
              <>
                <div className="meta-label">
                  <CalendarDays /> Hoje
                </div>
                <div className="meta-value">
                  {formatLongDate(parseLocalDate(t))} · <span className="serif-inline">{day.celebration.name}</span>
                </div>
                <div className="meta-label">
                  <Palette /> Cor litúrgica
                </div>
                <div className="meta-value">
                  <span className={`lit-dot lit-${day.color}`} /> {COLOR_LABEL[day.color]}
                </div>
              </>
            }
          >
            <nav className="mc-tabs" aria-label="Seções de Orações">
              {TABS.map(([k, label]) => (
                <NavLink key={k} to={`/oracoes/${k}`} className={() => `mc-tab ${current[0] === k ? "on" : ""}`}>
                  {label}
                </NavLink>
              ))}
            </nav>
            {body}
          </AreaHeader>
        </div>
      </PageFrame>
      {reading && <Reader content={reading} onClose={() => setReading(null)} />}
    </Ctx.Provider>
  );
}
