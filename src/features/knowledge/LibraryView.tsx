import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Columns3, List, Plus, Search } from "lucide-react";
import { READING_LABEL, RECORD_TYPES, RecordType, typeDef, UNDERSTANDING_LABEL, UNGROUPED_LABEL } from "../../content/knowledge";
import { Area, AreaGroup, KnRecord, listRecords } from "../../db/repositories/knowledge";
import { getSetting, setSetting } from "../../db/repositories/settings";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, isoToLocalDate } from "../../lib/dates";
import { Empty } from "../../components/ui/States";
import { useNewRecord } from "./KnowledgePage";
import { useKnowledgeMenus } from "./useKnowledgeMenus";

type Scope = { kind: "all" } | { kind: "none" } | { kind: "area"; id: string };

const descendants = (areas: Area[], id: string) => {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const a of areas) if (a.parentId === out[i]) out.push(a.id);
  return out;
};

const subtitleOf = (r: KnRecord) => typeDef(r.type).subtitle?.(r.meta.fields) ?? "";
const stateOf = (r: KnRecord) =>
  r.type === "question"
    ? r.meta.question === "answered"
      ? "respondida"
      : "em aberto"
    : r.meta.reading
      ? READING_LABEL[r.meta.reading]
      : r.meta.understanding
        ? UNDERSTANDING_LABEL[r.meta.understanding]
        : "";

/**
 * Biblioteca: estantes (cada área é uma prateleira, cada registro um volume) ou catálogo
 * compacto. A metáfora serve à navegação: as mesmas informações, em duas formas de ver.
 */
export function LibraryView() {
  const navigate = useNavigate();
  const { open, create, menu } = useNewRecord();
  const { menu: ctxMenu, areas, groups, groupMenu, areaMenu, recordMenu } = useKnowledgeMenus();
  const [rawScope, setScope] = useState<Scope>({ kind: "all" });
  // Se a área escolhida for excluída (pelo menu), volta para o acervo todo.
  const scope: Scope = rawScope.kind === "area" && !areas.some((a) => a.id === rawScope.id) ? { kind: "all" } : rawScope;
  const [type, setType] = useState<RecordType | "">("");
  const [text, setText] = useState("");
  const [view, setView] = useState<"shelves" | "catalog">("shelves");
  const { data: records = [] } = useQuery(() => listRecords(), [], ["knowledge", "items"]);

  useEffect(() => {
    getSetting<"shelves" | "catalog">("knowledge.view", "shelves").then(setView, () => undefined);
  }, []);
  const setMode = (v: "shelves" | "catalog") => {
    setView(v);
    setSetting("knowledge.view", v).catch(() => undefined);
  };

  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const q = norm(text.trim());
  const filtered = useMemo(
    () =>
      records.filter((r) => {
        if (type && r.type !== type) return false;
        if (scope.kind === "none" && r.categoryId) return false;
        if (scope.kind === "area" && !descendants(areas, scope.id).includes(r.categoryId ?? "")) return false;
        if (q && !norm(`${r.title} ${Object.values(r.meta.fields).join(" ")} ${r.content}`).includes(q)) return false;
        return true;
      }),
    [records, type, scope, q, areas],
  );
  const countIn = (id: string) => records.filter((r) => descendants(areas, id).includes(r.categoryId ?? "")).length;
  const areaName = (id: string | null) => areas.find((a) => a.id === id)?.name ?? "Sem área";

  // Grupos na ordem do usuário; "Outras áreas" (sem grupo) por último, se houver alguma.
  const sections: (AreaGroup | null)[] = [...groups, ...(areas.some((a) => !a.parentId && a.group === null) ? [null] : [])];
  const groupLabel = (g: AreaGroup | null) => g?.name ?? UNGROUPED_LABEL;

  const tree = (parent: string | null, group: string | null, depth: number): React.ReactNode =>
    areas
      .filter((a) => a.parentId === parent && (parent !== null || a.group === group))
      .map((a) => (
        <div key={a.id}>
          <button
            className={`pc ${scope.kind === "area" && scope.id === a.id ? "on" : ""}`}
            style={{ paddingLeft: 8 + depth * 14 }}
            onClick={() => setScope({ kind: "area", id: a.id })}
            onContextMenu={(e) => areaMenu(e, a)}
          >
            <span className="pc-label">{a.name}</span>
            <span>{countIn(a.id) || ""}</span>
          </button>
          {tree(a.id, group, depth + 1)}
        </div>
      ));

  // Estantes: com uma área escolhida, as prateleiras são as subáreas (e a própria área);
  // sem área escolhida, cada área de primeiro nível é uma prateleira, agrupadas em Trivium/Quadrivium/Outras.
  const shelves: { key: string; label: string; areaId: string | null; group?: AreaGroup | null; items: KnRecord[] }[] = [];
  if (scope.kind === "area") {
    const here = areas.find((a) => a.id === scope.id);
    const kids = areas.filter((a) => a.parentId === scope.id);
    shelves.push({ key: scope.id, label: here?.name ?? "", areaId: scope.id, items: filtered.filter((r) => r.categoryId === scope.id) });
    for (const k of kids) shelves.push({ key: k.id, label: k.name, areaId: k.id, items: filtered.filter((r) => descendants(areas, k.id).includes(r.categoryId ?? "")) });
  } else if (scope.kind === "none") {
    shelves.push({ key: "none", label: "Sem área", areaId: null, items: filtered });
  } else {
    for (const g of sections)
      for (const a of areas.filter((x) => !x.parentId && x.group === (g?.id ?? null)))
        shelves.push({ key: a.id, label: a.name, areaId: a.id, group: g, items: filtered.filter((r) => descendants(areas, a.id).includes(r.categoryId ?? "")) });
    const loose = filtered.filter((r) => !r.categoryId);
    if (loose.length) shelves.push({ key: "none", label: "Sem área", areaId: null, items: loose });
  }

  return (
    <div className="kn-layout">
      <aside className="prayer-cats kn-nav">
        <button className={`pc ${scope.kind === "all" ? "on" : ""}`} onClick={() => setScope({ kind: "all" })}>
          <span className="pc-label">Todo o acervo</span>
          <span>{records.length || ""}</span>
        </button>
        {sections.map((g) => (
          <div key={g?.id ?? "ungrouped"}>
            <div className="docs-nav-head" onContextMenu={(e) => groupMenu(e, g)} title="Botão direito: editar o grupo">
              {groupLabel(g)}
            </div>
            {tree(null, g?.id ?? null, 0)}
          </div>
        ))}
        <div className="pc-sep" />
        <button className={`pc ${scope.kind === "none" ? "on" : ""}`} onClick={() => setScope({ kind: "none" })}>
          <span className="pc-label">Sem área</span>
          <span>{records.filter((r) => !r.categoryId).length || ""}</span>
        </button>
      </aside>

      <section className="kn-main">
        <div className="filters">
          <label className="search-inline">
            <Search />
            <input placeholder="Buscar título, autor, definição…" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <select className="select compact" value={type} onChange={(e) => setType(e.target.value as RecordType | "")}>
            <option value="">Todos os tipos</option>
            {RECORD_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.plural}
              </option>
            ))}
          </select>
          <span className="grow" />
          <div className="seg">
            <button className={view === "shelves" ? "on" : ""} onClick={() => setMode("shelves")} title="Estantes">
              <Columns3 size={14} />
            </button>
            <button className={view === "catalog" ? "on" : ""} onClick={() => setMode("catalog")} title="Catálogo">
              <List size={14} />
            </button>
          </div>
        </div>

        {records.length === 0 && (
          <div className="callout-soft">
            As estantes estão prontas e vazias. Use <b>Novo registro</b> para catalogar uma obra, um conceito, um autor, uma citação ou uma
            pergunta, ou clique no <b>+</b> de uma estante para criar já naquela área. Clique com o <b>botão direito</b> numa área, grupo ou registro para
            renomear, mover ou excluir; em <b>Áreas</b> você reorganiza tudo.
          </div>
        )}

        {view === "shelves" ? (
          <div className="shelves">
            {shelves.map((s, i) => (
              <div key={s.key}>
                {s.group !== undefined && sections.length > 1 && (i === 0 || shelves[i - 1].group !== s.group) && (
                  <h3 className="shelf-group" onContextMenu={(e) => groupMenu(e, s.group ?? null)}>
                    {groupLabel(s.group)}
                  </h3>
                )}
                <div className={`shelf ${s.items.length === 0 ? "is-empty" : ""}`}>
                  <div
                    className="shelf-label"
                    onContextMenu={(e) => {
                      const a = areas.find((x) => x.id === s.areaId);
                      if (a) areaMenu(e, a);
                    }}
                  >
                    <span className="serif-inline">{s.label}</span>
                    <span className="muted small">{s.items.length || "vazia"}</span>
                    <span className="grow" />
                    <button className="icon-btn small" title={`Novo registro em ${s.label}`} onClick={(e) => open(e, s.areaId)}>
                      <Plus />
                    </button>
                  </div>
                  {/* Estante vazia vira uma linha só: a biblioteca nova não parece uma parede vazia. */}
                  {s.items.length === 0 ? null : (
                  <div className="shelf-row">
                    {s.items.slice(0, 40).map((r) => (
                      <button key={r.id} className={`spine t-${r.type}`} onClick={() => navigate(`/item/${r.id}`)} onContextMenu={(e) => recordMenu(e, r)} title={`${r.title || "Sem título"}${subtitleOf(r) ? ` — ${subtitleOf(r)}` : ""}`}>
                        <span className="spine-title">{r.title || "Sem título"}</span>
                        <span className="spine-type">{typeDef(r.type).spine}</span>
                      </button>
                    ))}
                    {s.items.length > 40 && <span className="shelf-empty">+{s.items.length - 40}</span>}
                  </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <Empty inline>{records.length ? "Nada corresponde aos filtros." : "Catálogo vazio."}</Empty>
        ) : (
          <table className="ledger">
            <thead>
              <tr>
                <th>Título</th>
                <th style={{ width: 110 }}>Tipo</th>
                <th>Autor / detalhe</th>
                <th style={{ width: 140 }}>Área</th>
                <th style={{ width: 130 }}>Estado</th>
                <th style={{ width: 80 }}>Atualizado</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} onClick={() => navigate(`/item/${r.id}`)} onContextMenu={(e) => recordMenu(e, r)}>
                  <td className="serif-inline">{r.title || <span className="muted">Sem título</span>}</td>
                  <td className="muted small">{typeDef(r.type).label}</td>
                  <td className="muted small">{subtitleOf(r)}</td>
                  <td className="muted small">{areaName(r.categoryId)}</td>
                  <td className="muted small">{stateOf(r)}</td>
                  <td className="muted small">{formatShortDate(isoToLocalDate(r.updatedAt))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {records.length === 0 && (
          <div className="kn-quickstart">
            {(["book", "concept", "author", "question"] as RecordType[]).map((t) => (
              <button key={t} className="btn small ghost" onClick={() => create(t)}>
                <Plus /> {typeDef(t).label}
              </button>
            ))}
          </div>
        )}
      </section>
      {menu}
      {ctxMenu}
    </div>
  );
}
