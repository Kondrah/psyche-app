import { useEffect, useState } from "react";
import { Check, Compass, Layers } from "lucide-react";
import { READING_LABEL, RECORD_TYPES, RecordType, typeDef, UNDERSTANDING_LABEL } from "../../content/knowledge";
import { addToCollection, collectionsOf, getMeta, KnMeta, listCollections, removeFromCollection, setMeta, setRecordType } from "../../db/repositories/knowledge";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { Item } from "../../types/models";
import { CardFromRecord } from "./CardFromRecord";
import { purchasesFor } from "../../db/repositories/links";
import { linkEntities } from "../../db/repositories/relations";
import { formatMoney } from "../../lib/money";
import { EntityPicker } from "../../components/relations/EntityPicker";

/**
 * Ficha do registro na página do item: tipo, campos próprios do tipo, estado de leitura ou de
 * compreensão, "a aprofundar" e coleções. Salva cada campo ao sair dele.
 */
export function KnowledgeFields({ item }: { item: Item }) {
  const { fail } = useFeedback();
  const [meta, setLocal] = useState<KnMeta | null>(null);
  const [type, setType] = useState<RecordType>((item.subtype as RecordType) ?? "note");
  const { data: collections = [] } = useQuery(listCollections, [], ["knowledge"]);
  const { data: mine = [] } = useQuery(() => collectionsOf(item.id), [item.id], ["knowledge"]);

  useEffect(() => {
    getMeta(item.id).then(setLocal, fail);
    setType((RECORD_TYPES.some((t) => t.key === item.subtype) ? item.subtype : "note") as RecordType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  if (!meta) return null;
  const def = typeDef(type);
  const save = (patch: Partial<KnMeta>) => {
    const next = { ...meta, ...patch };
    setLocal(next);
    setMeta(item.id, patch).catch(fail);
  };

  return (
    <section className="kn-fields">
      <div className="kn-fields-head">
        <select
          className="select compact"
          value={type}
          onChange={(e) => {
            const t = e.target.value as RecordType;
            setType(t);
            setRecordType(item.id, t).catch(fail);
          }}
          aria-label="Tipo de registro"
        >
          {RECORD_TYPES.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
        {def.reading && (
          <select className="select compact" value={meta.reading} onChange={(e) => save({ reading: e.target.value })} aria-label="Estado de leitura">
            {Object.entries(READING_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {k ? l : "Estado de leitura"}
              </option>
            ))}
          </select>
        )}
        {def.understanding && (
          <select className="select compact" value={meta.understanding} onChange={(e) => save({ understanding: e.target.value })} aria-label="Compreensão">
            {Object.entries(UNDERSTANDING_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {k ? l : "Compreensão"}
              </option>
            ))}
          </select>
        )}
        {type === "question" && (
          <button className={`btn small ${meta.question === "answered" ? "primary" : "ghost"}`} onClick={() => save({ question: meta.question === "answered" ? "open" : "answered" })}>
            <Check /> {meta.question === "answered" ? "Respondida" : "Marcar como respondida"}
          </button>
        )}
        <button className={`btn small ${meta.deepen ? "primary" : "ghost"}`} onClick={() => save({ deepen: !meta.deepen })} title="Aparece em Exploração → A aprofundar">
          <Compass /> {meta.deepen ? "A aprofundar" : "Marcar para aprofundar"}
        </button>
      </div>
      <div className="kn-grid">
        {def.fields.map((f) => (
          <label key={f.key} className={`kn-field ${f.long ? "long" : ""}`}>
            <span>{f.label}</span>
            {f.long ? (
              <AutoText value={meta.fields[f.key] ?? ""} placeholder={f.placeholder} serif={type === "quote" && f.key === "text"} onSave={(v) => save({ fields: { ...meta.fields, [f.key]: v } })} />
            ) : (
              <input
                className="input bare"
                defaultValue={meta.fields[f.key] ?? ""}
                placeholder={f.placeholder ?? "—"}
                onBlur={(e) => e.target.value !== (meta.fields[f.key] ?? "") && save({ fields: { ...meta.fields, [f.key]: e.target.value } })}
              />
            )}
          </label>
        ))}
      </div>
      {(type === "book" || type === "article") && <Purchases itemId={item.id} />}
      {(type === "concept" || type === "quote" || type === "question") && (
        <div style={{ marginTop: 8 }}>
          <CardFromRecord itemId={item.id} />
        </div>
      )}
      {collections.length > 0 && (
        <div className="kn-collections">
          <Layers size={13} className="faint" />
          {collections.map((c) => {
            const on = mine.includes(c.id);
            return (
              <button key={c.id} className={`tag ${on ? "active" : ""}`} onClick={() => (on ? removeFromCollection(c.id, item.id) : addToCollection(c.id, item.id)).catch(fail)}>
                {c.name}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

function AutoText({ value, placeholder, serif, onSave }: { value: string; placeholder?: string; serif?: boolean; onSave: (v: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <textarea
      className={`textarea quiet ${serif ? "serif-text" : ""}`}
      style={{ minHeight: 64 }}
      value={text}
      placeholder={placeholder ?? "—"}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onSave(text)}
    />
  );
}

/** O custo do saber: compras do Tesouro ligadas a esta obra. */
function Purchases({ itemId }: { itemId: string }) {
  const { fail } = useFeedback();
  const [picking, setPicking] = useState(false);
  const { data: list = [] } = useQuery(() => purchasesFor(itemId), [itemId], ["relations", "finance"]);
  const total = list.reduce((a, p) => a + p.amount, 0);
  return (
    <div className="kn-purchases">
      <span className="faint small">Custo:</span>{" "}
      {list.length ? (
        <span className="mono">
          {formatMoney(total)}{" "}
          <span className="faint small">({list.map((p) => `${p.description || "compra"} em ${p.date.split("-").reverse().join("/")}`).join("; ")})</span>
        </span>
      ) : (
        <span className="faint small">nenhuma compra ligada</span>
      )}{" "}
      <button className="link small" onClick={() => setPicking(true)}>
        Ligar compra do Tesouro
      </button>
      {picking && (
        <EntityPicker
          title="Compra desta obra (busque pela descrição)"
          types={["transaction"]}
          onClose={() => setPicking(false)}
          onPick={(s) => {
            linkEntities({ type: "item", id: itemId }, s.ref).catch(fail);
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}
