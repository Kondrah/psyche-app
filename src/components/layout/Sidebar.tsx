import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { WorkspaceMark } from "../ui/Logo";
import { useLocation } from "react-router-dom";
import { BookOpen, CalendarCheck, ChevronRight, Clock, Home, Inbox, LayoutGrid, Moon, PanelLeftClose, PanelLeftOpen, Search, Settings, Sunrise, Waypoints } from "lucide-react";
import { isOverdue, listDeadlines } from "../../db/repositories/deadlines";
import { listCards } from "../../db/repositories/study";
import { today } from "../../lib/dates";
import { inboxCount } from "../../db/repositories/capture";
import { useQuery } from "../../hooks/useQuery";
import { AREAS, AreaDef } from "../../config/areas";
import { usePrefs } from "../../state/prefs";
import { AreaIcon } from "../ui/Icon";
import { TimerClock, useStudyTimer } from "../../state/studyTimer";

/** Grupos da barra lateral; dentro de cada grupo vale a ordem escolhida em Configurações. */
const GROUPS: { label: string; keys: string[] }[] = [
  { label: "Dia a dia", keys: ["semana", "calendario", "prazos", "projetos"] },
  { label: "Saber", keys: ["estudos", "conhecimento", "anotacoes"] },
  { label: "Vida interior", keys: ["oracoes"] },
  { label: "Finanças e arquivos", keys: ["tesouro", "documentos"] },
];

/** Rituais de revisão e de tempo: telas que olham para os registros de todas as áreas. */
const RITMO: { to: string; label: string; icon: typeof Moon }[] = [
  { to: "/revisao-semanal", label: "Revisão da semana", icon: CalendarCheck },
  { to: "/exame", label: "Exame do dia", icon: Moon },
  { to: "/horario", label: "Horário consagrado", icon: Clock },
  { to: "/linha-da-vida", label: "Linha da vida", icon: Waypoints },
  { to: "/ano-liturgico", label: "O ano litúrgico", icon: Sunrise },
  { to: "/lectio", label: "Lectio divina", icon: BookOpen },
];

export function Sidebar({ onSearch }: { onSearch: () => void }) {
  const { pathname } = useLocation();
  const { prefs, update } = usePrefs();
  // Em janelas estreitas a barra recolhe sozinha para devolver espaço ao conteúdo; a preferência
  // salva não muda, e o botão ainda permite abri-la enquanto a janela continuar estreita.
  const narrow = useMediaQuery("(max-width: 1100px)");
  const [openWhileNarrow, setOpenWhileNarrow] = useState(false);
  useEffect(() => {
    if (!narrow) setOpenWhileNarrow(false);
  }, [narrow]);
  const collapsed = narrow ? !openWhileNarrow : prefs.sidebarCollapsed;
  const timer = useStudyTimer();
  const { data: inbox = 0 } = useQuery(inboxCount, [], ["inbox"]);
  // Contadores só onde há algo pendente e real: revisões vencidas e prazos atrasados.
  const { data: dueCards = 0 } = useQuery(async () => (await listCards({ dueOn: today() })).length, [], ["study"]);
  const { data: lateDeadlines = 0 } = useQuery(async () => (await listDeadlines()).filter((d) => !d.doneAt && isOverdue(d)).length, [], ["deadlines"]);
  const counts: Partial<Record<string, { n: number; label: string }>> = {
    estudos: dueCards ? { n: dueCards, label: `${dueCards} ${dueCards === 1 ? "revisão vencida" : "revisões vencidas"}` } : undefined,
    prazos: lateDeadlines ? { n: lateDeadlines, label: `${lateDeadlines} ${lateDeadlines === 1 ? "prazo atrasado" : "prazos atrasados"}` } : undefined,
  };
  const areas = prefs.areaOrder
    // "Hoje" agora é a folha do dia (Início).
    .filter((k) => k !== "hoje" && !prefs.hiddenAreas.includes(k))
    .map((k) => AREAS.find((a) => a.key === k))
    .filter((a): a is AreaDef => !!a);

  // Aberto por preferência, ou enquanto uma destas telas estiver na frente (senão a posição se perde).
  const ritmoOpen = prefs.ritmoOpen || RITMO.some((r) => pathname.startsWith(r.to));

  const link = (to: string, label: string, icon: React.ReactNode, end = false) => (
    <NavLink to={to} end={end} className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`} title={collapsed ? label : undefined}>
      {icon}
      <span>{label}</span>
    </NavLink>
  );

  return (
    <aside className={`sidebar ${collapsed ? "collapsed" : ""}`} aria-label="Navegação principal">
      <div className="sidebar-head">
        {!collapsed && (
          <div className="sidebar-brand">
            <WorkspaceMark icon={prefs.workspaceIcon} />
            {prefs.workspaceName}
          </div>
        )}
        <button
          className="icon-btn"
          onClick={() => (narrow ? setOpenWhileNarrow((v) => !v) : update({ sidebarCollapsed: !collapsed }))}
          title={collapsed ? "Expandir barra lateral (Ctrl+\\)" : "Recolher barra lateral (Ctrl+\\)"}
          aria-label={collapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </button>
      </div>
      <div className="sidebar-scroll">
        <div className="sidebar-section">
          <button className="nav-item" onClick={onSearch} title={collapsed ? "Buscar (Ctrl+K)" : undefined}>
            <Search className="nav-icon" />
            <span>Buscar</span>
            <span className="nav-hint">Ctrl K</span>
          </button>
          {link("/", "Início", <Home className="nav-icon" />, true)}
          {link("/forum", "O Fórum", <LayoutGrid className="nav-icon" />)}
          <span className="nav-wrap">
            {link("/triagem", "Triagem", <Inbox className="nav-icon" />)}
            {inbox > 0 && !collapsed && (
              <span className="nav-count" aria-label={`${inbox} na caixa de entrada`}>
                {inbox}
              </span>
            )}
          </span>
        </div>
        {[...GROUPS, { label: "Outras", keys: areas.map((a) => a.key).filter((k) => !GROUPS.some((g) => g.keys.includes(k))) }].map((g) => {
          const list = areas.filter((a) => g.keys.includes(a.key));
          if (!list.length) return null;
          return (
            <div key={g.label} className="sidebar-section">
              <div className="sidebar-label">{g.label}</div>
              {list.map((a) => (
                <span key={a.key} className="nav-wrap">
                  {link(a.path, a.label, <AreaIcon name={a.icon} className="nav-icon" />)}
                  {a.key === "estudos" && timer.state && !collapsed ? (
                    <NavLink to="/estudos/cronometro" className={`nav-timer ${timer.state.runningSince ? "" : "paused"}`} title="Sessão de estudo em curso">
                      <TimerClock />
                    </NavLink>
                  ) : (
                    counts[a.key] &&
                    !collapsed && (
                      <span className="nav-count" title={counts[a.key]!.label} aria-label={counts[a.key]!.label}>
                        {counts[a.key]!.n}
                      </span>
                    )
                  )}
                </span>
              ))}
            </div>
          );
        })}
        <div className="sidebar-section">
          {!collapsed && (
            <button className="sidebar-label sidebar-toggle" aria-expanded={ritmoOpen} onClick={() => update({ ritmoOpen: !prefs.ritmoOpen })}>
              Ritmo
              <ChevronRight size={12} className={ritmoOpen ? "open" : ""} />
            </button>
          )}
          {(ritmoOpen || collapsed) && RITMO.map((r) => <span key={r.to} className="nav-wrap">{link(r.to, r.label, <r.icon className="nav-icon" />)}</span>)}
        </div>
      </div>
      <div className="sidebar-foot">{link("/configuracoes", "Configurações", <Settings className="nav-icon" />)}</div>
    </aside>
  );
}
