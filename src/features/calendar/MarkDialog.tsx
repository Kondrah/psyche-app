import { useState } from "react";
import { Trash2 } from "lucide-react";
import { deleteMark, Mark, MARK_COLORS, MarkColor, saveMark } from "../../db/repositories/calendar";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";

const COLOR_LABEL: Record<MarkColor, string> = { gold: "Dourado", red: "Vermelho", green: "Verde", blue: "Azul", violet: "Violeta" };

/** Criar, editar ou excluir uma data marcada no Calendário. */
export function MarkDialog({ mark, date: initial, onClose, onSaved }: { mark?: Mark; date: string; onClose: () => void; onSaved: (date: string) => void }) {
  const { fail, confirm } = useFeedback();
  const [title, setTitle] = useState(mark?.title ?? "");
  const [date, setDate] = useState(initial);
  const [yearly, setYearly] = useState(mark?.yearly ?? false);
  const [color, setColor] = useState<MarkColor>(mark?.color ?? "gold");
  const [notes, setNotes] = useState(mark?.notes ?? "");
  const ready = !!title.trim() && !!date;

  const save = () => saveMark({ id: mark?.id, title, date, yearly, color, notes }).then(() => onSaved(date), (e) => fail(e, "Não foi possível salvar a data"));
  const remove = async () => {
    if (!mark) return;
    const body = `“${mark.title}” será excluída definitivamente${mark.yearly ? ", em todos os anos" : ""}.`;
    if (!(await confirm({ title: "Excluir data?", body, confirmLabel: "Excluir", danger: true }))) return;
    await deleteMark(mark.id).then(onClose, fail);
  };

  return (
    <Modal
      title={mark ? "Data marcada" : "Marcar data"}
      onClose={onClose}
      footer={
        <>
          {mark && (
            <button className="btn ghost" onClick={remove}>
              <Trash2 /> Excluir
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" disabled={!ready} onClick={save}>
            {mark ? "Salvar" : "Marcar"}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="mark-title">O que é</label>
        <input
          id="mark-title"
          className="input"
          autoFocus
          maxLength={200}
          value={title}
          placeholder="Ex.: Aniversário da mãe"
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && ready && save()}
        />
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="mark-date">Data</label>
          <input id="mark-date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label>Cor</label>
          <div className="cal-colors" role="radiogroup" aria-label="Cor">
            {MARK_COLORS.map((c) => (
              <button key={c} role="radio" aria-checked={c === color} aria-label={COLOR_LABEL[c]} title={COLOR_LABEL[c]} className={`cal-color ${c === color ? "on" : ""}`} onClick={() => setColor(c)}>
                <span className={`cal-dot c-${c}`} />
              </button>
            ))}
          </div>
        </div>
      </div>
      <label className="check" style={{ marginBottom: 12 }}>
        <input type="checkbox" checked={yearly} onChange={(e) => setYearly(e.target.checked)} /> Repetir todo ano (aniversários, comemorações)
      </label>
      <div className="field">
        <label htmlFor="mark-notes">Notas (opcional)</label>
        <textarea id="mark-notes" className="textarea" maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
    </Modal>
  );
}
