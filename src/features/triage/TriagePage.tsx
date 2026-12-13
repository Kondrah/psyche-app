import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Inbox, Undo2 } from "lucide-react";
import { inboxCount, listInbox, triage, undoTriage } from "../../db/repositories/capture";
import { CaptureKind } from "../../lib/capture";
import { relativeTime } from "../../lib/text";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { PageFrame } from "../../components/layout/PageFrame";
import { CaptureLine } from "../../components/capture/Capture";
import { Empty } from "../../components/ui/States";

type Dest = Exclude<CaptureKind, "inbox"> | "discard";

/** Teclas da triagem (relatório: T tarefa, N nota, G gasto, K conhecimento, O intenção). */
const KEYS: { key: string; dest: Dest; label: string }[] = [
  { key: "t", dest: "task", label: "Tarefa" },
  { key: "n", dest: "note", label: "Nota" },
  { key: "g", dest: "expense", label: "Gasto" },
  { key: "k", dest: "question", label: "Conhecimento" },
  { key: "o", dest: "intention", label: "Intenção" },
  { key: "d", dest: "discard", label: "Descartar" },
];

/**
 * A Triagem: a primeira tarefa de Psiquê foi separar um monte de grãos misturados. Aqui, cada
 * coisa capturada sem destino vai, com uma tecla, para a sua área.
 */
export function TriagePage() {
  const navigate = useNavigate();
  const { fail, toast } = useFeedback();
  const { data: items = [], loading } = useQuery(listInbox, [], ["inbox"]);
  const [sel, setSel] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const current = items[Math.min(sel, items.length - 1)];

  const act = async (dest: Dest) => {
    if (!current) return;
    try {
      const text = editing ?? undefined;
      const saved = await triage(current.id, dest, text);
      setEditing(null);
      const undo = { label: "Desfazer", run: () => undoTriage(current.id).catch(fail) };
      if (saved) toast(saved.label, "ok", undo);
      else toast("Descartado.", "info", undo);
    } catch (e) {
      fail(e, "Não foi possível triar");
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement).isContentEditable) return;
      if (document.querySelector(".overlay")) return;
      const k = e.key.toLowerCase();
      if (k === "arrowdown" || k === "j") (e.preventDefault(), setSel((s) => Math.min(items.length - 1, s + 1)));
      else if (k === "arrowup") (e.preventDefault(), setSel((s) => Math.max(0, s - 1)));
      else if (k === "e" && current) (e.preventDefault(), setEditing(current.text));
      else {
        const hit = KEYS.find((x) => x.key === k);
        if (hit) (e.preventDefault(), void act(hit.dest));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <PageFrame crumbs={[{ label: "A Triagem", icon: <Inbox size={15} /> }]}>
      <div className="page">
        <div className="page-body triage">
          <h1 className="page-title" style={{ marginTop: "var(--sp-10)" }}>
            A Triagem
          </h1>
          <p className="serif-text muted triage-lede">
            A primeira tarefa de Psiquê foi separar um monte de grãos misturados. Aqui, cada coisa capturada vai, com uma tecla, para o seu lugar.
          </p>
          <CaptureLine />

          {!loading && items.length === 0 && (
            <Empty title="Caixa vazia." mark="⁂" vignette={{ cover: "abismo" }}>
              <p className="muted small">O que você capturar sem destino claro espera aqui até ganhar um lugar.</p>
              <button
                className="btn"
                style={{ marginTop: 12 }}
                onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", ctrlKey: true, shiftKey: true }))}
              >
                Capturar agora <kbd>Ctrl+Shift+Espaço</kbd>
              </button>
            </Empty>
          )}

          {items.length > 0 && (
            <>
              <div className="triage-keys" role="group" aria-label="Destinos">
                {KEYS.map((k) => (
                  <button key={k.key} className={`btn small ${k.dest === "discard" ? "ghost" : ""}`} onClick={() => act(k.dest)} disabled={!current}>
                    <kbd>{k.key.toUpperCase()}</kbd> {k.label}
                  </button>
                ))}
                <span className="grow" />
                <span className="faint small">
                  {items.length} {items.length === 1 ? "item" : "itens"} · ↑↓ ou J para mover · E para editar
                </span>
              </div>
              <ol className="triage-list">
                {items.map((it, i) => (
                  <li key={it.id} className={`triage-item ${it === current ? "on" : ""}`} onClick={() => setSel(i)} aria-current={it === current}>
                    {it === current && editing !== null ? (
                      <input
                        className="input"
                        autoFocus
                        value={editing}
                        onChange={(e) => setEditing(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setEditing(null);
                          if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
                        }}
                        aria-label="Editar antes de triar"
                      />
                    ) : (
                      <span className="triage-text">{it.text}</span>
                    )}
                    <span className="faint small">{relativeTime(it.createdAt)}</span>
                  </li>
                ))}
              </ol>
            </>
          )}
          <p className="faint small" style={{ marginTop: 24 }}>
            <Undo2 size={12} style={{ verticalAlign: -2 }} /> Toda triagem pode ser desfeita pelo aviso que aparece em seguida. Para gasto, o texto precisa ter o valor (ex.: 12,50).{" "}
            <button className="link" onClick={() => navigate("/configuracoes")}>
              Conta usada para gastos
            </button>
          </p>
        </div>
      </div>
    </PageFrame>
  );
}

export { inboxCount };
