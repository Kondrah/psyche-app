import { useState } from "react";
import { Bell, Check, Pencil, Plus, Trash2 } from "lucide-react";
import { PRAYERS } from "../../content/prayers";
import { createRoutine, deleteRoutine, listRoutines, Routine, RoutineInput, routineLog, scheduledOn, setRoutineActive, setRoutineDone, updateRoutine } from "../../db/repositories/prayer";
import { useQuery } from "../../hooks/useQuery";
import { addDays, formatWeekday, today } from "../../lib/dates";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";
import { Empty } from "../../components/ui/States";
import { DayPicker, dayLetters } from "../../components/ui/DayPicker";

const SUGGESTIONS = ["Oração da manhã", "Leitura espiritual", "Rosário", "Exame de consciência", "Oração da noite", "Ângelus"];

/**
 * Rotina de oração: práticas com dias e horário opcionais, lembretes do Windows opcionais e uma
 * grade das últimas duas semanas. Sem sequências, pontos ou cobranças: o objetivo é apoiar a
 * constância, não medir a vida espiritual.
 */
export function RoutineView() {
  const { fail, confirm } = useFeedback();
  const [editing, setEditing] = useState<Routine | "new" | null>(null);
  const t = today();
  const days = Array.from({ length: 14 }, (_, i) => addDays(t, i - 13));
  const { data: routines = [] } = useQuery(() => listRoutines(true), [], ["prayer"]);
  const { data: log = new Set<string>() } = useQuery(() => routineLog(days[0], t), [t], ["prayer"]);

  return (
    <>
      <div className="section-sub" style={{ marginTop: 0 }}>
        Práticas
        <span className="grow" />
        <button className="btn ghost small" onClick={() => setEditing("new")}>
          <Plus /> Nova prática
        </button>
      </div>
      {routines.length === 0 && (
        <Empty title="Nenhuma prática na rotina." vignette={{ cover: "oracoes", at: [30, 50] }}>
          <p className="muted small">Exemplos: {SUGGESTIONS.join(", ")}.</p>
        </Empty>
      )}
      {routines.length > 0 && (
        <table className="ledger routine-grid">
          <thead>
            <tr>
              <th>Prática</th>
              {days.map((d) => (
                <th key={d} className={`rg-day ${d === t ? "today" : ""}`} title={d}>
                  {formatWeekday(d).slice(0, 1)}
                  <br />
                  <span className="mono">{Number(d.slice(8))}</span>
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {routines.map((r) => (
              <tr key={r.id} className={`static ${r.active ? "" : "planned"}`}>
                <td>
                  <div className="rg-name">
                    {r.name}
                    {r.reminder && <Bell size={11} className="faint" aria-label="Com lembrete" />}
                  </div>
                  <div className="muted small">
                    {r.time ?? "sem horário"} · {dayLetters(r.days)}
                    {!r.active && " · pausada"}
                  </div>
                </td>
                {days.map((d) => {
                  const planned = scheduledOn(r, d);
                  const done = log.has(`${r.id}:${d}`);
                  return (
                    <td key={d} className="rg-cell">
                      <button
                        className={`check-circle ${done ? "on" : ""} ${planned ? "" : "off"}`}
                        title={`${d.split("-").reverse().join("/")}${planned ? "" : " (não previsto)"}`}
                        onClick={() => setRoutineDone(r.id, d, !done).catch(fail)}
                      >
                        {done && <Check size={11} />}
                      </button>
                    </td>
                  );
                })}
                <td className="num">
                  <button className="icon-btn small" title="Editar" onClick={() => setEditing(r)}>
                    <Pencil />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted small" style={{ marginTop: 12 }}>
        Marque o que foi rezado, inclusive em dias passados. Os lembretes são notificações do Windows enviadas com o Psyché aberto, no horário
        definido (até 3 horas depois, se o app for aberto mais tarde), e podem ser desligados em Configurações.
      </p>
      {editing && (
        <RoutineDialog
          routine={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onDelete={async (r) => {
            if (await confirm({ title: `Excluir “${r.name}”?`, body: "O histórico desta prática também será apagado. Para guardá-lo, pause a prática.", confirmLabel: "Excluir", danger: true })) {
              await deleteRoutine(r.id).catch(fail);
              setEditing(null);
            }
          }}
        />
      )}
    </>
  );
}

function RoutineDialog({ routine, onClose, onDelete }: { routine: Routine | null; onClose: () => void; onDelete: (r: Routine) => void }) {
  const { fail, toast } = useFeedback();
  const [f, setF] = useState<RoutineInput>(routine ?? { name: "", prayerRef: null, time: null, days: "1111111", reminder: false });
  const save = async () => {
    try {
      if (routine) await updateRoutine(routine.id, f);
      else await createRoutine(f);
      toast("Rotina salva.", "ok");
      onClose();
    } catch (e) {
      fail(e, "Não foi possível salvar");
    }
  };
  return (
    <Modal
      title={routine ? "Prática" : "Nova prática"}
      onClose={onClose}
      footer={
        <>
          {routine && (
            <>
              <button className="btn ghost" onClick={() => onDelete(routine)}>
                <Trash2 /> Excluir
              </button>
              <button className="btn ghost" onClick={() => setRoutineActive(routine.id, !routine.active).then(onClose, fail)}>
                {routine.active ? "Pausar" : "Reativar"}
              </button>
            </>
          )}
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
        <label>Nome</label>
        <input className="input" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} list="routine-suggestions" placeholder="Ex.: Oração da manhã" />
        <datalist id="routine-suggestions">
          {SUGGESTIONS.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </div>
      <div className="field">
        <label>Dias</label>
        <DayPicker value={f.days} onChange={(days) => setF({ ...f, days })} />
      </div>
      <div className="field-row">
        <div className="field">
          <label>Horário (opcional)</label>
          <input className="input" type="time" value={f.time ?? ""} onChange={(e) => setF({ ...f, time: e.target.value || null, reminder: e.target.value ? f.reminder : false })} />
        </div>
        <div className="field">
          <label>Oração associada (opcional)</label>
          <select className="select" value={f.prayerRef ?? ""} onChange={(e) => setF({ ...f, prayerRef: e.target.value || null })}>
            <option value="">—</option>
            {PRAYERS.map((p) => (
              <option key={p.key} value={`builtin:${p.key}`}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={f.reminder} disabled={!f.time} onChange={(e) => setF({ ...f, reminder: e.target.checked })} /> Lembrar no horário (notificação do Windows)
      </label>
    </Modal>
  );
}
