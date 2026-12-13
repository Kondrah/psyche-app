import { Pencil, Plus, Trash2 } from "lucide-react";
import { useFeedback } from "../../state/feedback";

export interface EditableCategory {
  id: string;
  name: string;
}

/** Lista de categorias com criar, renomear e excluir. `deleteNote` diz o que acontece com os registros. */
export function CategoryEditor({
  items,
  noun = "categoria",
  deleteNote,
  onCreate,
  onRename,
  onDelete,
}: {
  items: EditableCategory[];
  noun?: string;
  deleteNote: string;
  onCreate: (name: string) => Promise<unknown>;
  onRename: (id: string, name: string) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
}) {
  const { fail, prompt, confirm } = useFeedback();
  return (
    <div className="order-list category-editor">
      {items.map((c) => (
        <div className="order-row" key={c.id}>
          <span className="grow">{c.name}</span>
          <button
            className="icon-btn small"
            aria-label={`Renomear ${c.name}`}
            onClick={async () => {
              const n = await prompt(`Renomear ${noun}`, c.name);
              if (n && n !== c.name) await onRename(c.id, n).catch((e) => fail(e, "Não foi possível renomear"));
            }}
          >
            <Pencil />
          </button>
          <button
            className="icon-btn small"
            aria-label={`Excluir ${c.name}`}
            onClick={async () => {
              if (await confirm({ title: `Excluir “${c.name}”?`, body: deleteNote, confirmLabel: "Excluir", danger: true })) await onDelete(c.id).catch((e) => fail(e, "Não foi possível excluir"));
            }}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      <button
        className="btn small ghost"
        onClick={async () => {
          const n = await prompt(`Nova ${noun}`);
          if (n) await onCreate(n).catch((e) => fail(e, "Não foi possível criar"));
        }}
      >
        <Plus /> Nova {noun}
      </button>
    </div>
  );
}
