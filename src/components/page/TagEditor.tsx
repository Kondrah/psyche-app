import { useState } from "react";
import { X } from "lucide-react";
import { addTag, listTags, removeTag, tagsFor } from "../../db/repositories/tags";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { EntityRef } from "../../types/models";

/** Edição de tags no estilo da linha "Tags" das referências. */
export function TagEditor({ entity }: { entity: EntityRef }) {
  const { fail } = useFeedback();
  const { data: tags = [] } = useQuery(() => tagsFor(entity), [entity.type, entity.id], ["tags"]);
  const { data: all = [] } = useQuery(listTags, [], ["tags"]);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);

  const add = async (name: string) => {
    if (!name.trim()) return;
    try {
      await addTag(entity, name);
      setText("");
    } catch (e) {
      fail(e, "Tag inválida");
    }
  };

  const suggestions = text
    ? all.filter((t) => t.name.toLowerCase().includes(text.toLowerCase()) && !tags.some((x) => x.id === t.id)).slice(0, 6)
    : [];

  return (
    <div className="meta-value" onClick={() => setEditing(true)} style={{ cursor: "text", position: "relative" }}>
      {tags.map((t) => (
        <span className="tag" key={t.id}>
          {t.name}
          <button
            aria-label={`Remover tag ${t.name}`}
            onClick={(e) => {
              e.stopPropagation();
              removeTag(entity, t.id).catch(fail);
            }}
          >
            <X />
          </button>
        </span>
      ))}
      {editing || tags.length === 0 ? (
        <input
          className="tag-input"
          placeholder={tags.length ? "Adicionar…" : "Sem tags"}
          value={text}
          autoFocus={editing}
          onFocus={() => setEditing(true)}
          onBlur={() => {
            if (text.trim()) add(text);
            setEditing(false);
          }}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "," || e.key === "Tab") {
              if (text.trim()) {
                e.preventDefault();
                add(text);
              }
            } else if (e.key === "Backspace" && !text && tags.length) {
              removeTag(entity, tags[tags.length - 1].id).catch(fail);
            } else if (e.key === "Escape") {
              setText("");
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
      ) : null}
      {suggestions.length > 0 && (
        <div className="menu" style={{ position: "absolute", top: "100%", left: 0 }}>
          {suggestions.map((s) => (
            <button key={s.id} className="menu-item" onMouseDown={(e) => (e.preventDefault(), add(s.name))}>
              {s.name} <span className="faint">({s.count})</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
