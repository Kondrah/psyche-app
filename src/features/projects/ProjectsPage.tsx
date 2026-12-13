import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Clock, NotebookPen, Plus, Trash2 } from "lucide-react";
import { areaByKey } from "../../config/areas";
import { ensureProjectNotes, deleteProject, createProject, getProject, listProjects, Project, PROJECT_STATUS_LABEL, ProjectStatus, projectTasks, setProjectStatus, updateProject } from "../../db/repositories/projects";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, relativeDay, today } from "../../lib/dates";
import { useFeedback } from "../../state/feedback";
import { PageFrame } from "../../components/layout/PageFrame";
import { AreaHeader } from "../../components/page/AreaHeader";
import { AreaIcon } from "../../components/ui/Icon";
import { Empty } from "../../components/ui/States";
import { RelationsPanel } from "../../components/relations/RelationsPanel";
import { TaskComposer } from "../../components/tasks/TaskComposer";
import { TaskRow } from "../../components/tasks/TaskRow";
import { setTaskDone } from "../../db/repositories/tasks";
import { entriesOfProject, formatDuration, secondsByProject } from "../../db/repositories/timeEntries";

const STATUSES: ProjectStatus[] = ["active", "paused", "done"];

function Progress({ p }: { p: Project }) {
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  return (
    <div className="project-progress" role="img" aria-label={`${p.done} de ${p.total} tarefas concluídas`}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

function DueLabel({ date, done }: { date: string | null; done?: boolean }) {
  const t = today();
  if (!date) return null;
  return (
    <span className={!done && date < t ? "overdue" : "faint"}>
      {formatShortDate(date)} · {relativeDay(date, t)}
    </span>
  );
}

/** Projetos: cada um é um resultado desejado, com progresso e a próxima ação sempre à vista. */
export function ProjectsPage() {
  const { id } = useParams();
  return id ? <ProjectDetail key={id} id={id} /> : <ProjectList />;
}

function ProjectList() {
  const area = areaByKey("projetos")!;
  const navigate = useNavigate();
  const { fail, prompt } = useFeedback();
  const t = today();
  const { data: projects, loading } = useQuery(() => listProjects(t), [t], ["projects", "tasks"]);
  const { data: seconds } = useQuery(secondsByProject, [], ["projects", "tasks"]);
  const all = projects ?? [];
  const active = all.filter((p) => p.status === "active");
  const paused = all.filter((p) => p.status === "paused");
  const done = all.filter((p) => p.status === "done");

  const create = async () => {
    const title = await prompt("Novo projeto", "", "Qual é o resultado? Ex.: Concluir a monografia");
    if (!title) return;
    await createProject({ title }).then((pid) => navigate(`/projetos/${pid}`), fail);
  };

  const card = (p: Project) => (
    <Link key={p.id} to={`/projetos/${p.id}`} className={`project-card status-${p.status}`}>
      <div className="project-card-head">
        <span className="project-title">{p.title}</span>
        <DueLabel date={p.dueDate} done={p.status === "done"} />
      </div>
      {p.outcome && <p className="project-outcome-line">{p.outcome}</p>}
      <div className="project-card-progress">
        <Progress p={p} />
        <span className="mono faint">{p.total ? `${Math.round((p.done / p.total) * 100)}%` : "—"}</span>
      </div>
      <div className="project-card-foot">
        <span className="mono faint">
          {p.done}/{p.total}
        </span>
        {(seconds?.get(p.id) ?? 0) > 0 && (
          <span className="faint" title="Tempo de foco registrado nas tarefas do projeto">
            <Clock size={11} /> {formatDuration(seconds!.get(p.id)!)}
          </span>
        )}
        {p.status === "active" &&
          (p.nextAction ? (
            <span className="project-next">
              <button
                className="task-check project-next-check"
                role="checkbox"
                aria-checked={false}
                aria-label={`Concluir a próxima ação: ${p.nextAction.title}`}
                title="Concluir a próxima ação"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setTaskDone(p.nextAction!.id, true).catch(fail);
                }}
              />
              <span className="faint">Próxima ação:</span> {p.nextAction.title}
            </span>
          ) : (
            <span className="project-stalled">{p.total ? "Nenhuma tarefa pendente: concluir ou definir o próximo passo" : "Defina a primeira tarefa"}</span>
          ))}
        {p.overdue > 0 && p.status === "active" && <span className="overdue">{p.overdue === 1 ? "1 atrasada" : `${p.overdue} atrasadas`}</span>}
      </div>
    </Link>
  );

  return (
    <PageFrame
      crumbs={[{ label: area.label, icon: <AreaIcon name={area.icon} size={15} /> }]}
      actions={
        <button className="btn small primary" onClick={create}>
          <Plus /> Novo projeto
        </button>
      }
    >
      <div className="page">
        <AreaHeader area={area} strip wide>
          {!loading && all.length === 0 && (
            <Empty title="Nenhum projeto ainda." vignette={{ cover: area.cover }}>
              <p>Um projeto reúne as tarefas de um mesmo resultado, mostra o progresso e aponta a próxima ação.</p>
              <button className="btn primary" onClick={create}>
                <Plus /> Novo projeto
              </button>
            </Empty>
          )}
          {active.length > 0 && <div className="project-list">{active.map(card)}</div>}
          {paused.length > 0 && (
            <>
              <h2 className="section-sub">Pausados</h2>
              <div className="project-list">{paused.map(card)}</div>
            </>
          )}
          {done.length > 0 && (
            <>
              <h2 className="section-sub">Concluídos</h2>
              <div className="project-list">{done.map(card)}</div>
            </>
          )}
        </AreaHeader>
      </div>
    </PageFrame>
  );
}

function ProjectDetail({ id }: { id: string }) {
  const area = areaByKey("projetos")!;
  const navigate = useNavigate();
  const { fail, confirm, toast } = useFeedback();
  const t = today();
  const { data: project, loading } = useQuery(() => getProject(id, t), [id, t], ["projects", "tasks"]);
  const { data: tasks = [] } = useQuery(() => projectTasks(id), [id], ["tasks"]);
  const { data: entries = [] } = useQuery(() => entriesOfProject(id), [id], ["tasks", "projects"]);
  const focusTotal = entries.reduce((a, e) => a + e.seconds, 0);
  const openNotes = () => ensureProjectNotes(id).then((itemId) => navigate(`/item/${itemId}`), fail);
  const [title, setTitle] = useState("");
  const [outcome, setOutcome] = useState("");
  const [showDone, setShowDone] = useState(false);

  useEffect(() => {
    if (project) {
      setTitle(project.title);
      setOutcome(project.outcome);
    }
    // Só ao abrir: depois disso os campos pertencem a quem está digitando.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  if (!project) {
    return (
      <PageFrame crumbs={[{ label: area.label, to: "/projetos", icon: <AreaIcon name={area.icon} size={15} /> }]}>
        <div className="page-body">{!loading && <Empty inline>Este projeto não existe mais.</Empty>}</div>
      </PageFrame>
    );
  }

  const pending = tasks.filter((x) => !x.doneAt);
  const finished = tasks.filter((x) => x.doneAt);

  const remove = async () => {
    const n = tasks.length;
    const ok = await confirm({
      title: `Excluir o projeto “${project.title}”?`,
      body: n ? `${n === 1 ? "A tarefa não é apagada: fica" : `As ${n} tarefas não são apagadas: ficam`} sem projeto.` : "O projeto não tem tarefas.",
      confirmLabel: "Excluir",
      danger: true,
    });
    if (!ok) return;
    await deleteProject(id).then(() => {
      toast("Projeto excluído.");
      navigate("/projetos");
    }, fail);
  };

  return (
    <PageFrame
      crumbs={[{ label: area.label, to: "/projetos", icon: <AreaIcon name={area.icon} size={15} /> }, { label: project.title }]}
      actions={
        <>
          <button className="btn ghost small" onClick={openNotes} title="Página de anotações do projeto (criada na primeira vez)">
            <NotebookPen /> Notas do projeto
          </button>
          <button className="btn ghost small" onClick={remove}>
            <Trash2 /> Excluir
          </button>
        </>
      }
    >
      <div className="page">
        <div className="page-body project-detail">
          <Link to="/projetos" className="project-back">
            <ArrowLeft size={14} /> Projetos
          </Link>
          <input
            className="project-title-input"
            value={title}
            aria-label="Nome do projeto"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() && title !== project.title && updateProject(id, { title }).catch(fail)}
          />
          <textarea
            className="project-outcome"
            value={outcome}
            rows={2}
            placeholder="Como saber que terminou? Descreva o resultado esperado."
            aria-label="Resultado esperado"
            onChange={(e) => setOutcome(e.target.value)}
            onBlur={() => outcome !== project.outcome && updateProject(id, { outcome }).catch(fail)}
          />
          <div className="project-bar">
            <div className="seg" role="group" aria-label="Situação">
              {STATUSES.map((s) => (
                <button key={s} className={project.status === s ? "on" : ""} aria-pressed={project.status === s} onClick={() => setProjectStatus(id, s).catch(fail)}>
                  {PROJECT_STATUS_LABEL[s]}
                </button>
              ))}
            </div>
            <label className="project-due">
              Prazo
              <input className="input" type="date" value={project.dueDate ?? ""} onChange={(e) => updateProject(id, { dueDate: e.target.value || null }).catch(fail)} />
            </label>
            <span className="grow" />
            {focusTotal > 0 && (
              <span className="faint" title="Tempo de foco registrado nas tarefas do projeto">
                <Clock size={12} /> {formatDuration(focusTotal)}
              </span>
            )}
            <span className="mono faint">
              {project.done} de {project.total} tarefas
            </span>
          </div>
          <Progress p={project} />

          {project.status === "active" && project.total > 0 && pending.length === 0 && (
            <button className="btn small" style={{ marginTop: 8 }} onClick={() => setProjectStatus(id, "done").then(() => toast("Projeto concluído."), fail)}>
              <Check /> Marcar o projeto como concluído
            </button>
          )}
          {project.status === "active" && pending.length === 0 && (
            <p className="callout-soft project-callout">{project.total ? "Tudo feito por aqui. O projeto terminou ou falta definir o próximo passo?" : "O que precisa acontecer primeiro? Escreva a primeira tarefa abaixo."}</p>
          )}

          <h2 className="section-sub">Tarefas</h2>
          {pending.map((task) => (
            <TaskRow key={task.id} task={task} showDate hideProject />
          ))}
          <TaskComposer date={null} allowDate projectId={id} placeholder="Nova tarefa do projeto… (Enter)" />
          {finished.length > 0 && (
            <>
              <button className="link small project-done-toggle" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
                {showDone ? "Ocultar" : "Mostrar"} {finished.length === 1 ? "1 concluída" : `${finished.length} concluídas`}
              </button>
              {showDone && finished.map((task) => <TaskRow key={task.id} task={task} hideProject />)}
            </>
          )}

          <RelationsPanel entity={{ type: "project", id }} />
        </div>
      </div>
    </PageFrame>
  );
}
