import { useEffect, useState } from "react";
import { Layers } from "lucide-react";
import { cardDraftFromRecord, createCardFromRecord, CardDraft } from "../../db/repositories/links";
import { listSubjects } from "../../db/repositories/study";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";

/** "Criar cartão de revisão" a partir de um conceito, citação ou pergunta do Conhecimento. */
export function CardFromRecord({ itemId }: { itemId: string }) {
  const { fail, toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<CardDraft | null>(null);
  const [subjectId, setSubjectId] = useState("");
  const { data: subjects = [] } = useQuery(() => listSubjects(), [], ["study"]);

  useEffect(() => {
    if (open) cardDraftFromRecord(itemId).then(setDraft, fail);
  }, [open, itemId, fail]);
  useEffect(() => {
    if (!subjectId && subjects[0]) setSubjectId(subjects[0].id);
  }, [subjects, subjectId]);

  const create = async () => {
    if (!draft) return;
    try {
      if (!subjectId) throw new Error("Crie antes uma matéria em Estudos: o cartão é revisado dentro dela.");
      await createCardFromRecord(itemId, subjectId, draft);
      toast("Cartão criado. Ele aparece na Revisão de Estudos a partir de hoje.", "ok");
      setOpen(false);
    } catch (e) {
      fail(e, "Cartão não criado");
    }
  };

  return (
    <>
      <button className="btn small ghost" onClick={() => setOpen(true)} title="Transforma este registro num cartão de revisão espaçada">
        <Layers /> Criar cartão de revisão
      </button>
      {open && draft && (
        <Modal
          title="Cartão de revisão"
          onClose={() => setOpen(false)}
          footer={
            <>
              <span style={{ flex: 1 }} />
              <button className="btn ghost" onClick={() => setOpen(false)}>
                Cancelar
              </button>
              <button className="btn primary" onClick={create}>
                Criar cartão
              </button>
            </>
          }
        >
          <div className="field">
            <label>Matéria</label>
            <select className="select" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              {subjects.length === 0 && <option value="">Nenhuma matéria em Estudos</option>}
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Frente (pergunta)</label>
            <textarea className="textarea serif-text" value={draft.front} onChange={(e) => setDraft({ ...draft, front: e.target.value })} />
          </div>
          <div className="field">
            <label>Verso (resposta)</label>
            <textarea className="textarea serif-text" style={{ minHeight: 100 }} value={draft.back} onChange={(e) => setDraft({ ...draft, back: e.target.value })} />
          </div>
          <p className="faint small">O verso termina com um link para este registro. Ajuste o texto antes de criar.</p>
        </Modal>
      )}
    </>
  );
}
