import { useMemo, useState } from "react";
import { FileUp } from "lucide-react";
import { importHighlights } from "../../db/repositories/knowledge";
import { groupByWork, Highlight, looksLikeKindle, parseKindleClippings, parsePlainHighlights } from "../../lib/highlights";
import { native } from "../../services/native";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";

/**
 * Importar destaques de leitura: cole o conteúdo do "My Clippings.txt" do Kindle (ou escolha o
 * arquivo), ou cole trechos de qualquer outra fonte, um por parágrafo. Nada é gravado antes da
 * revisão; cada destaque vira uma citação ligada à obra e entra no Florilégio.
 */
export function ImportHighlights({ onClose }: { onClose: () => void }) {
  const { fail, toast } = useFeedback();
  const [text, setText] = useState("");
  const [work, setWork] = useState("");
  const [author, setAuthor] = useState("");
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);

  const kindle = looksLikeKindle(text);
  const list: Highlight[] = useMemo(
    () => (kindle ? parseKindleClippings(text) : work.trim() ? parsePlainHighlights(text, work, author) : []),
    [text, kindle, work, author],
  );
  const chosen = list.filter((_, i) => !skip.has(i));
  const groups = groupByWork(list);

  const pickFile = async () => {
    try {
      const f = await native.importAttachment();
      if (!f) return;
      const bytes = await native.readStoredFile(f.storedPath);
      // A cópia feita pelo diálogo só serve para a leitura: não fica guardada.
      await native.deleteAttachment(f.storedPath).catch(() => undefined);
      setText(new TextDecoder("utf-8").decode(bytes));
      setSkip(new Set());
    } catch (e) {
      fail(e, "Não foi possível ler o arquivo");
    }
  };

  const save = async () => {
    if (!chosen.length) return;
    setBusy(true);
    try {
      const r = await importHighlights(chosen);
      toast(
        `${r.quotes} ${r.quotes === 1 ? "citação importada" : "citações importadas"}${r.books ? `, ${r.books} ${r.books === 1 ? "obra nova" : "obras novas"}` : ""}${r.skipped ? ` · ${r.skipped} já existiam` : ""}.`,
        "ok",
      );
      onClose();
    } catch (e) {
      fail(e, "Não foi possível importar");
    } finally {
      setBusy(false);
    }
  };

  let index = 0;
  return (
    <Modal
      title="Importar destaques de leitura"
      onClose={onClose}
      wide
      footer={
        <>
          <span className="muted small">{list.length ? `${chosen.length} de ${list.length} selecionados` : ""}</span>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" disabled={!chosen.length || busy} onClick={save}>
            Importar {chosen.length || ""}
          </button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        Do Kindle: conecte-o ao computador e escolha <span className="mono">documents/My Clippings.txt</span>, ou cole o conteúdo. De outra fonte: cole os trechos, um por
        parágrafo, e diga de que obra são. Cada destaque vira uma citação ligada à obra e aparece no Florilégio.
      </p>
      <div className="toolbar" style={{ marginBottom: 8 }}>
        <button className="btn small" onClick={pickFile}>
          <FileUp /> Escolher arquivo…
        </button>
        {text && <span className="faint small">{kindle ? "Formato do Kindle reconhecido" : "Texto livre: um trecho por parágrafo"}</span>}
      </div>
      <textarea
        className="textarea mono"
        style={{ minHeight: 120, fontSize: 12 }}
        value={text}
        placeholder="Cole aqui os destaques…"
        aria-label="Destaques"
        onChange={(e) => {
          setText(e.target.value);
          setSkip(new Set());
        }}
      />
      {text && !kindle && (
        <div className="field-row">
          <div className="field">
            <label htmlFor="hl-work">Obra</label>
            <input id="hl-work" className="input" value={work} onChange={(e) => setWork(e.target.value)} placeholder="Título do livro ou artigo" />
          </div>
          <div className="field">
            <label htmlFor="hl-author">Autor</label>
            <input id="hl-author" className="input" value={author} onChange={(e) => setAuthor(e.target.value)} />
          </div>
        </div>
      )}
      {groups.length > 0 && (
        <div className="hl-review">
          {groups.map((g) => (
            <section key={g.work}>
              <h3 className="hl-work">
                {g.work}
                {g.author && <span className="faint"> · {g.author}</span>}
                <span className="faint small"> · {g.items.length}</span>
              </h3>
              {g.items.map((h) => {
                const i = list.indexOf(h, index);
                index = i + 1;
                return (
                  <label key={i} className="hl-item">
                    <input
                      type="checkbox"
                      checked={!skip.has(i)}
                      onChange={(e) => {
                        const next = new Set(skip);
                        if (e.target.checked) next.delete(i);
                        else next.add(i);
                        setSkip(next);
                      }}
                    />
                    <span>
                      <span className="serif-inline">{h.text}</span>
                      {h.locator && <span className="faint small"> · {h.locator}</span>}
                    </span>
                  </label>
                );
              })}
            </section>
          ))}
        </div>
      )}
      {text && !list.length && (kindle || work.trim()) && <p className="muted small">Nenhum destaque encontrado no texto.</p>}
    </Modal>
  );
}
