import { Fragment, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, Search, Zap } from "lucide-react";
import { AREAS, KIND_LABEL } from "../../config/areas";
import { listItems } from "../../db/repositories/items";
import { listNotebooks, createPage } from "../../db/repositories/notebooks";
import { listSubjects } from "../../db/repositories/study";
import { createTask } from "../../db/repositories/tasks";
import { capture } from "../../db/repositories/capture";
import { parseCapture } from "../../lib/capture";
import { today } from "../../lib/dates";
import { buildCommands, Command, matchCommands } from "../../lib/commands";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { useStudyTimer } from "../../state/studyTimer";
import { TxDialog } from "../../features/treasury/TxDialog";
import { KNOWLEDGE_TABS, NOTES_TABS, PRAYER_TABS, STUDY_TABS, TREASURY_TABS } from "../../config/tabs";
import { HIGHLIGHT_END, HIGHLIGHT_START, searchAll } from "../../db/repositories/search";
import { useOpener } from "../../state/opener";
import { SearchResult } from "../../types/models";
import { EntityIcon } from "../ui/Icon";
import { Modal } from "../ui/Modal";

/** Renderiza o trecho do FTS destacando os termos encontrados. */
export function Snippet({ text }: { text: string }) {
  const parts = text.split(new RegExp(`(${HIGHLIGHT_START}[^${HIGHLIGHT_END}]*${HIGHLIGHT_END})`));
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith(HIGHLIGHT_START) ? <mark key={i}>{p.slice(1, -1)}</mark> : <Fragment key={i}>{p}</Fragment>,
      )}
    </>
  );
}

/** Lugares para "Ir para…": telas soltas e cada aba das áreas. */
const PLACES: [string, string, string][] = [
  ["A folha do dia", "/", "Ir"],
  ["O Fórum", "/forum", "Ir"],
  ["Semana", "/semana", "Ir"],
  ["Prazos", "/prazos", "Ir"],
  ["A Triagem", "/triagem", "Ir"],
  ["Exame do dia", "/exame", "Ir"],
  ["Revisão da semana", "/revisao-semanal", "Ir"],
  ["Horário consagrado (regra de vida)", "/horario", "Ir"],
  ["Projetos", "/projetos", "Ir"],
  ["Calendário", "/calendario", "Ir"],
  ["Linha da vida", "/linha-da-vida", "Ir"],
  ["O ano litúrgico", "/ano-liturgico", "Ir"],
  ["Lectio divina", "/lectio", "Ir"],
  ["Documentos", "/documentos", "Documentos"],
  ["Configurações", "/configuracoes", "Ir"],
  ...(
    [
      ["estudos", STUDY_TABS],
      ["tesouro", TREASURY_TABS],
      ["oracoes", PRAYER_TABS],
      ["conhecimento", KNOWLEDGE_TABS],
      ["anotacoes", NOTES_TABS],
    ] as const
  ).flatMap(([key, tabs]) => {
    const area = AREAS.find((a) => a.key === key)!;
    return (tabs as readonly (readonly [string, string])[]).map(([k, label]) => [`${area.label} · ${label}`, `${area.path}/${k}`, area.label] as [string, string, string]);
  }),
];

export function SearchPalette({ onClose }: { onClose: () => void }) {
  const { openEntity } = useOpener();
  const navigate = useNavigate();
  const timer = useStudyTimer();
  const { fail, toast } = useFeedback();
  const [q, setQ] = useState("");
  /** Comando à espera de texto (ex.: título da nova tarefa). */
  const [pending, setPending] = useState<Command | null>(null);
  const [arg, setArg] = useState("");
  const [tx, setTx] = useState(false);
  const commandMode = q.startsWith(">");
  const { data: notebooks = [] } = useQuery(() => listNotebooks(), [], ["items", "categories"]);
  const { data: subjects = [] } = useQuery(() => listSubjects(), [], ["study"]);
  const commands = useMemo(() => buildCommands({ places: PLACES, notebooks, subjects }), [notebooks, subjects]);
  const matched = useMemo(() => (commandMode ? matchCommands(commands, q.slice(1)) : []), [commandMode, commands, q]);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (commandMode) {
      setSel(0);
      return;
    }
    let live = true;
    const t = window.setTimeout(async () => {
      setBusy(true);
      try {
        const r = q.trim()
          ? await searchAll(q, 40)
          : (await listItems({ order: "opened", limit: 8, light: true })).map((i) => ({
              ref: { type: "item" as const, id: i.id },
              title: i.title,
              kind: i.kind,
              icon: i.icon,
              archived: false,
              snippet: "",
            }));
        if (live) {
          setResults(r);
          setSel(0);
        }
      } catch (e) {
        console.error(e);
      } finally {
        if (live) setBusy(false);
      }
    }, 90);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, commandMode]);

  const open = (r?: SearchResult) => {
    if (!r) return;
    onClose();
    openEntity(r.ref);
  };

  const run = async (c: Command | undefined, text = "") => {
    if (!c) return;
    if (c.input && !pending) {
      setPending(c);
      setArg("");
      return;
    }
    try {
      const a = c.action;
      if (a.type === "go") navigate(a.to);
      else if (a.type === "expense") return setTx(true);
      else if (a.type === "note") {
        const page = await createPage(a.notebookId);
        navigate(`/item/${page.id}`);
      } else if (a.type === "pomodoro") {
        if (timer.state) toast("Já há um cronômetro em andamento", "info");
        else timer.start("pomodoro", { subjectId: a.subjectId, topicId: null, plannedId: null, goal: "" });
        navigate("/estudos/cronometro");
      } else if (a.type === "task") {
        if (!text.trim()) return;
        const p = parseCapture(`t: ${text}`, today());
        await createTask({ title: p.title || text.trim(), dueDate: p.date, priority: p.priority });
        toast("Tarefa criada", "ok");
      } else if (a.type === "capture") {
        if (!text.trim()) return;
        const r = await capture(text);
        toast(r.label, "ok", { label: "Abrir", run: () => navigate(r.route) });
      }
      onClose();
    } catch (e) {
      fail(e, "Não foi possível executar o comando");
    }
  };

  if (tx) return <TxDialog defaults={{ kind: "expense" }} onClose={onClose} />;

  if (pending)
    return (
      <Modal onClose={onClose} bare className="palette" label="Busca e comandos">
        <div className="palette-input">
          <ChevronRight />
          <span className="palette-chip">{pending.title}</span>
          <input
            autoFocus
            placeholder={pending.input}
            value={arg}
            onChange={(e) => setArg(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.preventDefault(), void run(pending, arg));
              else if (e.key === "Backspace" && !arg) (e.preventDefault(), setPending(null));
            }}
            aria-label={pending.input}
          />
        </div>
        <div className="palette-foot">
          <span>
            <kbd>Enter</kbd> confirmar
          </span>
          <span>
            <kbd>⌫</kbd> voltar aos comandos
          </span>
          <span>
            <kbd>Esc</kbd> fechar
          </span>
        </div>
      </Modal>
    );

  const count = commandMode ? matched.length : results.length;

  return (
    <Modal onClose={onClose} bare className="palette" label="Busca e comandos">
      <div className="palette-input">
        <Search />
        <input
          autoFocus
          placeholder="Buscar em notas, documentos, tarefas, prazos, tags… (> para ações)"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") (e.preventDefault(), setSel((s) => Math.min(s + 1, count - 1)));
            else if (e.key === "ArrowUp") (e.preventDefault(), setSel((s) => Math.max(s - 1, 0)));
            else if (e.key === "Home" && commandMode) (e.preventDefault(), setSel(0));
            else if (e.key === "End" && commandMode) (e.preventDefault(), setSel(Math.max(count - 1, 0)));
            else if (e.key === "Enter") (e.preventDefault(), commandMode ? void run(matched[sel]) : open(results[sel]));
          }}
          aria-label="Busca global"
        />
        {busy && !commandMode && <span className="spinner" />}
      </div>
      <div className="palette-results" role="listbox">
        {commandMode && matched.length === 0 && <div className="empty inline" style={{ padding: 12 }}>Nenhuma ação com “{q.slice(1).trim()}”.</div>}
        {commandMode &&
          matched.map((c, i) => (
            <button
              key={c.id}
              ref={i === sel ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
              role="option"
              aria-selected={i === sel}
              className={`palette-item ${i === sel ? "sel" : ""}`}
              onMouseEnter={() => setSel(i)}
              onClick={() => void run(c)}
            >
              <span className="ic">{c.action.type === "go" ? <ChevronRight /> : <Zap />}</span>
              <span style={{ minWidth: 0, flex: 1 }}>
                <div className="pt">
                  {c.title}
                  {c.input ? "…" : ""}
                </div>
              </span>
              <span className="area">{c.group}</span>
            </button>
          ))}
        {!commandMode && !q.trim() && <div className="palette-group">Abertos recentemente</div>}
        {!commandMode && q.trim() && !busy && results.length === 0 && <div className="empty inline" style={{ padding: 12 }}>Nada encontrado para “{q}”.</div>}
        {!commandMode && results.map((r, i) => (
          <button
            key={`${r.ref.type}:${r.ref.id}`}
            role="option"
            aria-selected={i === sel}
            className={`palette-item ${i === sel ? "sel" : ""}`}
            onMouseEnter={() => setSel(i)}
            onClick={() => open(r)}
          >
            <span className="ic">
              <EntityIcon kind={r.kind} icon={r.icon} />
            </span>
            <span style={{ minWidth: 0, flex: 1 }}>
              <div className="pt" style={r.archived ? { color: "var(--c-text-3)" } : undefined}>
                {r.title || "Sem título"}
              </div>
              {r.snippet && (
                <div className="ps">
                  <Snippet text={r.snippet} />
                </div>
              )}
            </span>
            <span className="area">
              {KIND_LABEL[r.kind]}
              {r.archived ? (r.kind === "task" || r.kind === "deadline" ? " · concluído" : " · arquivado") : ""}
            </span>
          </button>
        ))}
      </div>
      <div className="palette-foot">
        <span>
          <kbd>↑</kbd> <kbd>↓</kbd> navegar
        </span>
        <span>
          <kbd>Enter</kbd> {commandMode ? "executar" : "abrir"}
        </span>
        <span>
          <kbd>Esc</kbd> fechar
        </span>
        <span style={{ marginLeft: "auto" }}>{commandMode ? "Ações · acentos são ignorados" : "Acentos são ignorados · busca por prefixo · > ações"}</span>
      </div>
    </Modal>
  );
}
