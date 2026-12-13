import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { KIND_LABEL } from "../../config/areas";
import { addToCollection, collectionItems, createCollection, deleteCollection, listCollections, removeFromCollection, updateCollection } from "../../db/repositories/knowledge";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { EntityPicker } from "../../components/relations/EntityPicker";
import { Modal } from "../../components/ui/Modal";
import { Empty } from "../../components/ui/States";

/** Coleções temáticas: conjuntos escolhidos à mão, que podem reunir obras, conceitos, notas e documentos. */
export function CollectionsView() {
  const navigate = useNavigate();
  const { fail, confirm, toast } = useFeedback();
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; name: string; description: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const { data: collections = [] } = useQuery(listCollections, [], ["knowledge"]);
  const sel = collections.find((c) => c.id === selected) ?? collections[0] ?? null;
  const { data: items = [] } = useQuery(async () => (sel ? collectionItems(sel.id) : []), [sel?.id], ["knowledge", "items"]);

  const save = async () => {
    if (!editing) return;
    try {
      if (editing.id) await updateCollection(editing.id, editing.name, editing.description);
      else setSelected(await createCollection(editing.name, editing.description));
      setEditing(null);
    } catch (e) {
      fail(e, "Não foi possível salvar");
    }
  };

  return (
    <div className="kn-layout">
      <aside className="prayer-cats kn-nav">
        {collections.map((c) => (
          <button key={c.id} className={`pc ${sel?.id === c.id ? "on" : ""}`} onClick={() => setSelected(c.id)}>
            <span className="pc-label">{c.name}</span>
            <span>{c.count || ""}</span>
          </button>
        ))}
        <button className="pc" onClick={() => setEditing({ id: null, name: "", description: "" })}>
          <span className="pc-label">
            <Plus size={13} /> Nova coleção
          </span>
        </button>
      </aside>
      <section className="kn-main">
        {!sel ? (
          <Empty title="Nenhuma coleção ainda." vignette={{ cover: "conhecimento" }}>
            <p className="muted small">Ex.: “Metafísica de Aristóteles”, “Leituras do semestre”, “Lógica e computação”.</p>
            <button className="btn" style={{ marginTop: 12 }} onClick={() => setEditing({ id: null, name: "", description: "" })}>
              <Plus /> Criar coleção
            </button>
          </Empty>
        ) : (
          <>
            <div className="subject-head">
              <h2 className="serif-title big">{sel.name}</h2>
              <span className="grow" />
              <button className="btn small" onClick={() => setPicking(true)}>
                <Plus /> Adicionar
              </button>
              <button className="icon-btn" title="Editar" onClick={() => setEditing({ id: sel.id, name: sel.name, description: sel.description })}>
                <Pencil />
              </button>
              <button
                className="icon-btn"
                title="Excluir coleção"
                onClick={async () => {
                  if (await confirm({ title: `Excluir a coleção “${sel.name}”?`, body: "Os registros não são apagados; só deixam de estar reunidos aqui.", confirmLabel: "Excluir", danger: true })) {
                    await deleteCollection(sel.id).catch(fail);
                    setSelected(null);
                  }
                }}
              >
                <Trash2 />
              </button>
            </div>
            {sel.description && <p className="serif-text muted">{sel.description}</p>}
            {items.length === 0 && <Empty inline>Coleção vazia. Adicione registros aqui ou pela ficha de cada registro.</Empty>}
            {items.map((i) => (
              <div key={i.id} className="ledger-row">
                <button className="t link-plain serif-inline" onClick={() => navigate(`/item/${i.id}`)}>
                  {i.title || "Sem título"}
                </button>
                <span className="muted small">{KIND_LABEL[i.kind]}</span>
                <button className="icon-btn small" title="Tirar da coleção" onClick={() => removeFromCollection(sel.id, i.id).catch(fail)}>
                  <X />
                </button>
              </div>
            ))}
          </>
        )}
      </section>
      {editing && (
        <Modal
          title={editing.id ? "Editar coleção" : "Nova coleção"}
          onClose={() => setEditing(null)}
          footer={
            <>
              <span style={{ flex: 1 }} />
              <button className="btn ghost" onClick={() => setEditing(null)}>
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
            <input className="input" autoFocus value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
          </div>
          <div className="field">
            <label>Descrição</label>
            <textarea className="textarea" value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
          </div>
        </Modal>
      )}
      {picking && sel && (
        <EntityPicker
          title={`Adicionar a “${sel.name}”`}
          itemsOnly
          onClose={() => setPicking(false)}
          onPick={(s) => {
            addToCollection(sel.id, s.ref.id).then(() => toast(`“${s.title}” adicionado.`, "ok"), fail);
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}
