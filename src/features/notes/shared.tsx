import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bookmark, Search, X } from "lucide-react";
import { BUILTIN_COVERS } from "../../config/areas";
import { createNotebook, Notebook, PageHit, searchPages, updateNotebook } from "../../db/repositories/notebooks";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";
import { Snippet } from "../../components/search/SearchPalette";
import { resolveCover } from "../../components/page/Cover";

/** Identificador de rota das folhas soltas (páginas sem caderno). */
export const LOOSE = "soltas";
export const notebookPath = (id: string | null) => `/anotacoes/caderno/${id ?? LOOSE}`;
export const pageLabel = (n: number) => (n > 0 ? `p. ${n}` : "arquivada");

/** Fita do marcador, com o rótulo quando houver. */
export function Ribbon({ label }: { label: string | null }) {
  if (label === null) return null;
  return (
    <span className="nb-ribbon" title={label ? `Marcador: ${label}` : "Marcador"}>
      <Bookmark size={12} fill="currentColor" />
      {label && <span>{label}</span>}
    </span>
  );
}

/** Criar ou editar um caderno: nome, descrição e capa (gravuras embutidas ou nenhuma). */
export function NotebookDialog({ notebook, onClose, onSaved }: { notebook?: Notebook; onClose: () => void; onSaved?: (id: string) => void }) {
  const { fail } = useFeedback();
  const [name, setName] = useState(notebook?.name ?? "");
  const [description, setDescription] = useState(notebook?.description ?? "");
  const [cover, setCover] = useState<string | null>(notebook?.cover ?? null);
  const [frontMatter, setFrontMatter] = useState(notebook?.frontMatter ?? 0);

  const save = async () => {
    try {
      if (notebook) {
        await updateNotebook(notebook.id, { name, description, cover, frontMatter });
        onSaved?.(notebook.id);
      } else {
        const id = await createNotebook({ name, description, cover });
        if (frontMatter) await updateNotebook(id, { frontMatter });
        onSaved?.(id);
      }
      onClose();
    } catch (e) {
      fail(e, "Não foi possível salvar o caderno");
    }
  };

  return (
    <Modal
      title={notebook ? "Editar caderno" : "Novo caderno"}
      onClose={onClose}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" onClick={save}>
            Salvar
          </button>
        </>
      }
    >
      <div className="field">
        <label>Nome</label>
        <input className="input" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
      </div>
      <div className="field">
        <label>Descrição (opcional)</label>
        <textarea className="textarea" maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="field">
        <label>Páginas preliminares em romanos</label>
        <input
          className="input"
          type="number"
          min={0}
          max={50}
          style={{ width: 90 }}
          value={frontMatter}
          onChange={(e) => setFrontMatter(Math.max(0, Math.min(50, Math.trunc(Number(e.target.value) || 0))))}
        />
        <p className="faint small" style={{ marginTop: 4 }}>
          As primeiras páginas recebem i, ii, iii…; a numeração arábica recomeça em 1 depois delas. 0 desliga.
        </p>
      </div>
      <div className="field">
        <label>Capa</label>
        <div className="nb-cover-pick">
          <button
            type="button"
            className={`nb-cover-opt plain ${cover === null ? "on" : ""}`}
            style={{ backgroundColor: notebook ? clothFor(notebook.id) : "#3e474b" }}
            onClick={() => setCover(null)}
            title="Sem gravura: encadernação em tecido com as iniciais"
          >
            <span>Tecido</span>
          </button>
          {Object.entries(BUILTIN_COVERS).map(([key, c]) => (
            <button
              type="button"
              key={key}
              className={`nb-cover-opt ${cover === `builtin:${key}` ? "on" : ""}`}
              title={c.label}
              onClick={() => setCover(`builtin:${key}`)}
            >
              <img src={c.src} alt={c.label} style={{ objectPosition: `50% ${c.position}%` }} />
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

/** Tecidos de encadernação: tons apagados, distintos entre si e legíveis com texto marfim. */
export const CLOTHS = ["#5b2c29", "#2f4a3b", "#2a3550", "#7a5c27", "#3e474b", "#4b3045", "#553d2b", "#4c4b2c"] as const;

/** Cor fixa por caderno: deriva do id (FNV-1a), então não muda quando o nome muda. */
export function clothFor(id: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  return CLOTHS[h % CLOTHS.length];
}

/** Duas iniciais: das duas primeiras palavras, ou as duas primeiras letras de um nome só. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => /\p{L}/u.test(w));
  if (words.length === 0) return "·";
  const letters = (w: string) => w.match(/\p{L}/gu) ?? [];
  const first = (w: string | undefined) => (w ? (letters(w)[0] ?? "") : "");
  const out = words.length >= 2 ? first(words[0]) + first(words[1]) : letters(words[0] ?? "").slice(0, 2).join("");
  return out.toUpperCase();
}

/** Capa do caderno na estante: gravura escolhida ou encadernação em tecido com as iniciais. */
export function NotebookCover({ id, cover, name }: { id: string; cover: string | null; name: string }) {
  const src = resolveCover(cover);
  return (
    <div className={`nb-card-cover ${src ? "" : "cloth"}`} style={src ? undefined : { backgroundColor: clothFor(id) }}>
      {src ? <img src={src} alt="" /> : <span className="nb-card-initial">{initialsOf(name)}</span>}
    </div>
  );
}

/** Campo de busca nas anotações (FTS) com resultados logo abaixo. */
export function NotesSearch({ scope, placeholder, onActive }: { scope?: string | null; placeholder: string; onActive?: (active: boolean) => void }) {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [hits, setHits] = useState<PageHit[] | null>(null);

  useEffect(() => {
    const q = text.trim();
    onActive?.(q.length > 0);
    if (!q) {
      setHits(null);
      return;
    }
    let alive = true;
    const t = window.setTimeout(() => {
      searchPages(q, scope).then((h) => alive && setHits(h), () => alive && setHits([]));
    }, 160);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, scope]);

  return (
    <div className="nb-search">
      <div className="nb-search-box">
        <Search size={15} />
        <input
          className="input bare"
          placeholder={placeholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setText("")}
          aria-label={placeholder}
        />
        {text && (
          <button className="icon-btn small" title="Limpar busca" onClick={() => setText("")}>
            <X />
          </button>
        )}
      </div>
      {hits && (
        <div className="nb-hits">
          {hits.length === 0 ? (
            <p className="muted small nb-hits-empty">Nada encontrado para “{text.trim()}”.</p>
          ) : (
            hits.map((h) => (
              <button key={h.id} className="nb-hit" onClick={() => navigate(`/item/${h.id}`)}>
                <span className="nb-hit-title">{h.title || "Sem título"}</span>
                {scope === undefined && <span className="nb-hit-nb">{h.notebookName ?? "Folhas soltas"}</span>}
                <span className="nb-hit-snippet">
                  <Snippet text={h.snippet} />
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
