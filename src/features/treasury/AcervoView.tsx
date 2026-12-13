import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { createItem, listItems } from "../../db/repositories/items";
import { tagsForMany } from "../../db/repositories/tags";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { Empty } from "../../components/ui/States";
import { TreasureGrid } from "../library/TreasureGrid";

/**
 * Acervo: os materiais salvos do Tesouro antigo (links, citações, imagens). Foram preservados
 * intactos quando o Tesouro passou a ser a área financeira. A aba só aparece se houver itens.
 */
export function AcervoView() {
  const navigate = useNavigate();
  const { fail } = useFeedback();
  const { data: items = [] } = useQuery(() => listItems({ kind: "treasure" }), [], ["items"]);
  const { data: tags = new Map() } = useQuery(() => tagsForMany("item", items.map((i) => i.id)), [items.map((i) => i.id).join()], ["tags"]);
  return (
    <>
      <div className="section-sub" style={{ marginTop: 0 }}>
        Materiais guardados
        <span className="grow" />
        <button className="btn ghost small" onClick={() => createItem({ kind: "treasure", subtype: "text" }).then((i) => navigate(`/item/${i.id}`), fail)}>
          <Plus /> Novo material
        </button>
      </div>
      {items.length === 0 ? <Empty inline>Nenhum material no acervo.</Empty> : <TreasureGrid items={items} tags={tags} />}
    </>
  );
}
