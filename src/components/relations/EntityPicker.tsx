import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { KIND_LABEL } from "../../config/areas";
import { listItems } from "../../db/repositories/items";
import { searchAll } from "../../db/repositories/search";
import { EntityRef, EntitySummary } from "../../types/models";
import { EntityIcon } from "../ui/Icon";
import { Modal } from "../ui/Modal";

interface Props {
  title: string;
  onPick: (s: EntitySummary) => void;
  onClose: () => void;
  exclude?: EntityRef;
  /** Restringe a páginas (itens), como nos links internos do editor. */
  itemsOnly?: boolean;
  /** Restringe a estes tipos de entidade (ex.: só movimentações do Tesouro). */
  types?: EntityRef["type"][];
}

export function EntityPicker({ title, onPick, onClose, exclude, itemsOnly, types }: Props) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<EntitySummary[]>([]);
  const [sel, setSel] = useState(0);

  useEffect(() => {
    let live = true;
    const run = async () => {
      let list: EntitySummary[];
      if (q.trim()) list = await searchAll(q, 40);
      else
        list = (await listItems({ order: "opened", limit: 20, light: true })).map((i) => ({
          ref: { type: "item", id: i.id },
          title: i.title,
          kind: i.kind,
          icon: i.icon,
          archived: false,
        }));
      list = list.filter((s) => !(exclude && s.ref.type === exclude.type && s.ref.id === exclude.id));
      if (itemsOnly) list = list.filter((s) => s.ref.type === "item");
      if (types) list = list.filter((s) => types.includes(s.ref.type));
      if (live) {
        setResults(list);
        setSel(0);
      }
    };
    const t = window.setTimeout(() => run().catch(console.error), 80);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, exclude?.id, exclude?.type, itemsOnly]);

  const pick = (s: EntitySummary | undefined) => {
    if (!s) return;
    onPick(s);
    onClose();
  };

  return (
    <Modal onClose={onClose} bare className="palette" label="Escolher item para relacionar">
      <div className="palette-input">
        <Search />
        <input
          autoFocus
          placeholder={title}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") (e.preventDefault(), setSel((s) => Math.min(s + 1, results.length - 1)));
            else if (e.key === "ArrowUp") (e.preventDefault(), setSel((s) => Math.max(s - 1, 0)));
            else if (e.key === "Enter") (e.preventDefault(), pick(results[sel]));
          }}
        />
      </div>
      <div className="palette-results">
        {!q && <div className="palette-group">Abertos recentemente</div>}
        {results.length === 0 && <div className="empty inline" style={{ padding: "12px" }}>Nada encontrado.</div>}
        {results.map((r, i) => (
          <button
            key={`${r.ref.type}:${r.ref.id}`}
            className={`palette-item ${i === sel ? "sel" : ""}`}
            onMouseEnter={() => setSel(i)}
            onClick={() => pick(r)}
          >
            <span className="ic">
              <EntityIcon kind={r.kind} icon={r.icon} />
            </span>
            <span className="pt">{r.title || "Sem título"}</span>
            <span className="area">{KIND_LABEL[r.kind]}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
