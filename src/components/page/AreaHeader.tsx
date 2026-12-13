import { ReactNode } from "react";
import { AreaDef, BUILTIN_COVERS } from "../../config/areas";
import { usePrefs } from "../../state/prefs";
import { Cover } from "./Cover";

/**
 * Cabeçalho editorial de uma área, reproduzindo a estrutura das referências:
 * capa panorâmica → título grande → linhas de metadados → divisória.
 */
/**
 * `strip`: abas internas da área. A capa vira uma faixa de 48px (outro recorte da mesma
 * gravura), o título diminui e os metadados não se repetem: o conteúdo começa perto do topo.
 */
export function AreaHeader({ area, meta, children, wide, strip }: { area: AreaDef; meta?: ReactNode; children?: ReactNode; wide?: boolean; strip?: boolean }) {
  const { prefs, update } = usePrefs();
  const custom = prefs.areaCovers[area.key];
  const cover = custom?.cover ?? `builtin:${area.cover}`;
  const position = custom?.position ?? BUILTIN_COVERS[area.cover]?.position ?? 50;

  const setCover = (value: string | null, pos = position) =>
    update({ areaCovers: { ...prefs.areaCovers, [area.key]: { cover: value ?? "", position: pos } } });

  return (
    <>
      <Cover
        value={cover || null}
        strip={strip}
        position={strip ? Math.min(100, position + 22) : position}
        onChange={(v) => setCover(v, v === `builtin:${area.cover}` ? BUILTIN_COVERS[area.cover].position : 50)}
        onPosition={(p) => setCover(cover, p)}
      />
      <div className={`page-body ${wide ? "wide" : ""}`}>
        <h1 className={`page-title ${strip ? "small" : ""}`} style={{ marginTop: strip ? "var(--sp-5)" : cover ? "var(--sp-6)" : "var(--sp-4)" }}>
          {area.label}
        </h1>
        {meta && !strip && <div className="meta">{meta}</div>}
        <hr className="divider" />
        {children}
      </div>
    </>
  );
}
