import { useState } from "react";
import { Archive, Check, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import {
  createIntention,
  deleteIntention,
  Intention,
  intentionLog,
  IntentionStatus,
  listIntentions,
  logIntentionPrayer,
  setIntentionStatus,
  updateIntention,
} from "../../db/repositories/prayer";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, today, isoToLocalDate } from "../../lib/dates";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";
import { Empty } from "../../components/ui/States";

const STATUS_LABEL: Record<IntentionStatus, string> = { open: "Em oração", answered: "Atendidas", archived: "Arquivadas" };

/**
 * Intenções de oração. "Atendida" e "arquivada" são só formas de organizar a lista; não são uma
 * avaliação da vida espiritual. Tudo fica neste computador.
 */
export function IntentionsView() {
  const { fail, toast, confirm } = useFeedback();
  const [status, setStatus] = useState<IntentionStatus>("open");
  const [editing, setEditing] = useState<Intention | "new" | null>(null);
  const { data: all = [] } = useQuery(() => listIntentions(), [], ["prayer"]);
  const list = all.filter((i) => i.status === status);
  const t = today();

  return (
    <>
      <div className="filters">
        <div className="seg">
          {(Object.keys(STATUS_LABEL) as IntentionStatus[]).map((s) => (
            <button key={s} className={status === s ? "on" : ""} onClick={() => setStatus(s)}>
              {STATUS_LABEL[s]} {all.filter((i) => i.status === s).length || ""}
            </button>
          ))}
        </div>
        <span className="grow" />
        <button className="btn small primary" onClick={() => setEditing("new")}>
          <Plus /> Nova intenção
        </button>
      </div>
      {list.length === 0 && (
        <Empty title={status === "open" ? "Nenhuma intenção em oração." : "Nada aqui."} vignette={status === "open" ? { cover: "oracoes" } : undefined}>
          {status === "open" && <p className="muted small">Registre pessoas, causas e pedidos que você deseja levar à oração.</p>}
        </Empty>
      )}
      <div className="intentions">
        {list.map((i) => (
          <article key={i.id} className="intention">
            <header>
              <h3 className="serif-title">{i.title}</h3>
              {i.category && <span className="badge">{i.category}</span>}
              <span className="grow" />
              <button className="icon-btn small" title="Editar" onClick={() => setEditing(i)}>
                <Pencil />
              </button>
            </header>
            {i.description && <p className="serif-text">{i.description}</p>}
            <div className="intention-foot">
              <span className="muted small">
                desde {formatShortDate(isoToLocalDate(i.createdAt))}
                {i.prayedCount ? ` · rezada ${i.prayedCount} ${i.prayedCount === 1 ? "vez" : "vezes"}, a última em ${formatShortDate(i.lastPrayed!)}` : ""}
                {i.closedAt ? ` · ${i.status === "answered" ? "atendida" : "arquivada"} em ${formatShortDate(isoToLocalDate(i.closedAt))}` : ""}
              </span>
              <span className="grow" />
              {i.status === "open" ? (
                <>
                  <button
                    className="btn ghost small"
                    disabled={i.lastPrayed === t}
                    onClick={() => logIntentionPrayer(i.id, t).then(() => toast("Registrado.", "ok"), fail)}
                  >
                    {i.lastPrayed === t ? "Rezada hoje" : "Rezei hoje"}
                  </button>
                  <button className="btn ghost small" onClick={() => setIntentionStatus(i.id, "answered").catch(fail)}>
                    <Check /> Atendida
                  </button>
                  <button className="btn ghost small" onClick={() => setIntentionStatus(i.id, "archived").catch(fail)}>
                    <Archive /> Arquivar
                  </button>
                </>
              ) : (
                <>
                  <button className="btn ghost small" onClick={() => setIntentionStatus(i.id, "open").catch(fail)}>
                    <RotateCcw /> Voltar à oração
                  </button>
                  <button
                    className="btn ghost small"
                    onClick={async () => {
                      if (await confirm({ title: "Excluir intenção?", body: "O registro e o histórico de orações dela serão apagados.", confirmLabel: "Excluir", danger: true }))
                        deleteIntention(i.id).catch(fail);
                    }}
                  >
                    <Trash2 />
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
      </div>
      {editing && <IntentionDialog intention={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function IntentionDialog({ intention, onClose }: { intention: Intention | null; onClose: () => void }) {
  const { fail, toast } = useFeedback();
  const [title, setTitle] = useState(intention?.title ?? "");
  const [description, setDescription] = useState(intention?.description ?? "");
  const [category, setCategory] = useState(intention?.category ?? "");
  const [notes, setNotes] = useState(intention?.notes ?? "");
  const { data: log = [] } = useQuery(async () => (intention ? intentionLog(intention.id) : []), [intention?.id], ["prayer"]);
  const save = async () => {
    try {
      const input = { title, description, category, notes };
      if (intention) await updateIntention(intention.id, input);
      else await createIntention(input);
      toast("Intenção salva.", "ok");
      onClose();
    } catch (e) {
      fail(e, "Não foi possível salvar");
    }
  };
  return (
    <Modal
      title={intention ? "Intenção" : "Nova intenção"}
      onClose={onClose}
      wide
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
      <div className="field-row">
        <div className="field" style={{ flex: 3 }}>
          <label>Intenção</label>
          <input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Por quem ou pelo quê" />
        </div>
        <div className="field">
          <label>Categoria</label>
          <input className="input" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Família, saúde…" list="intention-cats" />
          <datalist id="intention-cats">
            {["Família", "Saúde", "Amigos", "Trabalho", "Estudos", "Igreja", "Falecidos", "Vocação", "Gratidão"].map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
      </div>
      <div className="field">
        <label>Descrição</label>
        <textarea className="textarea serif-text" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="field">
        <label>Observações pessoais</label>
        <textarea className="textarea" style={{ minHeight: 60 }} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {log.length > 0 && (
        <p className="muted small">
          Orações registradas: {log.slice(0, 12).map((l) => formatShortDate(l.date)).join(", ")}
          {log.length > 12 ? "…" : ""}
        </p>
      )}
    </Modal>
  );
}
