import { ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CalendarPlus, FilePlus2, FileText, Feather, ListTodo, Plus, Settings2, Star } from "lucide-react";
import { AREAS, AreaDef, BUILTIN_COVERS } from "../../config/areas";
import { upcomingDeadlines } from "../../db/repositories/deadlines";
import { countByKind, createItem, listItems } from "../../db/repositories/items";
import { overdueTasks, tasksOn } from "../../db/repositories/tasks";
import { agendaBetween } from "../../db/repositories/agenda";
import { WorkspaceMark } from "../../components/ui/Logo";
import { AGENDA_TOPICS, AgendaRow } from "../../components/agenda/Agenda";
import { useQuery } from "../../hooks/useQuery";
import { greeting, today } from "../../lib/dates";
import { relativeTime } from "../../lib/text";
import { useFeedback } from "../../state/feedback";
import { useOpener } from "../../state/opener";
import { HomeSectionId, usePrefs } from "../../state/prefs";
import { Item, ItemKind } from "../../types/models";
import { PageFrame } from "../../components/layout/PageFrame";
import { Cover, resolveCover } from "../../components/page/Cover";
import { IconPicker } from "../../components/page/IconPicker";
import { AreaIcon, EntityIcon } from "../../components/ui/Icon";
import { Empty } from "../../components/ui/States";
import { TaskRow } from "../../components/tasks/TaskRow";
import { TaskComposer } from "../../components/tasks/TaskComposer";
import { FocusInput } from "../../components/tasks/FocusInput";
import { DeadlineRow } from "../../components/tasks/DeadlineRow";

const PANEL_SECTIONS: HomeSectionId[] = ["today", "deadlines", "recent", "favorites"];

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function HomePage() {
  const { prefs, update } = usePrefs();
  const navigate = useNavigate();
  const { fail } = useFeedback();
  const { newDeadline } = useOpener();
  const [iconPicker, setIconPicker] = useState(false);
  const date = today();

  const newPage = async (kind: ItemKind) => {
    try {
      const item = await createItem({ kind });
      navigate(`/item/${item.id}`);
    } catch (e) {
      fail(e, "Não foi possível criar");
    }
  };

  const visible = prefs.homeSections.filter((s) => s.visible).map((s) => s.id);

  const render = (id: HomeSectionId): ReactNode => {
    switch (id) {
      case "focus":
        return (
          <section key={id}>
            <div className="section-sub">Foco principal de hoje</div>
            <FocusInput date={date} />
          </section>
        );
      case "today":
        return <TodayPanel key={id} />;
      case "deadlines":
        return <DeadlinesPanel key={id} />;
      case "recent":
        return <ItemsPanel key={id} title="Recentes" load={() => listItems({ order: "opened", limit: 6, light: true })} empty="Páginas abertas recentemente aparecem aqui." />;
      case "favorites":
        return <ItemsPanel key={id} title="Favoritos" load={() => listItems({ favorite: true, order: "updated", limit: 6, light: true })} empty="Marque páginas com ★ para tê-las à mão." star />;
      case "shortcuts":
        return (
          <section key={id}>
            <div className="section-sub">Criar</div>
            <div className="shortcuts">
              <button className="btn" onClick={() => newPage("knowledge")}>
                <FilePlus2 /> Nota de conhecimento
              </button>
              <button className="btn" onClick={() => newPage("document")}>
                <FileText /> Documento
              </button>
              <button className="btn" onClick={() => newPage("note")}>
                <Feather /> Anotação
              </button>
              <button className="btn" onClick={() => navigate("/")}>
                <ListTodo /> Tarefa
              </button>
              <button className="btn" onClick={() => newDeadline()}>
                <CalendarPlus /> Prazo
              </button>
            </div>
          </section>
        );
      case "forum":
        return <Forum key={id} onNewPage={() => newPage("knowledge")} />;
    }
  };

  // Seções de painel consecutivas são agrupadas em uma grade de duas colunas.
  const blocks: ReactNode[] = [];
  let group: HomeSectionId[] = [];
  const flushGroup = () => {
    if (group.length) blocks.push(<div className="panels" key={group.join("-")} style={{ marginTop: 40 }}>{group.map(render)}</div>);
    group = [];
  };
  for (const id of visible) {
    if (PANEL_SECTIONS.includes(id)) group.push(id);
    else {
      flushGroup();
      blocks.push(render(id));
    }
  }
  flushGroup();

  return (
    <PageFrame
      crumbs={[{ label: prefs.workspaceName, icon: <WorkspaceMark icon={prefs.workspaceIcon} size={15} />, to: "/" }, { label: "O Fórum" }]}
      actions={
        <Link to="/configuracoes" className="icon-btn" title="Personalizar a página inicial">
          <Settings2 />
        </Link>
      }
    >
      <div className="page">
        <Cover
          home
          value={prefs.homeCover}
          position={prefs.homeCoverPosition}
          onChange={(homeCover) => update({ homeCover })}
          onPosition={(homeCoverPosition) => update({ homeCoverPosition })}
        />
        <div className="page-body">
          <button className="page-icon" onClick={() => setIconPicker(true)} title="Trocar ícone" style={prefs.homeCover ? undefined : { marginTop: 32 }}>
            <WorkspaceMark icon={prefs.workspaceIcon} size={64} />
          </button>
          <InlineTitle value={prefs.workspaceName} onChange={(workspaceName) => update({ workspaceName })} />
          <div className="muted" style={{ marginTop: -12, marginBottom: 8 }}>
            {greeting()}. {capitalize(new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }))}.
          </div>
          <Quote />
          <hr className="divider" style={{ marginTop: 20 }} />
          {blocks}
        </div>
      </div>
      {iconPicker && <IconPicker onPick={(i) => update({ workspaceIcon: i ?? "" })} onClose={() => setIconPicker(false)} />}
    </PageFrame>
  );
}

function InlineTitle({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <input
      className="page-title"
      style={{ fontSize: "var(--fs-display)" }}
      value={text}
      maxLength={80}
      aria-label="Nome do espaço"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text.trim() && text !== value && onChange(text.trim())}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

function Quote() {
  const { prefs, update } = usePrefs();
  const [text, setText] = useState(prefs.homeQuote);
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!ref.current) return;
    ref.current.style.height = "auto";
    ref.current.style.height = `${ref.current.scrollHeight}px`;
  }, [text]);
  return (
    <div className="callout">
      <span className="callout-icon">{prefs.homeQuoteIcon}</span>
      <textarea
        ref={ref}
        rows={1}
        value={text}
        aria-label="Frase da página inicial"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text !== prefs.homeQuote && update({ homeQuote: text })}
      />
    </div>
  );
}

function TodayPanel() {
  const date = today();
  const { data: tasks = [] } = useQuery(() => tasksOn(date), [date], ["tasks"]);
  const { data: overdue = [] } = useQuery(() => overdueTasks(date), [date], ["tasks"]);
  const pending = tasks.filter((t) => !t.doneAt);
  const important = [...overdue, ...pending].sort((a, b) => b.priority - a.priority).slice(0, 7);
  const { data: agenda = [] } = useQuery(() => agendaBetween(date, date, { ref: date, overdue: true }), [date], [...AGENDA_TOPICS]);
  const open = agenda.filter((e) => !e.done);
  return (
    <section>
      <div className="panel-title">
        Tarefas de hoje
        <span className="grow" />
        <span className="mono">
          {tasks.length - pending.length}/{tasks.length}
        </span>
        <Link to="/">abrir</Link>
      </div>
      {important.length === 0 && <Empty inline>{tasks.length ? "Tudo concluído por hoje." : "Nenhuma tarefa para hoje."}</Empty>}
      {important.map((t) => (
        <TaskRow key={t.id} task={t} showDate={t.dueDate !== date} />
      ))}
      <TaskComposer date={date} placeholder="Adicionar tarefa para hoje…" />
      {open.length > 0 && (
        <div className="home-agenda">
          <div className="section-sub" style={{ marginTop: 14 }}>
            Também hoje
          </div>
          {open.slice(0, 5).map((e) => (
            <AgendaRow key={e.key} e={e} showDate={e.overdue} />
          ))}
          {open.length > 5 && (
            <Link to="/" className="faint small">
              e mais {open.length - 5}…
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

function DeadlinesPanel() {
  const { data = [] } = useQuery(() => upcomingDeadlines(5), [], ["deadlines"]);
  return (
    <section>
      <div className="panel-title">
        Próximos prazos
        <span className="grow" />
        <Link to="/prazos">ver todos</Link>
      </div>
      {data.length === 0 && <Empty inline>Nenhum prazo pendente.</Empty>}
      {data.map((d) => (
        <DeadlineRow key={d.id} d={d} />
      ))}
    </section>
  );
}

function ItemsPanel({ title, load, empty, star }: { title: string; load: () => Promise<Item[]>; empty: string; star?: boolean }) {
  const { data = [] } = useQuery(load, [], ["items"]);
  return (
    <section>
      <div className="panel-title">{title}</div>
      {data.length === 0 && <Empty inline>{empty}</Empty>}
      <ul className="page-links">
        {data.map((i) => (
          <li key={i.id}>
            <Link to={`/item/${i.id}`} className="page-link" style={{ fontSize: 14.5 }}>
              <span className="ic">
                <EntityIcon kind={i.kind} icon={i.icon} />
              </span>
              <span className={`t ${i.title ? "" : "untitled"}`}>{i.title || "Sem título"}</span>
              <span className="aside">
                {star && <Star size={12} fill="currentColor" style={{ color: "var(--c-accent)" }} />}
                {relativeTime(i.updatedAt)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const COUNTED = ["knowledge", "document", "note"];

/** "O Fórum": a grade de áreas com gravuras, como na página inicial das referências. */
function Forum({ onNewPage }: { onNewPage: () => void }) {
  const { prefs } = usePrefs();
  const { data: counts } = useQuery(countByKind, [], ["items"]);
  const areas = prefs.areaOrder
    .filter((k) => !prefs.hiddenAreas.includes(k))
    // "Hoje" é a própria folha do dia, que já tem lugar na barra lateral.
    .filter((k) => k !== "hoje")
    .map((k) => AREAS.find((a) => a.key === k))
    .filter((a): a is AreaDef => !!a);
  return (
    <section>
      <h2 className="section-title mono">{prefs.forumTitle}</h2>
      <div className="forum">
        {areas.map((a) => {
          const custom = prefs.areaCovers[a.key];
          const src = resolveCover(custom ? custom.cover || null : `builtin:${a.cover}`);
          const pos = custom?.position ?? BUILTIN_COVERS[a.cover]?.position ?? 50;
          return (
            <Link key={a.key} to={a.path} className="forum-card">
              <div className="img">{src && <img src={src} alt="" draggable={false} style={{ objectPosition: `center ${pos}%` }} />}</div>
              <div className="label">
                <AreaIcon name={a.icon} />
                {a.label}
                {/* Contagem só onde ela é o acervo da área (no Tesouro e em Orações os itens são parte menor). */}
                {a.kind && COUNTED.includes(a.kind) && counts && <span className="n">{counts[a.kind] || ""}</span>}
              </div>
            </Link>
          );
        })}
        <button className="forum-card new" onClick={onNewPage}>
          <Plus size={16} /> Nova página
        </button>
      </div>
      <hr className="divider" style={{ marginTop: 24 }} />
    </section>
  );
}
