import { useState } from "react";
import { FolderPlus, MoreHorizontal, Plus } from "lucide-react";
import { SUGGESTED_AREAS, UNGROUPED_LABEL } from "../../content/knowledge";
import { addSuggestedAreas, AreaGroup, listRecords } from "../../db/repositories/knowledge";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { useKnowledgeMenus } from "./useKnowledgeMenus";

/**
 * Áreas do conhecimento, organizadas em grupos. Tudo é do usuário: grupos e áreas se criam,
 * renomeiam, reordenam e apagam; o botão direito em qualquer linha mostra o que dá para fazer.
 */
export function AreasView() {
  const { fail, toast } = useFeedback();
  const { menu, areas, groups, newArea, newGroup, groupMenu, areaMenu } = useKnowledgeMenus();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const { data: records = [] } = useQuery(() => listRecords(), [], ["knowledge", "items"]);
  const existing = new Set(areas.map((a) => a.name.toLowerCase()));
  const suggestions = SUGGESTED_AREAS.filter((s) => !existing.has(s.toLowerCase()));
  const count = (id: string) => records.filter((r) => r.categoryId === id).length;
  const ungrouped = areas.filter((a) => !a.parentId && a.group === null);

  const tree = (parent: string | null, group: string | null, depth: number): React.ReactNode =>
    areas
      .filter((a) => a.parentId === parent && (parent !== null || a.group === group))
      .map((a) => (
        <div key={a.id}>
          <div className="area-row" style={{ paddingLeft: depth * 20 }} onContextMenu={(e) => areaMenu(e, a)}>
            <span className="serif-inline">{a.name}</span>
            <span className="muted small">{count(a.id) || ""}</span>
            <span className="grow" />
            <button className="icon-btn small" onClick={(e) => areaMenu(e, a)} aria-label={`Ações de ${a.name}`} title="Ações">
              <MoreHorizontal />
            </button>
          </div>
          {tree(a.id, group, depth + 1)}
        </div>
      ));

  const section = (g: AreaGroup | null) => (
    <div key={g?.id ?? "ungrouped"} className="area-group">
      <header className="area-group-head" onContextMenu={(e) => groupMenu(e, g)}>
        <h3 className="serif-title">{g?.name ?? UNGROUPED_LABEL}</h3>
        <span className="muted small">{g ? g.note : groups.length ? "sem grupo" : ""}</span>
        <span className="grow" />
        <button className="btn ghost small" onClick={() => newArea(g?.id ?? null)}>
          <Plus /> Área
        </button>
        <button className="icon-btn small" onClick={(e) => groupMenu(e, g)} aria-label={`Ações do grupo ${g?.name ?? UNGROUPED_LABEL}`} title="Ações do grupo">
          <MoreHorizontal />
        </button>
      </header>
      {tree(null, g?.id ?? null, 0)}
      {g && !areas.some((a) => a.group === g.id) && <p className="muted small area-empty">Grupo vazio. Use “+ Área” ou mova áreas para cá.</p>}
    </div>
  );

  return (
    <div className="mc-grid">
      <section className="mc-panel">
        {groups.map(section)}
        {(ungrouped.length > 0 || groups.length === 0) && section(null)}
        {areas.length === 0 && <p className="muted small">Nenhuma área ainda. Crie as suas ou adicione algumas das sugeridas.</p>}
        <button className="btn ghost small" onClick={() => void newGroup()}>
          <FolderPlus /> Novo grupo
        </button>
        {menu}
      </section>
      <section className="mc-panel">
        <header>
          <h3>Áreas sugeridas</h3>
          <span className="muted small">opcionais</span>
        </header>
        {suggestions.length === 0 ? (
          <p className="muted small">Todas as sugestões já estão na biblioteca.</p>
        ) : (
          <>
            <div className="suggest-grid">
              {suggestions.map((s) => (
                <label key={s} className="check small">
                  <input
                    type="checkbox"
                    checked={picked.has(s)}
                    onChange={(e) => setPicked((p) => (e.target.checked ? new Set(p).add(s) : (p.delete(s), new Set(p))))}
                  />
                  {s}
                </label>
              ))}
            </div>
            <button
              className="btn small"
              disabled={!picked.size}
              style={{ marginTop: 12 }}
              onClick={() =>
                addSuggestedAreas([...picked]).then((n) => {
                  setPicked(new Set());
                  toast(`${n} ${n === 1 ? "área adicionada" : "áreas adicionadas"} em ${UNGROUPED_LABEL}.`, "ok");
                }, fail)
              }
            >
              <Plus /> Adicionar selecionadas
            </button>
          </>
        )}
        <p className="muted small" style={{ marginTop: 16 }}>
          Clique com o botão direito em qualquer grupo, área, estante ou registro para renomear, mover, mudar de grupo, reordenar ou excluir.
          Excluir uma área nunca apaga os registros: eles ficam “Sem área”.
        </p>
      </section>
    </div>
  );
}
