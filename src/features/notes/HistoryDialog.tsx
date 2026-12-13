import { useMemo, useState } from "react";
import { History, RotateCcw, Save, Trash2 } from "lucide-react";
import { deleteVersion, getVersion, listVersions, MAX_VERSIONS, restoreVersion, saveVersionNow, Version, VersionReason } from "../../db/repositories/notebooks";
import { useQuery } from "../../hooks/useQuery";
import { formatDateTime } from "../../lib/dates";
import { diffStats, lineDiff } from "../../lib/diff";
import { relativeTime } from "../../lib/text";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";
import { Empty } from "../../components/ui/States";

const REASON: Record<VersionReason, string> = {
  auto: "automática",
  manual: "guardada à mão",
  restore: "antes de restaurar",
};

interface Props {
  itemId: string;
  /** Estado atual da página (já com as edições ainda não gravadas). */
  current: { title: string; content: string };
  /** Grava o que estiver pendente antes de criar ou restaurar versões. */
  flush: () => Promise<void>;
  onRestored: (v: Version) => void;
  onClose: () => void;
}

/**
 * Histórico básico da página: lista de versões guardadas, o texto de cada uma e a diferença
 * linha a linha em relação ao texto atual. Restaurar guarda antes o estado atual.
 */
export function HistoryDialog({ itemId, current, flush, onRestored, onClose }: Props) {
  const { fail, confirm, toast } = useFeedback();
  const { data: versions = [], reload } = useQuery(() => listVersions(itemId), [itemId], ["items"]);
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<"diff" | "text">("diff");
  const sel = selected ?? versions[0]?.id ?? null;
  const { data: version } = useQuery(async () => (sel ? getVersion(sel) : null), [sel]);

  const diff = useMemo(() => (version ? lineDiff(version.content, current.content) : []), [version, current.content]);
  const stats = diffStats(diff);
  const titleChanged = version && version.title !== current.title;

  const saveNow = async () => {
    try {
      await flush();
      const saved = await saveVersionNow(itemId);
      toast(saved ? "Versão guardada." : "Nada mudou desde a última versão.", saved ? "ok" : undefined);
      reload();
    } catch (e) {
      fail(e, "Não foi possível guardar a versão");
    }
  };

  const restore = async () => {
    if (!version) return;
    const ok = await confirm({
      title: "Restaurar esta versão?",
      body: `A página volta ao texto de ${formatDateTime(version.createdAt)}. O texto atual é guardado no histórico antes, então dá para voltar atrás.`,
      confirmLabel: "Restaurar",
    });
    if (!ok) return;
    try {
      await flush();
      const v = await restoreVersion(version.id);
      onRestored(v);
      toast("Versão restaurada.", "ok");
      onClose();
    } catch (e) {
      fail(e, "Não foi possível restaurar");
    }
  };

  const remove = async () => {
    if (!version) return;
    await deleteVersion(version.id).catch(fail);
    setSelected(null);
  };

  return (
    <Modal
      title="Histórico da página"
      wide
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={saveNow} title="Guarda o texto atual como uma versão, agora">
            <Save /> Guardar versão agora
          </button>
          <span style={{ flex: 1 }} />
          {version && (
            <button className="btn ghost" onClick={remove} title="Apagar só esta versão do histórico">
              <Trash2 />
            </button>
          )}
          <button className="btn primary" disabled={!version} onClick={restore}>
            <RotateCcw /> Restaurar esta versão
          </button>
        </>
      }
    >
      {versions.length === 0 ? (
        <Empty title="Ainda sem versões." mark="↺">
          <p className="muted small" style={{ maxWidth: 460, margin: "0 auto" }}>
            Enquanto você escreve, o app guarda o texto anterior no máximo a cada 10 minutos (as {MAX_VERSIONS} versões mais recentes de cada página). Use “Guardar
            versão agora” antes de uma revisão grande.
          </p>
        </Empty>
      ) : (
        <div className="nb-history">
          <aside className="nb-history-list">
            {versions.map((v) => (
              <button key={v.id} className={`nb-version ${v.id === sel ? "on" : ""}`} onClick={() => setSelected(v.id)}>
                <span className="nb-version-when">{formatDateTime(v.createdAt)}</span>
                <span className="nb-version-meta">
                  {relativeTime(v.createdAt)} · {REASON[v.reason]} · {v.chars} caract.
                </span>
              </button>
            ))}
          </aside>
          <section className="nb-history-view">
            {version && (
              <>
                <div className="nb-history-bar">
                  <div className="seg">
                    <button className={mode === "diff" ? "on" : ""} onClick={() => setMode("diff")}>
                      Comparar com o atual
                    </button>
                    <button className={mode === "text" ? "on" : ""} onClick={() => setMode("text")}>
                      Texto da versão
                    </button>
                  </div>
                  {mode === "diff" && (
                    <span className="muted small">
                      {stats.added === 0 && stats.removed === 0 && !titleChanged ? "igual ao texto atual" : `+${stats.added} −${stats.removed} linhas`}
                    </span>
                  )}
                </div>
                {titleChanged && (
                  <p className="small muted">
                    Título nesta versão: <span className="serif-inline">“{version.title || "Sem título"}”</span>
                  </p>
                )}
                {mode === "text" ? (
                  <pre className="nb-version-text">{version.content || "(página vazia)"}</pre>
                ) : (
                  <div className="nb-diff" aria-label="Diferenças: linhas com − existiam nesta versão; com + existem no texto atual">
                    {diff.map((l, i) => (
                      <div key={i} className={`nb-diff-line ${l.op}`}>
                        <span className="nb-diff-op">{l.op === "add" ? "+" : l.op === "del" ? "−" : " "}</span>
                        <span>{l.text || " "}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}
      <p className="faint small" style={{ marginTop: 10 }}>
        <History size={12} style={{ verticalAlign: -2 }} /> Na comparação, <b>−</b> marca linhas que existiam nesta versão e <b>+</b> linhas do texto atual.
      </p>
    </Modal>
  );
}
