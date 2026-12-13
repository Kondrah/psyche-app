import { unlinkedMentions } from "../../lib/mentions";
import { itemTitles } from "../../db/repositories/items";
import { useState } from "react";
import { ArrowDownLeft, Link2, Plus, X } from "lucide-react";
import { KIND_LABEL } from "../../config/areas";
import { linkEntities, relatedTo, unlink } from "../../db/repositories/relations";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { useOpener } from "../../state/opener";
import { EntityRef } from "../../types/models";
import { EntityIcon } from "../ui/Icon";
import { EntityPicker } from "./EntityPicker";

/** Lista de relações e backlinks de uma entidade, com navegação e criação. */
export function RelationsPanel({ entity, compact, text }: { entity: EntityRef; compact?: boolean; text?: string }) {
  const { fail } = useFeedback();
  const { openEntity } = useOpener();
  const [picking, setPicking] = useState(false);
  const { data: rels = [] } = useQuery(() => relatedTo(entity), [entity.type, entity.id], ["relations", "items", "tasks", "deadlines"]);

  // Um mesmo par pode ter relação manual e por link; exibe uma linha por entidade.
  const seen = new Set<string>();
  const unique = rels.filter((r) => {
    const k = `${r.ref.type}:${r.ref.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // Menções não ligadas: títulos de outras páginas citados no texto, ainda sem relação.
  const { data: titles = [] } = useQuery(() => (text !== undefined ? itemTitles() : Promise.resolve([])), [text !== undefined], ["items"]);
  const mentions = text ? unlinkedMentions(text, titles, new Set([entity.id, ...unique.map((r) => r.ref.id)])) : [];

  return (
    <section className={compact ? "" : "relations"}>
      <div className="section-sub" style={compact ? { marginTop: 8 } : undefined}>
        <Link2 size={13} /> Relacionados
        <span className="grow" />
        <button className="btn ghost small" onClick={() => setPicking(true)}>
          <Plus /> Relacionar
        </button>
      </div>
      {unique.length === 0 && <div className="empty inline">Nenhuma relação. Use “Relacionar” ou crie links internos no texto com [[.</div>}
      {unique.map((r) => (
        <div key={r.relationId} className={`relation ${r.archived ? "archived" : ""}`} onClick={() => openEntity(r.ref)}>
          <span className="ic">
            <EntityIcon kind={r.kind} icon={r.icon} />
          </span>
          <span className="rt">{r.title || "Sem título"}</span>
          <span className="rk">{KIND_LABEL[r.kind]}</span>
          {r.source === "link" && r.direction === "in" && (
            <span className="rk" title="Esta página é citada por um link no texto do outro item">
              <ArrowDownLeft size={12} /> backlink
            </span>
          )}
          {r.source === "link" && r.direction === "out" && <span className="rk">link no texto</span>}
          {r.source === "manual" && (
            <button
              className="icon-btn small rx"
              aria-label="Remover relação"
              onClick={(e) => {
                e.stopPropagation();
                unlink(r.relationId).catch(fail);
              }}
            >
              <X />
            </button>
          )}
        </div>
      ))}
      {picking && (
        <EntityPicker
          title="Relacionar com… (páginas, tarefas, prazos)"
          exclude={entity}
          onClose={() => setPicking(false)}
          onPick={(s) => linkEntities(entity, s.ref).catch(fail)}
        />
      )}
    {mentions.length > 0 && (
        <div className="mentions">
          <div className="mini-head">Menções não ligadas</div>
          {mentions.map((m) => (
            <div key={m.id} className="relation mention">
              <span className="rt">{m.title}</span>
              <button
                className="btn ghost small"
                title="Relacionar esta página à citada no texto"
                onClick={(e) => {
                  e.stopPropagation();
                  linkEntities(entity, { type: "item", id: m.id }).catch(fail);
                }}
              >
                <Link2 size={12} /> Ligar
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
