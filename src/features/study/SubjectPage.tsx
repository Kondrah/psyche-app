import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  CalendarPlus,
  Check,
  Circle,
  CircleDot,
  FilePlus2,
  Hourglass,
  Layers,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { createItem } from "../../db/repositories/items";
import { linkEntities } from "../../db/repositories/relations";
import { worksForSubject } from "../../db/repositories/links";
import { EntityPicker } from "../../components/relations/EntityPicker";
import {
  createTopic,
  deleteSubject,
  deleteTopic,
  getSubject,
  listCards,
  listSessions,
  moveTopic,
  setSubjectArchived,
  Topic,
  TopicLevel,
  TopicStatus,
  updateSubject,
  updateTopic,
} from "../../db/repositories/study";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, today } from "../../lib/dates";
import { formatMinutes } from "../../lib/timer";
import { useFeedback } from "../../state/feedback";
import { useOpener } from "../../state/opener";
import { useStudyTimer } from "../../state/studyTimer";
import { useMenu } from "../../components/ui/Menu";
import { Empty } from "../../components/ui/States";
import { RelationsPanel } from "../../components/relations/RelationsPanel";
import { useStudy } from "./StudyPage";
import { CardDialog } from "./ReviewView";
import { Dot, SubjectDialog, useStudyRefs } from "./shared";

const LEVEL_LABEL: Record<TopicLevel, string> = { module: "Módulo", unit: "Unidade", topic: "Tópico" };
const CHILD: Record<TopicLevel, TopicLevel | null> = { module: "unit", unit: "topic", topic: null };
const NEXT_STATUS: Record<TopicStatus, TopicStatus> = { todo: "doing", doing: "done", done: "todo" };
const STATUS_LABEL: Record<TopicStatus, string> = { todo: "A estudar", doing: "Em estudo", done: "Concluído" };

export function SubjectPage({ id }: { id: string }) {
  const refs = useStudyRefs();
  const navigate = useNavigate();
  const { fail, confirm, prompt, toast } = useFeedback();
  const { newDeadline } = useOpener();
  const { planSession, editSession } = useStudy();
  const timer = useStudyTimer();
  const [openMenu, menu] = useMenu();
  const [editing, setEditing] = useState(false);
  const [card, setCard] = useState(false);
  const { data: subject, loading } = useQuery(() => getSubject(id), [id], ["study"]);
  const { data: sessions = [] } = useQuery(() => listSessions({ subjectId: id }), [id], ["study", "tasks"]);
  const { data: cards = [] } = useQuery(() => listCards({ subjectId: id, includeSuspended: true }), [id], ["study"]);
  const topics = refs.topicsOf(id);

  if (loading && !subject) return null;
  if (!subject) return <Empty title="Esta matéria não existe mais." />;

  const ref = { type: "subject" as const, id };
  const done = sessions.filter((s) => s.status === "done");
  const planned = sessions.filter((s) => s.status === "planned");
  const totalMin = done.reduce((a, s) => a + (s.durationSeconds ?? 0) / 60, 0);
  const due = cards.filter((c) => !c.suspended && c.dueDate <= today()).length;

  const actions = (e: React.MouseEvent) =>
    openMenu(e, [
      { label: "Editar nome, cor e meta", icon: Pencil, onSelect: () => setEditing(true) },
      {
        label: subject.archivedAt ? "Reativar" : "Arquivar",
        icon: subject.archivedAt ? ArchiveRestore : Archive,
        onSelect: () => setSubjectArchived(id, !subject.archivedAt).catch(fail),
      },
      "sep",
      {
        label: "Excluir matéria",
        icon: Trash2,
        danger: true,
        onSelect: async () => {
          if (
            !(await confirm({
              title: `Excluir “${subject.name}”?`,
              body: "Conteúdos, cartões, revisões e histórico de sessões desta matéria serão apagados. Tarefas já criadas continuam em Hoje/Semana. Para preservar o histórico, prefira arquivar.",
              confirmLabel: "Excluir",
              danger: true,
            }))
          )
            return;
          await deleteSubject(id).catch(fail);
          navigate("/estudos/materias");
        },
      },
    ]);

  const addTopic = async (level: TopicLevel, parentId: string | null) => {
    const title = await prompt(`Novo ${LEVEL_LABEL[level].toLowerCase()}`, "", level === "module" ? "Ex.: Parte I — Fundamentos" : "Título");
    if (title) await createTopic(id, title, level, parentId).catch(fail);
  };

  const newNote = async () => {
    try {
      const item = await createItem({ kind: "note", title: `${subject.name} — anotação` });
      await linkEntities({ type: "item", id: item.id }, ref);
      navigate(`/item/${item.id}`);
    } catch (e) {
      fail(e);
    }
  };

  const topicRow = (t: Topic, depth: number) => {
    const kids = topics.filter((x) => x.parentId === t.id).sort((a, b) => a.position - b.position);
    const child = CHILD[t.level];
    const StatusIcon = t.status === "done" ? Check : t.status === "doing" ? CircleDot : Circle;
    return (
      <div key={t.id}>
        <div className={`topic-row lvl-${t.level} ${t.status}`} style={{ paddingLeft: depth * 22 }}>
          <button className="icon-btn small" title={`${STATUS_LABEL[t.status]} · clique para mudar`} onClick={() => updateTopic(t.id, { status: NEXT_STATUS[t.status] }).catch(fail)}>
            <StatusIcon />
          </button>
          <span className="topic-level">{LEVEL_LABEL[t.level]}</span>
          <span className="topic-title">{t.title}</span>
          <span className="grow" />
          <span className="topic-actions">
            <button className="icon-btn small" title="Planejar sessão deste conteúdo" onClick={() => planSession({ subjectId: id, topicId: t.id })}>
              <CalendarPlus />
            </button>
            {child && (
              <button className="icon-btn small" title={`Adicionar ${LEVEL_LABEL[child].toLowerCase()}`} onClick={() => addTopic(child, t.id)}>
                <Plus />
              </button>
            )}
            <button
              className="icon-btn small"
              title="Mais ações"
              onClick={(e) =>
                openMenu(e, [
                  {
                    label: "Renomear",
                    icon: Pencil,
                    onSelect: async () => {
                      const n = await prompt("Renomear", t.title);
                      if (n) await updateTopic(t.id, { title: n }).catch(fail);
                    },
                  },
                  { label: "Subir", icon: ArrowUp, onSelect: () => moveTopic(t.id, -1).catch(fail) },
                  { label: "Descer", icon: ArrowDown, onSelect: () => moveTopic(t.id, 1).catch(fail) },
                  {
                    label: "Excluir",
                    icon: Trash2,
                    danger: true,
                    onSelect: async () => {
                      if (await confirm({ title: `Excluir “${t.title}”?`, body: kids.length ? "Os conteúdos dentro dele também serão excluídos." : undefined, confirmLabel: "Excluir", danger: true }))
                        await deleteTopic(t.id).catch(fail);
                    },
                  },
                ])
              }
            >
              <MoreHorizontal />
            </button>
          </span>
        </div>
        {kids.map((k) => topicRow(k, depth + 1))}
      </div>
    );
  };

  const roots = topics.filter((t) => !t.parentId).sort((a, b) => a.position - b.position);
  const leaves = topics.filter((t) => !topics.some((c) => c.parentId === t.id));
  const doneLeaves = leaves.filter((t) => t.status === "done").length;

  return (
    <>
      <div className="subject-head">
        <Dot color={refs.subjectColor(id)} />
        <h2>{subject.name}</h2>
        {subject.archivedAt && <span className="badge">arquivada</span>}
        <span className="grow" />
        <button
          className="btn small primary"
          disabled={!!timer.state}
          title={timer.state ? "Já há uma sessão em curso" : undefined}
          onClick={() => {
            timer.start("pomodoro", { subjectId: id, topicId: null, plannedId: null, goal: "" });
            navigate("/estudos/cronometro");
          }}
        >
          <Play /> Estudar agora
        </button>
        <button className="btn small" onClick={() => planSession({ subjectId: id })}>
          <CalendarPlus /> Planejar
        </button>
        <button className="icon-btn" onClick={actions} aria-label="Ações da matéria">
          <MoreHorizontal />
        </button>
      </div>
      {subject.description && <p className="muted">{subject.description}</p>}

      <div className="stats compact">
        <div className="stat">
          <div className="stat-label">Tempo total</div>
          <div className="stat-value">{formatMinutes(totalMin)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Sessões</div>
          <div className="stat-value">{done.length}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Conteúdos</div>
          <div className="stat-value">{leaves.length ? `${doneLeaves}/${leaves.length}` : "—"}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Revisões hoje</div>
          <div className="stat-value">{due}</div>
        </div>
      </div>

      <div className="mc-grid">
        <section className="mc-panel span-2">
          <header>
            <h3>Conteúdos</h3>
            <span className="muted small">módulos → unidades → tópicos · clique no círculo para marcar o andamento</span>
            <span className="grow" />
            <button className="btn ghost small" onClick={() => addTopic("module", null)}>
              <Plus /> Módulo
            </button>
            <button className="btn ghost small" onClick={() => addTopic("topic", null)}>
              <Plus /> Tópico
            </button>
          </header>
          {roots.length === 0 ? <Empty inline>Nenhum conteúdo. Comece pelos módulos do programa ou por tópicos soltos.</Empty> : roots.map((t) => topicRow(t, 0))}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Objetivos</h3>
          </header>
          <TextBlock value={subject.objectives} placeholder="O que você quer saber ou conseguir fazer ao fim desta matéria?" onSave={(v) => updateSubject(id, { objectives: v })} />
        </section>
        <section className="mc-panel">
          <header>
            <h3>Bibliografia</h3>
          </header>
          <LinkedWorks subjectId={id} />
          <TextBlock value={subject.bibliography} placeholder="Outras referências, uma por linha (as obras ligadas acima ficam no Conhecimento)" onSave={(v) => updateSubject(id, { bibliography: v })} mono />
        </section>

        <section className="mc-panel">
          <header>
            <h3>Cartões de revisão</h3>
            <span className="grow" />
            <button className="btn ghost small" onClick={() => setCard(true)}>
              <Plus /> Cartão
            </button>
          </header>
          <p className="muted small">
            {cards.length} {cards.length === 1 ? "cartão" : "cartões"} · {due} para hoje
          </p>
          {due > 0 && (
            <button className="btn small" onClick={() => navigate(`/estudos/revisao?materia=${id}`)}>
              <Layers /> Revisar agora
            </button>
          )}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Materiais, tarefas e prazos</h3>
          </header>
          <RelationsPanel entity={ref} />
          <div className="st-actions" style={{ marginTop: 10 }}>
            <button className="btn ghost small" onClick={newNote}>
              <FilePlus2 /> Nova anotação vinculada
            </button>
            <button className="btn ghost small" onClick={() => newDeadline({ relateTo: ref })}>
              <Hourglass /> Prazo acadêmico
            </button>
          </div>
        </section>

        <section className="mc-panel span-2">
          <header>
            <h3>Sessões</h3>
          </header>
          {sessions.length === 0 && <Empty inline>Nenhuma sessão ainda.</Empty>}
          {[...planned, ...done].slice(0, 30).map((s) => (
            <button key={s.id} className={`ledger-row ${s.status === "planned" ? "planned-row" : ""}`} onClick={() => editSession(s.id)}>
              <span className="d">{formatShortDate(s.date)}</span>
              <span className="t">
                {s.status === "planned" && <span className="badge">planejada</span>} {refs.topicTitle(s.topicId) ?? "Geral"}
                {s.notes && <span className="muted small"> · {s.notes.slice(0, 80)}</span>}
              </span>
              <span className="mono small">{s.status === "done" ? formatMinutes((s.durationSeconds ?? 0) / 60) : s.plannedMinutes ? `≈ ${formatMinutes(s.plannedMinutes)}` : ""}</span>
            </button>
          ))}
        </section>
      </div>
      {menu}
      {editing && <SubjectDialog subject={subject} onClose={() => setEditing(false)} />}
      {card && <CardDialog subjectId={id} onClose={() => setCard(false)} onSaved={() => toast("Cartão criado. Ele entra na revisão de hoje.", "ok")} />}
    </>
  );
}

/** Texto longo editado no lugar e salvo ao sair do campo. */
function TextBlock({ value, placeholder, onSave, mono }: { value: string; placeholder: string; onSave: (v: string) => Promise<void>; mono?: boolean }) {
  const { fail, toast } = useFeedback();
  const [text, setText] = useState(value);
  return (
    <textarea
      className={`textarea quiet ${mono ? "mono small" : ""}`}
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text !== value)
          onSave(text).then(
            () => toast("Salvo.", "ok"),
            (e) => fail(e),
          );
      }}
    />
  );
}

/**
 * Bibliografia como referências a obras do Conhecimento (não só texto): a obra aparece aqui e a
 * matéria aparece nas relações da obra.
 */
function LinkedWorks({ subjectId }: { subjectId: string }) {
  const navigate = useNavigate();
  const { fail } = useFeedback();
  const [picking, setPicking] = useState(false);
  const { data: works = [] } = useQuery(() => worksForSubject(subjectId), [subjectId], ["relations", "items", "knowledge"]);
  return (
    <div className="linked-works">
      {works.map((w) => (
        <button key={w.id} className="ledger-row" onClick={() => navigate(`/item/${w.id}`)}>
          <span className="t serif-inline">{w.title || "Sem título"}</span>
        </button>
      ))}
      <button className="btn ghost small" onClick={() => setPicking(true)}>
        <Plus /> Ligar obra do Conhecimento
      </button>
      {picking && (
        <EntityPicker
          title="Ligar obra à matéria"
          itemsOnly
          onClose={() => setPicking(false)}
          onPick={(s) => {
            linkEntities({ type: "item", id: s.ref.id }, { type: "subject", id: subjectId }).catch(fail);
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}
