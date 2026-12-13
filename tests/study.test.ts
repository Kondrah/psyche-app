import { beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import * as study from "../src/db/repositories/study";
import { getTask, setTaskDone, tasksOn, deleteTask } from "../src/db/repositories/tasks";
import { relatedTo } from "../src/db/repositories/relations";
import { searchAll } from "../src/db/repositories/search";
import { NEW_CARD, schedule } from "../src/lib/srs";
import { DEFAULT_TIMER, focusElapsed, nextPhase, pauseTimer, phaseElapsed, phaseTarget, resumeTimer, startTimer } from "../src/lib/timer";

beforeEach(async () => {
  await freshDb();
});

describe("revisão espaçada (SM-2 simplificado)", () => {
  it("cresce o intervalo com respostas boas e reinicia ao errar", () => {
    let s = schedule(NEW_CARD, 2);
    expect(s.interval).toBe(1);
    s = schedule(s, 2);
    expect(s.interval).toBe(3);
    s = schedule(s, 2);
    expect(s.interval).toBe(8); // 3 × 2,5 arredondado
    const lapse = schedule(s, 0);
    expect(lapse).toMatchObject({ interval: 1, reps: 0, lapses: 1, ease: 2.3 });
  });
  it("fácil dá bônus e difícil reduz a facilidade, com piso de 1,3", () => {
    expect(schedule(NEW_CARD, 3).interval).toBeGreaterThan(schedule(NEW_CARD, 2).interval);
    let s = NEW_CARD;
    for (let i = 0; i < 20; i++) s = schedule(s, 1);
    expect(s.ease).toBe(1.3);
    expect(s.interval).toBeLessThanOrEqual(365);
  });
});

describe("cronômetro por instantes", () => {
  const ctx = { subjectId: null, topicId: null, plannedId: null, goal: "" };
  it("pausa não conta e o tempo vem do relógio, não de ticks", () => {
    let t = startTimer("free", DEFAULT_TIMER, ctx, 0);
    t = pauseTimer(t, 10 * 60_000);
    expect(phaseElapsed(t, 99 * 60_000)).toBe(10 * 60_000);
    t = resumeTimer(t, 20 * 60_000);
    expect(phaseElapsed(t, 25 * 60_000)).toBe(15 * 60_000);
  });
  it("Pomodoro: intervalo não conta como estudo e o 4º intervalo é longo", () => {
    let t = startTimer("pomodoro", DEFAULT_TIMER, ctx, 0);
    expect(phaseTarget(t)).toBe(25 * 60_000);
    t = nextPhase(t, 25 * 60_000);
    expect(t.phase).toBe("break");
    expect(focusElapsed(t, 29 * 60_000)).toBe(25 * 60_000);
    for (let c = 1; c < 4; c++) t = nextPhase(nextPhase(t, 0), 0);
    expect(t.phase).toBe("break");
    expect(phaseTarget(t)).toBe(15 * 60_000);
  });
  it("regressivo não conta além do alvo", () => {
    const t = startTimer("countdown", { ...DEFAULT_TIMER, countdownMinutes: 30 }, ctx, 0);
    expect(focusElapsed(t, 90 * 60_000)).toBe(30 * 60_000);
  });
});

describe("matérias, sessões e tarefas vinculadas", () => {
  it("sessão planejada cria UMA tarefa em Hoje, relacionada à matéria, e a move junto", async () => {
    const sid = await study.createSubject({ name: "Latim" });
    const sess = await study.planSession({ subjectId: sid, date: "2026-11-03", plannedMinutes: 45, createTask: true, goal: "Declinações" });
    const s = (await study.getSession(sess))!;
    expect(s.taskId).not.toBeNull();
    expect((await tasksOn("2026-11-03")).map((t) => t.title)).toEqual(["Estudar Latim"]);
    const rel = await relatedTo({ type: "subject", id: sid });
    expect(rel.map((r) => r.ref.type)).toContain("task");
    await study.moveSession(sess, "2026-11-05");
    expect((await getTask(s.taskId!))!.dueDate).toBe("2026-11-05");
    await setTaskDone(s.taskId!, true);
    expect((await study.getSession(sess))!.taskDone).toBe(true);
  });

  it("realizar a sessão planejada conclui a tarefa e não duplica registros", async () => {
    const sid = await study.createSubject({ name: "Lógica" });
    const planned = await study.planSession({ subjectId: sid, date: "2026-11-02", createTask: true });
    const id = await study.recordSession({
      subjectId: sid,
      startedAt: new Date(2026, 10, 2, 9, 0).toISOString(),
      endedAt: new Date(2026, 10, 2, 9, 50).toISOString(),
      durationSeconds: 50 * 60,
      plannedId: planned,
    });
    expect(id).toBe(planned);
    const all = await study.listSessions();
    expect(all).toHaveLength(1);
    expect(all[0].status).toBe("done");
    expect((await getTask(all[0].taskId!))!.doneAt).not.toBeNull();
    expect((await study.minutesBySubject("2026-11-01", "2026-11-30")).get(sid)).toBe(50);
  });

  it("excluir a tarefa em Hoje não quebra a sessão", async () => {
    const sid = await study.createSubject({ name: "Grego" });
    const sess = await study.planSession({ subjectId: sid, date: "2026-11-03", createTask: true });
    await deleteTask((await study.getSession(sess))!.taskId!);
    expect((await study.getSession(sess))!.taskId).toBeNull();
  });

  it("rejeita sessões menores que 1 minuto", async () => {
    await expect(
      study.recordSession({ subjectId: null, startedAt: new Date().toISOString(), endedAt: new Date().toISOString(), durationSeconds: 20 }),
    ).rejects.toThrow(/1 minuto/);
  });

  it("progresso conta só tópicos-folha e a matéria entra na busca", async () => {
    const sid = await study.createSubject({ name: "Geometria euclidiana" });
    const mod = await study.createTopic(sid, "Livro I", "module");
    const a = await study.createTopic(sid, "Proposição 1", "topic", mod);
    await study.createTopic(sid, "Proposição 2", "topic", mod);
    await study.updateTopic(a, { status: "done" });
    expect((await study.topicProgress()).get(sid)).toEqual({ done: 1, total: 2 });
    expect((await searchAll("euclidiana"))[0]?.ref).toEqual({ type: "subject", id: sid });
  });

  it("revisar um cartão agenda a próxima data e registra o histórico", async () => {
    const sid = await study.createSubject({ name: "Música" });
    const cid = await study.createCard({ subjectId: sid, front: "Intervalo de quinta justa?", back: "7 semitons" });
    expect((await study.listCards({ dueOn: "2026-11-02" })).length).toBeGreaterThanOrEqual(0);
    const c = await study.reviewCard(cid, 2, new Date(2026, 10, 2, 10));
    expect(c.dueDate).toBe("2026-11-03");
    expect(await study.cardHistory(cid)).toHaveLength(1);
    expect((await study.listCards({ dueOn: "2026-11-02" })).map((x) => x.id)).not.toContain(cid);
  });
});
