import { DayPicker } from "../../components/ui/DayPicker";
import { useState } from "react";
import { Clock, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteBlock, listBlocks, livedOn, Lived, saveBlock } from "../../db/repositories/rule";
import { useQuery } from "../../hooks/useQuery";
import { addDays, formatShortDate, formatWeekday, startOfWeek, today } from "../../lib/dates";
import { blockMinutes, blocksOn, overlapMinutes, plannedByKind, RULE_KIND_LABEL, RuleBlock, RuleKind } from "../../lib/rule";
import { formatMinutes } from "../../lib/timer";
import { useFeedback } from "../../state/feedback";
import { PageFrame } from "../../components/layout/PageFrame";
import { Empty } from "../../components/ui/States";
import { Modal } from "../../components/ui/Modal";

const KINDS: RuleKind[] = ["prayer", "study", "work", "rest", "other"];
const time = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/**
 * Regra de vida (Horário consagrado): os blocos planejados de cada dia e, ao lado, o que de fato
 * aconteceu segundo os registros. Embaixo, a semana: planejado × realizado por tipo.
 */
export function RulePage() {
  const { fail, confirm } = useFeedback();
  const t = today();
  const [date, setDate] = useState(t);
  const [editing, setEditing] = useState<Partial<RuleBlock> | null>(null);
  const { data: blocks = [] } = useQuery(listBlocks, [], ["settings"]);
  const { data: lived } = useQuery(() => livedOn(date), [date], ["study", "prayer", "tasks"]);
  const week = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(t), i));
  const { data: weekLived = [] } = useQuery(() => Promise.all(week.map(livedOn)), [week[0]], ["study", "prayer", "tasks"]);

  const dayBlocks = blocksOn(blocks, date);
  const planned = plannedByKind(blocks, week);
  const sum = (f: (l: Lived) => number) => weekLived.reduce((a, l) => a + f(l), 0);
  const prayerBlocks = week.reduce((a, d) => a + blocksOn(blocks, d).filter((b) => b.kind === "prayer").length, 0);

  return (
    <PageFrame crumbs={[{ label: "Início", to: "/" }, { label: "Horário consagrado", icon: <Clock size={15} /> }]}>
      <div className="page">
        <div className="page-body rule">
          <h1 className="page-title" style={{ marginTop: "var(--sp-10)" }}>
            Horário consagrado
          </h1>
          <p className="serif-text muted">A regra de vida: o dia como foi pensado, e ao lado o que os registros contam.</p>

          <div className="toolbar" style={{ margin: "16px 0" }}>
            <button className="btn ghost small" onClick={() => setDate(addDays(date, -1))}>
              ←
            </button>
            <span className="serif-title">
              {formatWeekday(date, "long")}, {formatShortDate(date)}
            </span>
            <button className="btn ghost small" onClick={() => setDate(addDays(date, 1))}>
              →
            </button>
            {date !== t && (
              <button className="btn ghost small" onClick={() => setDate(t)}>
                Hoje
              </button>
            )}
            <span className="grow" />
            <button className="btn small" onClick={() => setEditing({ kind: "prayer", start: "07:00", end: "07:30", days: "1111111", label: "" })}>
              <Plus /> Bloco
            </button>
          </div>

          {blocks.length === 0 ? (
            <Empty title="Nenhum bloco no horário." vignette={{ cover: "semana" }}>
              <p className="muted small">Desenhe um dia típico: oração, estudo, trabalho e descanso. O realizado aparece ao lado, a partir dos registros.</p>
              <button className="btn" style={{ marginTop: 12 }} onClick={() => setEditing({ kind: "prayer", start: "07:00", end: "07:30", days: "1111111", label: "" })}>
                <Plus /> Primeiro bloco
              </button>
            </Empty>
          ) : (
            <div className="rule-day">
              <div>
                <h2 className="section-sub">Planejado</h2>
                {dayBlocks.length === 0 && <p className="muted small">Nenhum bloco neste dia da semana.</p>}
                {dayBlocks.map((b) => (
                  <div key={b.id} className={`rule-block k-${b.kind}`}>
                    <span className="num">
                      {b.start}–{b.end}
                    </span>
                    <span className="grow">
                      {RULE_KIND_LABEL[b.kind]}
                      {b.label && <span className="muted"> · {b.label}</span>}
                    </span>
                    {b.kind === "study" && lived && (
                      <span className="muted small num">{formatMinutes(lived.study.reduce((a, s) => a + overlapMinutes(b, date, s.startedAt, s.endedAt), 0))} dentro</span>
                    )}
                    <button className="icon-btn small" title="Editar" onClick={() => setEditing(b)}>
                      <Pencil />
                    </button>
                    <button
                      className="icon-btn small"
                      title="Excluir"
                      onClick={async () => (await confirm({ title: "Excluir bloco?", body: `${b.start}–${b.end} ${RULE_KIND_LABEL[b.kind]}`, confirmLabel: "Excluir", danger: true })) && deleteBlock(b.id).catch(fail)}
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
              </div>
              <div>
                <h2 className="section-sub">Aconteceu</h2>
                {lived && !lived.study.length && !lived.prayers.length && !lived.tasks.length && <p className="muted small">Nenhum registro neste dia.</p>}
                {lived?.prayers.map((p) => (
                  <div key={p.name} className="rule-block k-prayer">
                    <span className="num">{p.time ?? "—"}</span>
                    <span className="grow">{p.name}</span>
                  </div>
                ))}
                {lived?.study.map((s) => (
                  <div key={s.startedAt} className="rule-block k-study">
                    <span className="num">
                      {time(s.startedAt)}–{time(s.endedAt)}
                    </span>
                    <span className="grow">Estudo{s.subject ? ` · ${s.subject}` : ""}</span>
                    <span className="muted small num">{formatMinutes(s.minutes)}</span>
                  </div>
                ))}
                {lived?.tasks.map((x) => (
                  <div key={x.doneAt + x.title} className="rule-block k-work">
                    <span className="num">{time(x.doneAt)}</span>
                    <span className="grow">Tarefa concluída · {x.title}</span>
                  </div>
                ))}
                <p className="faint small" style={{ marginTop: 8 }}>
                  Fontes: cronômetro de estudos, rotina de oração marcada e tarefas concluídas. O descanso não é medido.
                </p>
              </div>
            </div>
          )}

          {blocks.length > 0 && (
            <>
              <h2 className="section-sub">Esta semana</h2>
              <table className="ledger">
                <thead>
                  <tr>
                    <th>Tipo</th>
                    <th className="num">Planejado</th>
                    <th>Realizado (dos registros)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Oração</td>
                    <td className="num">{formatMinutes(planned.prayer)} · {prayerBlocks} blocos</td>
                    <td>{sum((l) => l.prayers.length)} práticas da rotina marcadas</td>
                  </tr>
                  <tr>
                    <td>Estudo</td>
                    <td className="num">{formatMinutes(planned.study)}</td>
                    <td>{formatMinutes(sum((l) => l.study.reduce((a, s) => a + s.minutes, 0)))} no cronômetro</td>
                  </tr>
                  <tr>
                    <td>Trabalho</td>
                    <td className="num">{formatMinutes(planned.work)}</td>
                    <td>{sum((l) => l.tasks.length)} {sum((l) => l.tasks.length) === 1 ? "tarefa concluída" : "tarefas concluídas"}</td>
                  </tr>
                  <tr>
                    <td>Descanso</td>
                    <td className="num">{formatMinutes(planned.rest)}</td>
                    <td className="muted">não medido</td>
                  </tr>
                  {planned.other > 0 && (
                    <tr>
                      <td>Outro</td>
                      <td className="num">{formatMinutes(planned.other)}</td>
                      <td className="muted">não medido</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </>
          )}
        </div>
      </div>
      {editing && <BlockDialog block={editing} onClose={() => setEditing(null)} />}
    </PageFrame>
  );
}

function BlockDialog({ block, onClose }: { block: Partial<RuleBlock>; onClose: () => void }) {
  const { fail } = useFeedback();
  const [b, setB] = useState({ kind: "prayer" as RuleKind, label: "", start: "07:00", end: "07:30", days: "1111111", ...block });
  const save = () =>
    saveBlock(b).then(onClose, fail);
  return (
    <Modal
      title={block.id ? "Editar bloco" : "Novo bloco"}
      onClose={onClose}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" onClick={save}>
            Salvar
          </button>
        </>
      }
    >
      <div className="field">
        <label>Tipo</label>
        <div className="seg" style={{ width: "fit-content", height: 30 }}>
          {KINDS.map((k) => (
            <button key={k} className={b.kind === k ? "on" : ""} onClick={() => setB({ ...b, kind: k })}>
              {RULE_KIND_LABEL[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Nome (opcional)</label>
        <input className="input" maxLength={80} value={b.label} onChange={(e) => setB({ ...b, label: e.target.value })} placeholder="Ex.: Laudes e meditação" />
      </div>
      <div className="field" style={{ flexDirection: "row", gap: 12 }}>
        <label>
          Início <input className="input" type="time" value={b.start} onChange={(e) => setB({ ...b, start: e.target.value })} />
        </label>
        <label>
          Fim <input className="input" type="time" value={b.end} onChange={(e) => setB({ ...b, end: e.target.value })} />
        </label>
        <span className="muted small" style={{ alignSelf: "end" }}>
          {formatMinutes(blockMinutes(b))}
        </span>
      </div>
      <div className="field">
        <label>Dias</label>
        <DayPicker value={b.days} onChange={(days) => setB({ ...b, days })} />
      </div>
    </Modal>
  );
}
