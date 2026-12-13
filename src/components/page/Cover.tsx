import { useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { BUILTIN_COVERS } from "../../config/areas";
import { coverFileUrl, native } from "../../services/native";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../ui/Modal";

/** Capas são guardadas como `builtin:<chave>` (embutidas) ou `file:<nome>` (importadas). */
export function resolveCover(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith("builtin:")) return BUILTIN_COVERS[value.slice(8)]?.src ?? null;
  if (value.startsWith("file:")) return coverFileUrl(value.slice(5));
  return null;
}

interface Props {
  value: string | null;
  position: number;
  onChange?: (value: string | null) => void;
  onPosition?: (pos: number) => void;
  home?: boolean;
  /** Mostra "Adicionar capa" quando não há capa (desligue se a página já oferece o botão). */
  addTrigger?: boolean;
  /** Faixa de 48px (abas internas de uma área). */
  strip?: boolean;
}

export function Cover({ value, position, onChange, onPosition, home, addTrigger = true, strip }: Props) {
  const src = resolveCover(value);
  const [picking, setPicking] = useState(false);
  const [repositioning, setRepositioning] = useState(false);
  const [livePos, setLivePos] = useState<number | null>(null);
  const drag = useRef<{ y: number; start: number } | null>(null);
  const pos = livePos ?? position;

  if (!src) {
    return (
      <>
        {picking && onChange && <CoverPicker onPick={onChange} onClose={() => setPicking(false)} />}
        {onChange && addTrigger && <AddCoverTrigger onClick={() => setPicking(true)} />}
      </>
    );
  }

  const onMouseDown = (e: React.MouseEvent) => {
    if (!repositioning) return;
    drag.current = { y: e.clientY, start: pos };
    const h = (e.currentTarget as HTMLElement).clientHeight || 260;
    const move = (ev: MouseEvent) => {
      if (!drag.current) return;
      const delta = ((ev.clientY - drag.current.y) / h) * -60;
      setLivePos(Math.max(0, Math.min(100, drag.current.start + delta)));
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      drag.current = null;
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const finishReposition = () => {
    setRepositioning(false);
    if (livePos != null) onPosition?.(Math.round(livePos));
    setLivePos(null);
  };

  return (
    <div className={`cover ${home ? "home" : ""} ${strip ? "strip" : ""} ${repositioning ? "repositioning" : ""}`} onMouseDown={onMouseDown}>
      <img src={src} alt="" draggable={false} style={{ objectPosition: `center ${pos}%` }} />
      {onChange && (
        <div className="cover-tools" onMouseDown={(e) => e.stopPropagation()}>
          {repositioning ? (
            <>
              <button onClick={finishReposition}>Salvar posição</button>
              <button
                onClick={() => {
                  setRepositioning(false);
                  setLivePos(null);
                }}
              >
                Cancelar
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setPicking(true)}>Trocar</button>
              {onPosition && <button onClick={() => setRepositioning(true)}>Reposicionar</button>}
              <button onClick={() => onChange(null)}>Remover</button>
            </>
          )}
        </div>
      )}
      {picking && onChange && <CoverPicker onPick={onChange} onClose={() => setPicking(false)} />}
    </div>
  );
}

function AddCoverTrigger({ onClick }: { onClick: () => void }) {
  return (
    <div style={{ height: 64 }} className="page-body">
      <div className="page-head-tools" style={{ paddingTop: 28 }}>
        <button className="btn ghost small" onClick={onClick}>
          <ImagePlus /> Adicionar capa
        </button>
      </div>
    </div>
  );
}

export function CoverPicker({ onPick, onClose }: { onPick: (v: string | null) => void; onClose: () => void }) {
  const { fail } = useFeedback();
  const importLocal = async () => {
    try {
      const stored = await native.importCover();
      if (stored) {
        onPick(`file:${stored}`);
        onClose();
      }
    } catch (e) {
      fail(e, "Não foi possível importar a imagem");
    }
  };
  return (
    <Modal title="Capa" onClose={onClose} wide>
      <div className="cover-grid">
        {Object.entries(BUILTIN_COVERS).map(([key, c]) => (
          <button
            key={key}
            title={c.label}
            onClick={() => {
              onPick(`builtin:${key}`);
              onClose();
            }}
          >
            <img src={c.src} alt={c.label} style={{ objectPosition: `center ${c.position}%` }} />
          </button>
        ))}
      </div>
      <div className="toolbar" style={{ marginTop: 14 }}>
        <button className="btn" onClick={importLocal}>
          <ImagePlus /> Importar imagem do computador
        </button>
        <span className="grow" />
        <span className="faint" style={{ fontSize: 12 }}>
          Gravuras de domínio público (G. Doré, G. B. Piranesi)
        </span>
      </div>
    </Modal>
  );
}
