import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { sendNotification } from "@tauri-apps/plugin-notification";
import { getSetting, setSetting } from "../db/repositories/settings";
import { getSubject, listTopics, recordSession } from "../db/repositories/study";
import { createSessionNote } from "../db/repositories/links";
import { recordTimeEntry } from "../db/repositories/timeEntries";
import { getTask, setTaskDone as markTaskDone } from "../db/repositories/tasks";
import { useNavigate } from "react-router-dom";
import {
  focusElapsed,
  nextPhase,
  pauseTimer,
  phaseElapsed,
  phaseTarget,
  resumeTimer,
  startTimer,
  TimerConfig,
  TimerMode,
  TimerState,
  DEFAULT_TIMER,
  formatClock,
} from "../lib/timer";
import { ensureNotificationPermission } from "../services/reminders";
import { useFeedback } from "./feedback";
import { Modal } from "../components/ui/Modal";

/**
 * Cronômetro de estudos global: continua contando ao trocar de área, ao recarregar a interface
 * e até ao fechar o app, porque o estado (instantes de início e pausa) fica salvo no banco.
 */
const STATE_KEY = "study.timer";
const CONFIG_KEY = "study.timerConfig";

interface Ctx {
  state: TimerState | null;
  config: TimerConfig;
  setConfig: (c: TimerConfig) => void;
  start: (mode: TimerMode, ctx: { subjectId: string | null; topicId: string | null; plannedId: string | null; goal: string; taskId?: string | null }) => void;
  /** Foco numa tarefa qualquer: o mesmo cronômetro, e o tempo vai para a tarefa ao encerrar. */
  startTask: (task: { id: string; title: string }, mode?: TimerMode) => void;
  pause: () => void;
  resume: () => void;
  skipPhase: () => void;
  finish: () => void;
  discard: () => void;
  update: (patch: Partial<Pick<TimerState, "subjectId" | "topicId" | "goal">>) => void;
  focusMode: boolean;
  setFocusMode: (v: boolean) => void;
}

const TimerCtx = createContext<Ctx | null>(null);
/**
 * O "tique" do relógio fica num contexto à parte: só quem mostra o tempo correndo (`useTimerNow`,
 * `TimerClock`) redesenha duas vezes por segundo. A barra lateral, a agenda e as telas de Estudos
 * usam `useStudyTimer`, que só muda quando o cronômetro muda de estado.
 */
const NowCtx = createContext<number>(0);

export function StudyTimerProvider({ children }: { children: ReactNode }) {
  const { fail } = useFeedback();
  const [state, setState] = useState<TimerState | null>(null);
  const [config, setConfigState] = useState<TimerConfig>(DEFAULT_TIMER);
  const [now, setNow] = useState(Date.now());
  const [finishing, setFinishing] = useState<{ state: TimerState; endedAt: number } | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const notifiedPhase = useRef<string | null>(null);

  useEffect(() => {
    getSetting<TimerState | null>(STATE_KEY, null).then(setState, fail);
    getSetting<TimerConfig>(CONFIG_KEY, DEFAULT_TIMER).then((c) => setConfigState({ ...DEFAULT_TIMER, ...c }), fail);
  }, [fail]);

  const persist = useCallback(
    (s: TimerState | null) => {
      setState(s);
      setSetting(STATE_KEY, s).catch(fail);
    },
    [fail],
  );

  // O relógio da tela só serve para redesenhar; os valores vêm sempre de Date.now().
  useEffect(() => {
    if (!state?.runningSince) return;
    const h = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(h);
  }, [state?.runningSince]);

  // Aviso ao fim de cada fase (uma vez por fase). Com a janela em segundo plano o aviso pode
  // atrasar alguns segundos, mas o tempo registrado continua exato.
  useEffect(() => {
    if (!state?.runningSince) return;
    const target = phaseTarget(state);
    if (target == null || phaseElapsed(state, now) < target) return;
    const key = `${state.sessionStartedAt}:${state.cycle}:${state.phase}`;
    if (notifiedPhase.current === key) return;
    notifiedPhase.current = key;
    const body =
      state.mode === "countdown"
        ? "Tempo da sessão concluído."
        : state.phase === "focus"
          ? "Hora do intervalo."
          : "Intervalo encerrado. Retome o estudo quando quiser.";
    ensureNotificationPermission()
      .then((ok) => ok && sendNotification({ title: "Psyché · Estudos", body }))
      .catch(() => undefined);
    // Pomodoro avança para a fase seguinte; o regressivo pausa no alvo. Se o app ficou fechado
    // além do fim da fase, pausa ali em vez de encadear fases que ninguém acompanhou.
    const overshoot = phaseElapsed(state, now) - target;
    const endAt = state.runningSince + (target - state.accumulatedMs);
    if (state.mode === "pomodoro" && overshoot < 60_000) persist(nextPhase(state, endAt));
    else persist(pauseTimer(state, endAt));
  }, [now, state, persist]);

  const ctx = useMemo<Ctx>(
    () => ({
    state,
    config,
    setConfig: (c) => {
      setConfigState(c);
      setSetting(CONFIG_KEY, c).catch(fail);
    },
    start: (mode, c) => {
      notifiedPhase.current = null;
      setNow(Date.now());
      persist(startTimer(mode, config, c));
    },
    startTask: (task, mode = "pomodoro") => {
      notifiedPhase.current = null;
      setNow(Date.now());
      persist(startTimer(mode, config, { subjectId: null, topicId: null, plannedId: null, goal: task.title, taskId: task.id }));
    },
    pause: () => state && persist(pauseTimer(state)),
    resume: () => {
      setNow(Date.now());
      if (state) persist(resumeTimer(state));
    },
    skipPhase: () => state && persist(nextPhase(state)),
    finish: () => {
      if (!state) return;
      const endedAt = Date.now();
      persist(pauseTimer(state, endedAt));
      setFinishing({ state: pauseTimer(state, endedAt), endedAt });
    },
    discard: () => {
      persist(null);
      setFocusMode(false);
    },
    update: (patch) => state && persist({ ...state, ...patch }),
    focusMode,
    setFocusMode,
  }),
    [state, config, focusMode, persist, fail],
  );

  return (
    <TimerCtx.Provider value={ctx}>
      <NowCtx.Provider value={now}>{children}</NowCtx.Provider>
      {finishing && (
        <FinishDialog
          state={finishing.state}
          endedAt={finishing.endedAt}
          onCancel={() => setFinishing(null)}
          onSaved={() => {
            setFinishing(null);
            setFocusMode(false);
            persist(null);
          }}
        />
      )}
    </TimerCtx.Provider>
  );
}

export function useStudyTimer(): Ctx {
  const c = useContext(TimerCtx);
  if (!c) throw new Error("useStudyTimer fora do provider");
  return c;
}

/** Instante atual, atualizado enquanto o cronômetro corre. Use só em quem exibe o tempo. */
export const useTimerNow = (): number => useContext(NowCtx);

/** Tempo de estudo efetivo da sessão em curso, redesenhado sozinho. */
export function TimerClock() {
  const { state } = useStudyTimer();
  const now = useTimerNow();
  return state ? <>{formatClock(focusElapsed(state, now))}</> : null;
}

/** Ao encerrar: confirma a duração efetiva, permite anotar e marcar o tópico como concluído. */
function FinishDialog({ state, endedAt, onCancel, onSaved }: { state: TimerState; endedAt: number; onCancel: () => void; onSaved: () => void }) {
  const { fail, toast, confirm } = useFeedback();
  const measured = Math.round(focusElapsed(state, endedAt) / 60_000);
  const [minutes, setMinutes] = useState(measured);
  const [notes, setNotes] = useState("");
  const [topicDone, setTopicDone] = useState(false);
  const [taskDone, setTaskDone] = useState(false);
  const forTask = !!state.taskId;
  const [names, setNames] = useState<{ subject: string; topic: string | null }>({ subject: "", topic: null });

  useEffect(() => {
    (async () => {
      if (state.taskId) {
        const t = await getTask(state.taskId);
        setNames({ subject: t?.title ?? state.goal ?? "Tarefa", topic: t?.projectTitle ?? null });
        return;
      }
      const s = state.subjectId ? await getSubject(state.subjectId) : null;
      const t = state.topicId && state.subjectId ? (await listTopics(state.subjectId)).find((x) => x.id === state.topicId) : null;
      setNames({ subject: s?.name ?? "Sem matéria", topic: t?.title ?? null });
    })().catch(fail);
  }, [state, fail]);

  const navigate = useNavigate();
  const save = async (withNote = false) => {
    if (forTask) {
      try {
        await recordTimeEntry({
          taskId: state.taskId!,
          startedAt: new Date(state.sessionStartedAt).toISOString(),
          endedAt: new Date(endedAt).toISOString(),
          seconds: minutes * 60,
          notes,
        });
        if (taskDone) await markTaskDone(state.taskId!, true);
        onSaved();
        toast(`${minutes} min registrados na tarefa${taskDone ? ", concluída" : ""}.`, "ok");
      } catch (e) {
        fail(e, "Não foi possível registrar");
      }
      return;
    }
    try {
      const id = await recordSession({
        subjectId: state.subjectId,
        topicId: state.topicId,
        startedAt: new Date(state.sessionStartedAt).toISOString(),
        endedAt: new Date(endedAt).toISOString(),
        durationSeconds: minutes * 60,
        mode: state.mode,
        notes,
        goal: state.goal,
        plannedId: state.plannedId,
        topicDone,
      });
      onSaved();
      if (withNote) {
        // "Registrar o que aprendeu": página no caderno da matéria, ligada a ela.
        const pageId = await createSessionNote(id);
        toast(`Sessão de ${minutes} min registrada. Escreva o que aprendeu.`, "ok");
        navigate(`/item/${pageId}`);
      } else toast(`Sessão de ${minutes} min registrada.`, "ok");
    } catch (e) {
      fail(e, "Não foi possível registrar");
    }
  };

  const drop = async () => {
    if (await confirm({ title: "Descartar a sessão?", body: "O tempo cronometrado não será registrado.", confirmLabel: "Descartar", danger: true })) onSaved();
  };

  return (
    <Modal
      title="Encerrar sessão"
      onClose={onCancel}
      footer={
        <>
          <button className="btn ghost" onClick={drop}>
            Descartar
          </button>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onCancel}>
            Continuar estudando
          </button>
          <button className="btn" onClick={() => save(false)}>
            Registrar
          </button>
          {!forTask && (
            <button className="btn primary" onClick={() => save(true)} title="Registra a sessão e abre uma página no caderno da matéria, já com data, tópico e duração">
              Registrar e anotar
            </button>
          )}
        </>
      }
    >
      <p>
        <b>{names.subject}</b>
        {names.topic ? ` · ${names.topic}` : ""}. Tempo efetivo medido: <span className="mono">{formatClock(focusElapsed(state, endedAt))}</span>
        {state.mode === "pomodoro" ? " (só os blocos de foco, sem intervalos)" : ""}.
      </p>
      <div className="field-row">
        <div className="field">
          <label>Minutos a registrar</label>
          <input className="input mono" type="number" min={1} max={960} value={minutes} onChange={(e) => setMinutes(Math.max(0, Number(e.target.value)))} />
        </div>
      </div>
      <div className="field">
        <label>Observações da sessão</label>
        <textarea className="textarea" autoFocus value={notes} placeholder="O que foi estudado, dúvidas, próximos passos…" onChange={(e) => setNotes(e.target.value)} />
      </div>
      {forTask && (
        <label className="check">
          <input type="checkbox" checked={taskDone} onChange={(e) => setTaskDone(e.target.checked)} /> Marcar a tarefa como concluída
        </label>
      )}
      {state.topicId && (
        <label className="check">
          <input type="checkbox" checked={topicDone} onChange={(e) => setTopicDone(e.target.checked)} /> Marcar o tópico como concluído
        </label>
      )}
    </Modal>
  );
}
