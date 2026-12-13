import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CornerDownLeft, Feather } from "lucide-react";
import { capture, undoCapture } from "../../db/repositories/capture";
import { CAPTURE_LABEL, parseCapture } from "../../lib/capture";
import { formatShortDate, formatWeekday, today } from "../../lib/dates";
import { formatMoney } from "../../lib/money";
import { RECURRENCE_LABEL } from "../../lib/recurrence";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../ui/Modal";

export const CAPTURE_PLACEHOLDER = "Anotar, tarefa, gasto… (ex.: pagar luz sex · café 12,50 · ? pergunta)";

/** Como a linha será entendida, em palavras (mostrado antes de gravar). */
export function describeCapture(text: string, ref = today()): string {
  if (!text.trim()) return "";
  const c = parseCapture(text, ref);
  const bits: string[] = [CAPTURE_LABEL[c.kind]];
  if (c.date) bits.push(`para ${formatWeekday(c.date)}, ${formatShortDate(c.date)}${c.time ? ` às ${c.time}` : ""}`);
  if (c.recurrence) bits.push(RECURRENCE_LABEL[c.recurrence].toLowerCase());
  if (c.project) bits.push(`projeto “${c.project}”`);
  if (c.amount !== null && (c.kind === "expense" || c.kind === "income")) bits.push(formatMoney(c.amount));
  if (c.tags.length) bits.push(c.tags.map((t) => `#${t}`).join(" "));
  if (c.priority) bits.push(`prioridade ${c.priority}`);
  return bits.join(" · ");
}

/** Linha de captura (Folha do dia e janela de captura). Enter grava; o destino aparece antes. */
export function CaptureLine({ autoFocus, onDone, big }: { autoFocus?: boolean; onDone?: () => void; big?: boolean }) {
  const navigate = useNavigate();
  const { fail, toast } = useFeedback();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const hint = useMemo(() => describeCapture(text), [text]);

  const submit = async () => {
    const value = text;
    if (!value.trim() || busy) return;
    setBusy(true);
    setText("");
    try {
      const r = await capture(value);
      toast(
        r.label,
        "ok",
        { label: "Desfazer", run: () => undoCapture(r).then(() => toast("Captura desfeita"), (e) => fail(e, "Não foi possível desfazer")) },
        { label: "Abrir", run: () => navigate(r.route) },
      );
      onDone?.();
    } catch (e) {
      setText(value);
      fail(e, "Não foi possível capturar");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`capture-line ${big ? "big" : ""}`}>
      <Feather size={16} className="capture-ic" />
      <input
        className="input bare"
        autoFocus={autoFocus}
        value={text}
        placeholder={CAPTURE_PLACEHOLDER}
        aria-label="Captura rápida"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
        }}
      />
      {hint && (
        <span className="capture-hint" aria-live="polite">
          → {hint} <CornerDownLeft size={12} />
        </span>
      )}
    </div>
  );
}

/** Janela de captura (Ctrl+Shift+Espaço, também a partir do atalho global do Windows). */
export function CaptureModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Capturar" onClose={onClose} className="capture-modal">
      <CaptureLine autoFocus big onDone={onClose} />
      <p className="faint small" style={{ marginTop: 10, lineHeight: 1.6 }}>
        Data vira tarefa (<i>hoje, amanhã, sex, 20/11</i>). Valor com vírgula ou R$ vira gasto (<i>café 12,50 #alimentação</i>); <i>+</i> no início, receita.{" "}
        <i>?</i> abre uma pergunta no Conhecimento; <i>intenção:</i>, uma intenção de oração; <i>nota:</i>, uma anotação. O resto vai para a Triagem.
      </p>
    </Modal>
  );
}
