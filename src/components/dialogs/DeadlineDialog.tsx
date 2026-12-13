import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { PRIORITY_LABEL } from "../../config/areas";
import { createDeadline, deleteDeadline, getDeadline, setDeadlineDone, updateDeadline } from "../../db/repositories/deadlines";
import { linkEntities } from "../../db/repositories/relations";
import { addDays, today } from "../../lib/dates";
import { useFeedback } from "../../state/feedback";
import { EntityRef, Priority } from "../../types/models";
import { TagEditor } from "../page/TagEditor";
import { RelationsPanel } from "../relations/RelationsPanel";
import { Modal } from "../ui/Modal";

export const REMINDER_OPTIONS: { label: string; value: number | null }[] = [
  { label: "Sem lembrete", value: null },
  { label: "No horário", value: 0 },
  { label: "15 min antes", value: 15 },
  { label: "1 hora antes", value: 60 },
  { label: "1 dia antes", value: 1440 },
  { label: "2 dias antes", value: 2880 },
  { label: "1 semana antes", value: 10080 },
];

interface Form {
  title: string;
  date: string;
  time: string;
  description: string;
  priority: Priority;
  remind: number | null;
  done: boolean;
}

interface Props {
  id: string | null;
  defaultDueAt?: string;
  relateTo?: EntityRef;
  onClose: () => void;
}

export function DeadlineDialog({ id, defaultDueAt, relateTo, onClose }: Props) {
  const { fail, confirm, toast } = useFeedback();
  const [form, setForm] = useState<Form | null>(
    id
      ? null
      : {
          title: "",
          date: defaultDueAt?.slice(0, 10) ?? addDays(today(), 7),
          time: defaultDueAt?.slice(11, 16) ?? "18:00",
          description: "",
          priority: 2,
          remind: 1440,
          done: false,
        },
  );

  useEffect(() => {
    if (!id) return;
    getDeadline(id)
      .then((d) => {
        if (!d) return onClose();
        setForm({
          title: d.title,
          date: d.dueAt.slice(0, 10),
          time: d.dueAt.slice(11, 16),
          description: d.description,
          priority: d.priority,
          remind: d.remindMinutesBefore,
          done: !!d.doneAt,
        });
      })
      .catch(fail);
    // Carrega apenas quando o id muda; `onClose` é recriado a cada render do pai.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!form) return null;
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });

  const save = async () => {
    try {
      const dueAt = `${form.date}T${form.time || "00:00"}`;
      if (id) {
        await updateDeadline(id, { title: form.title, description: form.description, dueAt, priority: form.priority, remindMinutesBefore: form.remind });
        await setDeadlineDone(id, form.done);
      } else {
        const d = await createDeadline({ title: form.title, description: form.description, dueAt, priority: form.priority, remindMinutesBefore: form.remind });
        if (relateTo) await linkEntities({ type: "deadline", id: d.id }, relateTo);
        toast("Prazo registrado.", "ok");
      }
      onClose();
    } catch (e) {
      fail(e, "Não foi possível salvar o prazo");
    }
  };

  const remove = async () => {
    if (!id) return;
    if (!(await confirm({ title: "Excluir prazo?", body: `“${form.title}” será excluído definitivamente.`, confirmLabel: "Excluir", danger: true }))) return;
    await deleteDeadline(id).catch(fail);
    onClose();
  };

  return (
    <Modal
      title={id ? "Prazo" : "Novo prazo"}
      onClose={onClose}
      wide
      footer={
        <>
          {id && (
            <button className="btn ghost" onClick={remove}>
              <Trash2 /> Excluir
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" onClick={save} disabled={!form.title.trim() || !form.date}>
            {id ? "Salvar" : "Criar prazo"}
          </button>
        </>
      }
    >
      <div className="field">
        <label>Título</label>
        <input className="input" autoFocus value={form.title} placeholder="Ex.: Entrega do trabalho de Lógica" onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div className="field-row">
        <div className="field">
          <label>Data</label>
          <input className="input" type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} />
        </div>
        <div className="field">
          <label>Hora</label>
          <input className="input" type="time" value={form.time} onChange={(e) => set({ time: e.target.value })} />
        </div>
        <div className="field">
          <label>Prioridade</label>
          <select className="select" value={form.priority} onChange={(e) => set({ priority: Number(e.target.value) as Priority })}>
            {PRIORITY_LABEL.map((l, i) => (
              <option key={i} value={i}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Lembrete</label>
          <select className="select" value={form.remind ?? ""} onChange={(e) => set({ remind: e.target.value === "" ? null : Number(e.target.value) })}>
            {REMINDER_OPTIONS.map((o) => (
              <option key={o.label} value={o.value ?? ""}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label>Descrição</label>
        <textarea className="textarea" value={form.description} onChange={(e) => set({ description: e.target.value })} />
      </div>
      {id && (
        <>
          <label className="check" style={{ marginBottom: 12 }}>
            <input type="checkbox" checked={form.done} onChange={(e) => set({ done: e.target.checked })} /> Concluído
          </label>
          <div className="meta" style={{ gridTemplateColumns: "100px 1fr" }}>
            <div className="meta-label">Tags</div>
            <TagEditor entity={{ type: "deadline", id }} />
          </div>
          <RelationsPanel entity={{ type: "deadline", id }} compact />
        </>
      )}
      {!id && <p className="faint" style={{ fontSize: 12 }}>Os lembretes são exibidos como notificações do Windows enquanto o Psyché estiver aberto.</p>}
    </Modal>
  );
}
