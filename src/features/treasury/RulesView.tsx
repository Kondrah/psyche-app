import { useState } from "react";
import { Plus, Trash2, Wand2 } from "lucide-react";
import { applyRulesToUncategorized, createFinCategory, createRule, deleteFinCategory, deleteRule, listRules, renameFinCategory } from "../../db/repositories/finance";
import { CategoryEditor } from "../../components/ui/CategoryEditor";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { Empty } from "../../components/ui/States";
import { useFinRefs } from "./shared";

/**
 * Regras de categorização: "descrição contém X → categoria Y". Valem na importação (antes do
 * histórico e das palavras-chave embutidas) e podem ser aplicadas ao que está sem categoria.
 * Nunca trocam uma categoria escolhida.
 */
export function RulesView() {
  const { fail, toast } = useFeedback();
  const refs = useFinRefs();
  const { data: rules = [] } = useQuery(listRules, [], ["finance"]);
  const [pattern, setPattern] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const catName = (id: string) => refs.categories.find((c) => c.id === id)?.name ?? "categoria excluída";
  const kindOf = (id: string) => (refs.categories.find((c) => c.id === id)?.kind === "income" ? "receita" : "despesa");

  const add = async () => {
    try {
      if (!categoryId) throw new Error("Escolha a categoria.");
      await createRule(pattern, categoryId);
      setPattern("");
    } catch (e) {
      fail(e, "Regra não criada");
    }
  };

  return (
    <>
      <p className="muted small" style={{ maxWidth: 720 }}>
        Uma regra diz: quando a descrição contiver um texto, use esta categoria. Maiúsculas, acentos e números não importam. A primeira regra que casar vence; elas valem
        antes do seu histórico e das sugestões embutidas.
      </p>
      <div className="toolbar" style={{ margin: "12px 0 20px", flexWrap: "wrap" }}>
        <span className="muted small">Descrição contém</span>
        <input className="input" style={{ width: 220 }} value={pattern} placeholder="ex.: livraria cultura" onChange={(e) => setPattern(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <span className="muted small">→</span>
        <select className="select" style={{ width: "auto" }} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">Categoria…</option>
          <optgroup label="Despesas">
            {refs.categories.filter((c) => c.kind === "expense").map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Receitas">
            {refs.categories.filter((c) => c.kind === "income").map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </optgroup>
        </select>
        <button className="btn small primary" onClick={add}>
          <Plus /> Criar regra
        </button>
        <span className="grow" />
        <button
          className="btn small"
          disabled={!rules.length}
          onClick={() =>
            applyRulesToUncategorized().then((n) => toast(n ? `${n} ${n === 1 ? "movimentação categorizada" : "movimentações categorizadas"}.` : "Nenhuma movimentação sem categoria casou com as regras."), fail)
          }
        >
          <Wand2 /> Aplicar às sem categoria
        </button>
      </div>
      {rules.length === 0 ? (
        <Empty inline>Nenhuma regra ainda.</Empty>
      ) : (
        rules.map((r, i) => (
          <div key={r.id} className="ledger-row">
            <span className="d">{i + 1}</span>
            <span className="t">
              contém <b>“{r.pattern}”</b> → {catName(r.categoryId)} <span className="faint small">({kindOf(r.categoryId)})</span>
            </span>
            <button className="icon-btn small" title="Excluir regra" onClick={() => deleteRule(r.id).catch(fail)}>
              <Trash2 />
            </button>
          </div>
        ))
      )}

      <h2 className="section-sub categories-head">Categorias</h2>
      <div className="categories-cols">
        {(["expense", "income"] as const).map((kind) => (
          <section key={kind}>
            <h3 className="categories-kind">{kind === "expense" ? "Despesas" : "Receitas"}</h3>
            <CategoryEditor
              items={refs.categories.filter((c) => c.kind === kind)}
              deleteNote="As movimentações não são apagadas: ficam sem categoria. O orçamento e as regras desta categoria são removidos."
              onCreate={(name) => createFinCategory(kind, name)}
              onRename={renameFinCategory}
              onDelete={deleteFinCategory}
            />
          </section>
        ))}
      </div>
    </>
  );
}
