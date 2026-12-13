import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BookOpen, CalendarCheck, CalendarPlus, ChevronRight, Flame, Moon, Settings2, Target, Wallet } from "lucide-react";
import { formatMoney } from "../../lib/money";
import { projectsWithoutNextAction } from "../../db/repositories/projects";
import { agendaBetween } from "../../db/repositories/agenda";
import { deadlinesBetween, overdueDeadlines } from "../../db/repositories/deadlines";
import { listFlorilegium } from "../../db/repositories/florilegium";
import { novenasOn, setNovenaDay } from "../../db/repositories/novenas";
import { pickForDay } from "../../lib/florilegium";
import { getLiturgyNote, getRosaryState, listIntentions } from "../../db/repositories/prayer";
import { moveTasks, overdueTasks, tasksOn } from "../../db/repositories/tasks";
import { useQuery } from "../../hooks/useQuery";
import { addDays, greeting, today } from "../../lib/dates";
import { adventStart, liturgicalDay, MYSTERY_SET_LABEL, mysteriesFor, SEASON_LABEL } from "../../lib/liturgy";
import { liturgicalYearOf } from "../../lib/seasons";
import { useFeedback } from "../../state/feedback";
import { useOpener } from "../../state/opener";
import { usePrefs } from "../../state/prefs";
import { PageFrame } from "../../components/layout/PageFrame";
import { Cover } from "../../components/page/Cover";
import { CaptureLine } from "../../components/capture/Capture";
import { NowNext } from "../../components/home/NowNext";
import { AGENDA_TOPICS, AgendaRow } from "../../components/agenda/Agenda";
import { TaskRow } from "../../components/tasks/TaskRow";
import { TaskComposer } from "../../components/tasks/TaskComposer";
import { FocusInput } from "../../components/tasks/FocusInput";
import { DeadlineRow } from "../../components/tasks/DeadlineRow";
import { WorkspaceMark } from "../../components/ui/Logo";
import { Empty, Loading } from "../../components/ui/States";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const ordinalWeek = (n: number) => `${n}ª semana`;


/**
 * A folha do dia (Início fundido com Hoje): a data, o dia litúrgico, a captura, o foco e duas
 * colunas, Fazer e Cultivar. Tudo vem das áreas por consulta; agir aqui grava na área de origem.
 */
export function DayPage() {
  const navigate = useNavigate();
  const { prefs } = usePrefs();
  const { fail, toast } = useFeedback();
  const { newDeadline } = useOpener();
  const date = today();
  const now = new Date();
  const lit = liturgicalDay(date);

  const tasksQ = useQuery(() => tasksOn(date), [date], ["tasks"]);
  const overdueQ = useQuery(() => overdueTasks(date), [date], ["tasks"]);
  const agendaQ = useQuery(() => agendaBetween(date, date, { ref: date, overdue: true }), [date], [...AGENDA_TOPICS]);
  const deadlinesQ = useQuery(() => deadlinesBetween(`${date}T00:00`, `${addDays(date, 4)}T00:00`), [date], ["deadlines"]);
  // Prazos vencidos: sem isto, um prazo perdido só aparecia como número na barra lateral.
  const lateQ = useQuery(() => overdueDeadlines(), [date], ["deadlines"]);
  const { data: tasks = [] } = tasksQ;
  const { data: overdue = [] } = overdueQ;
  const { data: agenda = [] } = agendaQ;
  const lateDeadlines = lateQ.data ?? [];
  const lateIds = new Set(lateDeadlines.map((d) => d.id));
  const deadlines = (deadlinesQ.data ?? []).filter((d) => !d.doneAt && !lateIds.has(d.id));
  // As colunas aparecem de uma vez, quando o essencial chegou (antes, cada bloco surgia num instante).
  const firstLoad = [tasksQ, overdueQ, agendaQ, deadlinesQ, lateQ].some((q) => q.loading && q.data === undefined);
  const { data: intentions = [] } = useQuery(() => listIntentions("open"), [], ["prayer"]);
  const { data: liturgyNote } = useQuery(() => getLiturgyNote(date), [date], ["prayer"]);
  const { data: rosary } = useQuery(getRosaryState, [], ["prayer", "settings"]);
  const { data: novenas = [] } = useQuery(() => novenasOn(date), [date], ["prayer"]);
  const { data: florilegium = [] } = useQuery(listFlorilegium, [], ["knowledge", "items"]);

  const { data: stalled = [] } = useQuery(() => projectsWithoutNextAction(date), [date], ["projects", "tasks"]);
  const [billsOpen, setBillsOpen] = useState(false);

  const doing = agenda.filter((e) => e.source === "study" || e.source === "finance");
  // Várias contas atrasadas viram uma linha só: o dia não pode ser soterrado por pendências antigas.
  const lateBills = doing.filter((e) => e.overdue);
  const groupBills = lateBills.length > 1;
  const doingRows = groupBills ? doing.filter((e) => !e.overdue) : doing;
  const cultivating = agenda.filter((e) => e.source === "prayer" || e.source === "review");
  const done = tasks.filter((t) => t.doneAt).length;
  const quote = pickForDay(florilegium, date);
  const evening = now.getHours() >= 20;
  const set = rosary?.set ?? mysteriesFor(date);

  const litLine = [
    SEASON_LABEL[lit.season],
    lit.week ? ordinalWeek(lit.week) : null,
    `Ano ${lit.sundayCycle}`,
    `Ano ${lit.weekdayCycle}`,
    lit.psalterWeek ? `Saltério ${["I", "II", "III", "IV"][lit.psalterWeek - 1]}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const celebration = lit.celebration.rank === "weekday" || lit.celebration.rank === "sunday" ? null : lit.celebration.name;

  return (
    <PageFrame
      crumbs={[{ label: prefs.workspaceName, icon: <WorkspaceMark icon={prefs.workspaceIcon} size={15} /> }, { label: "A folha do dia" }]}
      actions={
        <>
          <button className="btn ghost small" onClick={() => newDeadline({ dueAt: `${date}T18:00` })}>
            <CalendarPlus /> Novo prazo
          </button>
          <Link to="/forum" className="icon-btn" title="O Fórum: todas as áreas, recentes e favoritos">
            <Settings2 />
          </Link>
        </>
      }
    >
      <div className="page day-page">
        <Cover value={prefs.homeCover} position={prefs.homeCoverPosition} strip />
        <div className="page-body wide">
          <header className="day-head">
            <div className="day-head-text">
              <p className="day-greeting">{greeting()}.</p>
              <h1 className="day-date">{capitalize(now.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }))}</h1>
              <p className="day-lit">
                <span className={`lit-dot lit-${lit.color}`} aria-hidden /> <Link to="/ano-liturgico" className="day-lit-line" title="O ano litúrgico: estudo, gastos e oração por tempo">{litLine}</Link>
                {celebration && (
                  <>
                    {" "}
                    · <Link to="/oracoes" className="day-celebration">{celebration}</Link>
                  </>
                )}
              </p>
            </div>
          </header>

          <NowNext date={date} now={now} />
          <CaptureLine />
          <div className="day-focus">
            <FocusInput date={date} />
          </div>

          {firstLoad ? (
            <div className="day-cols">
              <Loading lines={5} />
              <Loading lines={4} />
            </div>
          ) : (
          <div className="day-cols">
            <section className="day-col" aria-labelledby="fazer">
              <h2 className="section-sub" id="fazer">
                Fazer
                <span className="grow" />
                <span className="mono faint">{tasks.length ? `${done} de ${tasks.length}` : ""}</span>
              </h2>
              {overdue.length > 0 && (
                <div className="day-overdue">
                  <div className="day-mini-head">
                    Atrasadas
                    <button
                      className="btn ghost small"
                      onClick={() =>
                        moveTasks(overdue.map((t) => ({ id: t.id, date }))).then(
                          (before) =>
                            toast(before.length === 1 ? "1 tarefa trazida para hoje" : `${before.length} tarefas trazidas para hoje`, "ok", {
                              label: "Desfazer",
                              run: () => void moveTasks(before).catch(fail),
                            }),
                          fail,
                        )
                      }
                    >
                      Trazer para hoje
                    </button>
                  </div>
                  {overdue.map((t) => (
                    <TaskRow key={t.id} task={t} showDate />
                  ))}
                </div>
              )}
              {tasks.map((t) => (
                <TaskRow key={t.id} task={t} />
              ))}
              <TaskComposer date={date} placeholder="Adicionar tarefa para hoje… (Enter)" />
              {doing.length > 0 && (
                <div className="day-block">
                  {groupBills && (
                    <>
                      <button className="agenda-group" aria-expanded={billsOpen} onClick={() => setBillsOpen((v) => !v)}>
                        <span className="agenda-ic">
                          <Wallet size={14} />
                        </span>
                        <span className="agenda-group-title">{lateBills.length} contas atrasadas</span>
                        <span className="mono">{formatMoney(lateBills.reduce((a, e) => a + (e.amount ?? 0), 0))}</span>
                        <span className="grow" />
                        <ChevronRight size={14} className={billsOpen ? "open" : ""} />
                      </button>
                      {billsOpen && lateBills.map((e) => <AgendaRow key={e.key} e={e} showDate />)}
                    </>
                  )}
                  {doingRows.map((e) => (
                    <AgendaRow key={e.key} e={e} showDate={e.overdue} />
                  ))}
                </div>
              )}
              {stalled.length > 0 && (
                <Link to={stalled.length === 1 ? `/projetos/${stalled[0].id}` : "/projetos"} className="agenda-group day-stalled">
                  <span className="agenda-ic">
                    <Target size={14} />
                  </span>
                  {stalled.length === 1 ? `“${stalled[0].title}” está sem próxima ação` : `${stalled.length} projetos sem próxima ação`}
                </Link>
              )}
              {lateDeadlines.length > 0 && (
                <div className="day-overdue">
                  <div className="day-mini-head">
                    {lateDeadlines.length === 1 ? "Prazo vencido" : `${lateDeadlines.length} prazos vencidos`}
                    <Link to="/prazos" className="btn ghost small">
                      Ver em Prazos
                    </Link>
                  </div>
                  {lateDeadlines.slice(0, 3).map((d) => (
                    <DeadlineRow key={d.id} d={d} />
                  ))}
                </div>
              )}
              {deadlines.length > 0 && (
                <div className="day-block">
                  <div className="day-mini-head">Prazos próximos</div>
                  {deadlines.map((d) => (
                    <DeadlineRow key={d.id} d={d} />
                  ))}
                </div>
              )}
              {tasks.length === 0 && overdue.length === 0 && doing.length === 0 && lateDeadlines.length === 0 && <Empty inline>Nada marcado para hoje.</Empty>}
            </section>

            <section className="day-col cultivar" aria-labelledby="cultivar">
              <h2 className="section-sub" id="cultivar">
                Cultivar
              </h2>
              {cultivating.map((e) => (
                <AgendaRow key={e.key} e={e} />
              ))}
              <button className="day-link" onClick={() => navigate("/oracoes/rosario")}>
                <Flame size={14} /> {rosary ? `Continuar o terço (${MYSTERY_SET_LABEL[set]}, ${rosary.step + 1})` : `Rosário · ${MYSTERY_SET_LABEL[set]}`}
              </button>
              {novenas.map((n) => (
                <div key={n.id} className="day-link novena-today">
                  <input
                    type="checkbox"
                    checked={n.doneDays.includes(n.day)}
                    aria-label={`${n.title}, ${n.day}º dia rezado`}
                    onChange={(e) => setNovenaDay(n.id, n.day, e.target.checked).catch(fail)}
                  />
                  <Link to="/oracoes/novenas">
                    {n.title} · {n.day}º dia
                  </Link>
                </div>
              ))}
              <button className="day-link" onClick={() => navigate("/lectio")}>
                <BookOpen size={14} /> Lectio divina
              </button>
              <button className="day-link" onClick={() => navigate("/oracoes")}>
                <BookOpen size={14} />
                {liturgyNote?.readings ? <span className="serif-inline">Leituras: {liturgyNote.readings.split("\n")[0].slice(0, 90)}</span> : "Leituras do dia (registrar a referência)"}
              </button>
              {intentions.length > 0 && (
                <div className="day-block">
                  <div className="day-mini-head">
                    Intenções
                    <Link to="/oracoes/intencoes" className="faint small">
                      {intentions.length > 3 ? `todas (${intentions.length})` : "abrir"}
                    </Link>
                  </div>
                  <ul className="day-intentions">
                    {intentions.slice(0, 3).map((i) => (
                      <li key={i.id} className="serif-inline">
                        {i.title}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {date >= addDays(adventStart(Number(date.slice(0, 4))), -7) && date < adventStart(Number(date.slice(0, 4))) && (
                <button className="btn day-examen" onClick={() => navigate(`/ano-liturgico/livro/${liturgicalYearOf(date)}`)}>
                  <BookOpen /> Livro do Ano Litúrgico
                </button>
              )}
              {/* Os rituais ficam sempre à mão; na hora deles (noite, domingo) ganham destaque. */}
              <div className="day-rituals" role="group" aria-label="Rituais">
                <button className={`btn small ${evening ? "" : "ghost"}`} onClick={() => navigate("/exame")} title={evening ? "É hora do exame do dia" : "Exame do dia: costuma ser feito à noite"}>
                  <Moon /> Exame do dia
                </button>
                <button
                  className={`btn small ${now.getDay() === 0 ? "" : "ghost"}`}
                  onClick={() => navigate("/revisao-semanal")}
                  title={now.getDay() === 0 ? "Hoje é dia da revisão da semana" : "Revisão da semana: costuma ser feita no domingo"}
                >
                  <CalendarCheck /> Revisão da semana
                </button>
              </div>
            </section>
          </div>
          )}

          {quote && (
            <figure className="day-quote">
              <blockquote>{quote.text}</blockquote>
              <figcaption>
                {quote.sourceId ? <Link to={`/item/${quote.sourceId}`}>{quote.source || "Sem título"}</Link> : quote.source}
                {" · "}
                <Link to="/anotacoes/florilegio">Florilégio</Link>
              </figcaption>
            </figure>
          )}
        </div>
      </div>
    </PageFrame>
  );
}
