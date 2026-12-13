import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { KIND_LABEL } from "../../config/areas";
import { typeDef } from "../../content/knowledge";
import { graphData, GraphData, listAreas } from "../../db/repositories/knowledge";
import { useQuery } from "../../hooks/useQuery";
import { Empty } from "../../components/ui/States";

const W = 960;
const H = 560;
const COLOR: Record<string, string> = { knowledge: "var(--viz-out)", note: "var(--viz-in)" };
const OTHER = "#8d8a84";

/**
 * Layout de forças simples e determinístico (sem aleatoriedade): repulsão entre todos os nós,
 * molas nas arestas e uma leve gravidade para o centro. Calculado uma vez por conjunto de dados.
 */
function layout(g: GraphData, iterations = 260): Map<string, { x: number; y: number }> {
  const n = g.nodes.length;
  const pos = g.nodes.map((_, i) => {
    const a = (i / Math.max(1, n)) * Math.PI * 2;
    const r = 160 + (i % 7) * 18;
    return { x: W / 2 + Math.cos(a) * r, y: H / 2 + Math.sin(a) * r };
  });
  const idx = new Map(g.nodes.map((nd, i) => [nd.id, i]));
  const edges = g.edges.map((e) => [idx.get(e.a)!, idx.get(e.b)!] as const).filter(([a, b]) => a !== undefined && b !== undefined);
  const k = Math.sqrt((W * H) / Math.max(1, n)) * 0.55;
  for (let it = 0; it < iterations; it++) {
    const t = 12 * (1 - it / iterations) + 0.5;
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = pos[i].x - pos[j].x;
        const dy = pos[i].y - pos[j].y;
        const d = Math.max(0.01, Math.hypot(dx, dy));
        const f = (k * k) / d;
        disp[i].x += (dx / d) * f;
        disp[i].y += (dy / d) * f;
        disp[j].x -= (dx / d) * f;
        disp[j].y -= (dy / d) * f;
      }
    for (const [a, b] of edges) {
      const dx = pos[a].x - pos[b].x;
      const dy = pos[a].y - pos[b].y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const f = (d * d) / k;
      disp[a].x -= (dx / d) * f;
      disp[a].y -= (dy / d) * f;
      disp[b].x += (dx / d) * f;
      disp[b].y += (dy / d) * f;
    }
    for (let i = 0; i < n; i++) {
      disp[i].x += (W / 2 - pos[i].x) * 0.02 * k * 0.1;
      disp[i].y += (H / 2 - pos[i].y) * 0.02 * k * 0.1;
      const d = Math.max(0.01, Math.hypot(disp[i].x, disp[i].y));
      pos[i].x = Math.min(W - 20, Math.max(20, pos[i].x + (disp[i].x / d) * Math.min(d, t)));
      pos[i].y = Math.min(H - 20, Math.max(20, pos[i].y + (disp[i].y / d) * Math.min(d, t)));
    }
  }
  return new Map(g.nodes.map((nd, i) => [nd.id, pos[i]]));
}

/** Grafo opcional das relações: ajuda a ver ligações, mas a biblioteca funciona sem ele. */
/** Número mínimo de relações para o grafo dizer alguma coisa. */
const MIN_EDGES = 8;

export function GraphView() {
  const navigate = useNavigate();
  const { data } = useQuery(graphData, [], ["knowledge", "relations", "items"]);
  const { data: areas = [] } = useQuery(listAreas, [], ["knowledge", "categories"]);
  const [onlyLinked, setOnlyLinked] = useState(true);
  const [areaId, setAreaId] = useState("");
  const [hover, setHover] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, z: 1 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  const g = useMemo<GraphData | null>(() => {
    if (!data) return null;
    const degree = new Map<string, number>();
    for (const e of data.edges) {
      degree.set(e.a, (degree.get(e.a) ?? 0) + 1);
      degree.set(e.b, (degree.get(e.b) ?? 0) + 1);
    }
    let nodes = data.nodes.filter((n) => !onlyLinked || degree.has(n.id));
    if (areaId) {
      const inArea = new Set(nodes.filter((n) => n.areaId === areaId).map((n) => n.id));
      const keep = new Set(inArea);
      for (const e of data.edges) {
        if (inArea.has(e.a)) keep.add(e.b);
        if (inArea.has(e.b)) keep.add(e.a);
      }
      nodes = nodes.filter((n) => keep.has(n.id));
    }
    const ids = new Set(nodes.slice(0, 300).map((n) => n.id));
    return { nodes: nodes.filter((n) => ids.has(n.id)), edges: data.edges.filter((e) => ids.has(e.a) && ids.has(e.b)) };
  }, [data, onlyLinked, areaId]);
  const pos = useMemo(() => (g ? layout(g) : new Map()), [g]);

  if (!g || !data) return null;
  // Abaixo de algumas relações o grafo é só um punhado de pontos soltos: diz o que falta.
  if (data.edges.length < MIN_EDGES)
    return (
      <Empty title={`O grafo aparece a partir de ${MIN_EDGES} relações.`} mark="⁂">
        <p className="muted small">
          {data.edges.length === 0 ? "Você ainda não tem nenhuma." : `Você tem ${data.edges.length}.`} Relacione registros pela ficha de cada um ou com links [[ ]] no texto.
        </p>
      </Empty>
    );
  const neighbors = new Set<string>();
  const focus = hover ?? selected;
  if (focus)
    for (const e of g.edges) {
      if (e.a === focus) neighbors.add(e.b);
      if (e.b === focus) neighbors.add(e.a);
    }
  const degree = (id: string) => g.edges.filter((e) => e.a === id || e.b === id).length;
  const sel = g.nodes.find((n) => n.id === selected);
  const areaName = (id: string | null) => areas.find((a) => a.id === id)?.name ?? "sem área";

  return (
    <>
      <div className="filters">
        <label className="check small">
          <input type="checkbox" checked={onlyLinked} onChange={(e) => setOnlyLinked(e.target.checked)} /> Só itens com relações
        </label>
        <select className="select compact" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
          <option value="">Todas as áreas</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <span className="grow" />
        <div className="viz-legend static">
          <span>
            <span className="viz-key" style={{ background: COLOR.knowledge }} /> Conhecimento
          </span>
          <span>
            <span className="viz-key" style={{ background: COLOR.note }} /> Anotações
          </span>
          <span>
            <span className="viz-key" style={{ background: OTHER }} /> Outros
          </span>
        </div>
        <button className="icon-btn" onClick={() => setView((v) => ({ ...v, z: Math.min(3, v.z * 1.25) }))} aria-label="Aproximar">
          <Plus />
        </button>
        <button className="icon-btn" onClick={() => setView((v) => ({ ...v, z: Math.max(0.4, v.z / 1.25) }))} aria-label="Afastar">
          <Minus />
        </button>
        <button className="icon-btn" onClick={() => setView({ x: 0, y: 0, z: 1 })} aria-label="Centralizar">
          <RotateCcw />
        </button>
      </div>
      {g.nodes.length === 0 ? (
        <Empty title="O grafo aparece quando houver relações.">
          <p className="muted small">Relacione registros entre si (painel de relações ou links [[ ]] no texto) para ver as ligações entre ideias.</p>
        </Empty>
      ) : (
        <div className="graph-wrap">
          <svg
            className="graph"
            viewBox={`${-view.x} ${-view.y} ${W / view.z} ${H / view.z}`}
            role="img"
            aria-label="Grafo das relações entre registros"
            onMouseDown={(e) => (drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y })}
            onMouseMove={(e) => {
              if (!drag.current) return;
              const scale = W / view.z / (e.currentTarget.clientWidth || W);
              setView({ ...view, x: drag.current.vx + (e.clientX - drag.current.x) * scale, y: drag.current.vy + (e.clientY - drag.current.y) * scale });
            }}
            onMouseUp={() => (drag.current = null)}
            onMouseLeave={() => (drag.current = null)}
          >
            {g.edges.map((e) => {
              const a = pos.get(e.a);
              const b = pos.get(e.b);
              if (!a || !b) return null;
              const lit = focus && (e.a === focus || e.b === focus);
              return <line key={`${e.a}${e.b}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={`g-edge ${lit ? "lit" : focus ? "dim" : ""}`} />;
            })}
            {g.nodes.map((n) => {
              const p = pos.get(n.id)!;
              const d = degree(n.id);
              const r = 4 + Math.min(6, d);
              const dim = focus && n.id !== focus && !neighbors.has(n.id);
              // Rótulos seletivos: todos em grafos pequenos; nos grandes, só os nós centrais e os do foco.
              const showLabel = n.id === focus || neighbors.has(n.id) || (!focus && (g.nodes.length <= 40 || d >= 2));
              return (
                <g
                  key={n.id}
                  className={`g-node ${dim ? "dim" : ""}`}
                  onMouseEnter={() => setHover(n.id)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => setSelected(n.id === selected ? null : n.id)}
                  onDoubleClick={() => navigate(`/item/${n.id}`)}
                >
                  <circle cx={p.x} cy={p.y} r={r + 6} fill="transparent" />
                  <circle cx={p.x} cy={p.y} r={r} fill={COLOR[n.kind] ?? OTHER} stroke="var(--c-bg)" strokeWidth={2} />
                  {showLabel && (
                    <text x={p.x + r + 5} y={p.y + 4} className="g-label">
                      {(n.title || "Sem título").slice(0, 38)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          {sel && (
            <div className="graph-card">
              <div className="serif-title">{sel.title || "Sem título"}</div>
              <div className="muted small">
                {sel.kind === "knowledge" ? typeDef(sel.type).label : KIND_LABEL[sel.kind as keyof typeof KIND_LABEL]} · {areaName(sel.areaId)} · {degree(sel.id)}{" "}
                {degree(sel.id) === 1 ? "ligação" : "ligações"}
              </div>
              {[...neighbors].slice(0, 8).map((id) => (
                <button key={id} className="ledger-row" onClick={() => setSelected(id)}>
                  <span className="t">{g.nodes.find((x) => x.id === id)?.title || "Sem título"}</span>
                </button>
              ))}
              <button className="btn small" style={{ marginTop: 8 }} onClick={() => navigate(`/item/${sel.id}`)}>
                Abrir
              </button>
            </div>
          )}
        </div>
      )}
      <p className="muted small">Passe o mouse para destacar as ligações, clique para ver os vizinhos, clique duplo para abrir. Arraste para mover a vista.</p>
    </>
  );
}
