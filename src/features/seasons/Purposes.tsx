import { useEffect, useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { listFinCategories } from "../../db/repositories/finance";
import { createPurpose, deletePurpose, getPurposeReview, listPurposes, Purpose, PurposeKind, setPurposeDone, setPurposeReview } from "../../db/repositories/seasons";
import { useQuery } from "../../hooks/useQuery";
import { today } from "../../lib/dates";
import { formatMoney, parseMoney } from "../../lib/money";
import { Period, PERIOD_LABEL } from "../../lib/seasons";
import { useFeedback } from "../../state/feedback";

const KIND_LABEL: Record<PurposeKind, string> = { study: "Estudo", prayer: "Oração", alms: "Esmola / doação", free: "Livre" };

const fmt = (p: Purpose, v: number) => (p.kind === "study" ? `${Math.round((v / 60) * 10) / 10} h` : p.kind === "prayer" ? `${v} dias` : formatMoney(v));

/** Propósitos de um tempo litúrgico: medidos pelos registros (estudo, oração, esmola) ou marcados à mão. */
export function Purposes({ year, period }: { year: number; period: Period }) {
  const { fail } = useFeedback();
  const { data: list = [] } = useQuery(() => listPurposes(year, period.key), [year, period.key], ["prayer", "study", "finance"]);
  const { data: cats = [] } = useQuery(() => listFinCategories("expense"), [], ["finance"]);
  const [form, setForm] = useState({ kind: "prayer" as PurposeKind, text: "", target: "", categoryId: "" });
  const [review, setReview] = useState("");
  const ended = period.to < today();

  useEffect(() => {
    getPurposeReview(year, period.key).then(setReview, () => undefined);
  }, [year, period.key]);
  useEffect(() => {
    if (!form.categoryId && cats.length) {
      const guess = cats.find((c) => /doa|d[íi]zimo|esmola|oferta/i.test(c.name)) ?? cats[0];
      setForm((f) => ({ ...f, categoryId: guess.id }));
    }
  }, [cats, form.categoryId]);

  const add = async () => {
    try {
      const target = form.kind === "study" ? Number(form.target.replace(",", ".")) * 60 : form.kind === "alms" ? parseMoney(form.target) : Number(form.target);
      await createPurpose({ year, period: period.key, kind: form.kind, text: form.text, target, categoryId: form.categoryId || null });
      setForm({ ...form, text: "", target: "" });
    } catch (e) {
      fail(e, "Propósito não criado");
    }
  };

  return (
    <section className="purposes">
      <h2 className="section-sub">Propósitos · {PERIOD_LABEL[period.key]}</h2>
      {list.length === 0 && <p className="muted small">Nenhum propósito para este tempo. Eles são seus: escreva-os com as suas palavras.</p>}
      {list.map((p) => {
        const pct = p.target ? Math.min(100, Math.round((p.progress / p.target) * 100)) : p.done ? 100 : 0;
        return (
          <div key={p.id} className="purpose">
            {p.kind === "free" ? (
              <button className={`task-check ${p.done ? "done" : ""}`} role="checkbox" aria-checked={p.done} aria-label="Cumprido" onClick={() => setPurposeDone(p.id, !p.done).catch(fail)}>
                {p.done && <Check />}
              </button>
            ) : (
              <span className="purpose-kind">{KIND_LABEL[p.kind]}</span>
            )}
            <div className="purpose-main">
              <div className="serif-inline">{p.text}</div>
              {p.target != null && (
                <>
                  <div className="progress" aria-hidden>
                    <div style={{ width: `${pct}%` }} />
                  </div>
                  <span className="faint small">
                    {fmt(p, p.progress)} de {fmt(p, p.target)}
                  </span>
                </>
              )}
            </div>
            <button className="icon-btn small" title="Excluir propósito" onClick={() => deletePurpose(p.id).catch(fail)}>
              <Trash2 />
            </button>
          </div>
        );
      })}
      {!ended && (
        <div className="toolbar purpose-add">
          <select className="select compact" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as PurposeKind })} aria-label="Tipo">
            {(Object.keys(KIND_LABEL) as PurposeKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
          <input className="input" style={{ flex: 1, minWidth: 200 }} value={form.text} placeholder="Ex.: rezar as Laudes · jejum às sextas · ler o Evangelho de Marcos" onChange={(e) => setForm({ ...form, text: e.target.value })} />
          {form.kind !== "free" && (
            <input
              className="input mono"
              style={{ width: 120 }}
              value={form.target}
              placeholder={form.kind === "study" ? "horas" : form.kind === "prayer" ? "dias" : "R$"}
              aria-label="Meta"
              onChange={(e) => setForm({ ...form, target: e.target.value })}
            />
          )}
          {form.kind === "alms" && (
            <select className="select compact" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} aria-label="Categoria que conta">
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <button className="btn small primary" onClick={add}>
            <Plus /> Propósito
          </button>
        </div>
      )}
      {(ended || list.length > 0) && (
        <div className="field" style={{ marginTop: 16 }}>
          <label>{ended ? "Revisão do tempo" : "Notas (a revisão, ao fim do tempo)"}</label>
          <textarea className="textarea serif-text" value={review} onChange={(e) => setReview(e.target.value)} onBlur={() => setPurposeReview(year, period.key, review).catch(fail)} />
        </div>
      )}
    </section>
  );
}
