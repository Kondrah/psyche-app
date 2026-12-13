import { useState } from "react";
import { Bell, Check, Plus, Trash2 } from "lucide-react";
import { PRAYERS } from "../../content/prayers";
import { createNovena, deleteNovena, listNovenas, Novena, novenaDay, novenaEnd, prayerText, setNovenaDay } from "../../db/repositories/novenas";
import { listPrayerItems } from "../../db/repositories/prayer";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, today } from "../../lib/dates";
import { useFeedback } from "../../state/feedback";
import { Empty } from "../../components/ui/States";
import { Modal } from "../../components/ui/Modal";

/** Novenas: nove dias com a oração escolhida do acervo ou colada; cada dia é marcado à mão. */
export function NovenasView() {
  const { fail, confirm } = useFeedback();
  const { data: list = [] } = useQuery(listNovenas, [], ["prayer"]);
  const [creating, setCreating] = useState(false);
  const [reading, setReading] = useState<Novena | null>(null);
  const t = today();
  const current = list.filter((n) => novenaEnd(n.startDate) >= t);
  const past = list.filter((n) => novenaEnd(n.startDate) < t);

  const row = (n: Novena) => {
    const day = novenaDay(n.startDate, t);
    return (
      <article key={n.id} className="novena">
        <header>
          <button className="serif-title linklike" onClick={() => setReading(n)}>
            {n.title}
          </button>
          <span className="muted small">
            {formatShortDate(n.startDate)} a {formatShortDate(novenaEnd(n.startDate))}
            {day ? ` · hoje é o ${day}º dia` : n.startDate > t ? " · ainda não começou" : ""}
            {n.reminderTime && (
              <>
                {" · "}
                <Bell size={12} /> {n.reminderTime}
              </>
            )}
          </span>
          <span className="grow" />
          <button
            className="icon-btn small"
            title="Excluir novena"
            onClick={async () => (await confirm({ title: "Excluir novena?", body: n.title, confirmLabel: "Excluir", danger: true })) && deleteNovena(n.id).catch(fail)}
          >
            <Trash2 />
          </button>
        </header>
        {n.intention && <p className="serif-text muted">{n.intention}</p>}
        <div className="novena-days" role="group" aria-label="Dias da novena">
          {Array.from({ length: 9 }, (_, i) => i + 1).map((d) => {
            const done = n.doneDays.includes(d);
            const future = d > (day ?? (n.startDate > t ? 0 : 9));
            return (
              <button
                key={d}
                className={`novena-day ${done ? "done" : ""} ${d === day ? "today" : ""}`}
                aria-pressed={done}
                disabled={future && !done}
                title={future ? "Ainda não chegou" : done ? "Desmarcar" : "Marcar como rezado"}
                onClick={() => setNovenaDay(n.id, d, !done).catch(fail)}
              >
                {done ? <Check size={13} /> : d}
              </button>
            );
          })}
        </div>
      </article>
    );
  };

  return (
    <div className="novenas">
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <span className="grow" />
        <button className="btn small" onClick={() => setCreating(true)}>
          <Plus /> Nova novena
        </button>
      </div>
      {list.length === 0 && (
        <Empty title="Nenhuma novena." vignette={{ cover: "oracoes", at: [70, 55] }}>
          <p className="muted small">Escolha uma oração do acervo ou cole o texto da novena, e a data de início. O app acompanha os nove dias.</p>
          <button className="btn" style={{ marginTop: 12 }} onClick={() => setCreating(true)}>
            <Plus /> Começar uma novena
          </button>
        </Empty>
      )}
      {current.map(row)}
      {past.length > 0 && (
        <>
          <h2 className="section-sub">Concluídas ou passadas</h2>
          {past.map(row)}
        </>
      )}
      {creating && <NovenaDialog onClose={() => setCreating(false)} />}
      {reading && <NovenaText n={reading} onClose={() => setReading(null)} />}
    </div>
  );
}

function NovenaText({ n, onClose }: { n: Novena; onClose: () => void }) {
  const { data } = useQuery(() => prayerText(n.prayerRef, n.text), [n.id]);
  return (
    <Modal title={n.title} onClose={onClose} wide>
      {data ? (
        <>
          <div className="serif-text rosary-text">{data.text}</div>
          <p className="faint small" style={{ marginTop: 12 }}>
            {data.source}
          </p>
        </>
      ) : (
        <p className="muted">O texto da oração não está mais disponível no acervo.</p>
      )}
    </Modal>
  );
}

function NovenaDialog({ onClose }: { onClose: () => void }) {
  const { fail, toast } = useFeedback();
  const { data: personal = [] } = useQuery(() => listPrayerItems("prayer"), [], ["prayer", "items"]);
  const [title, setTitle] = useState("");
  const [source, setSource] = useState<"acervo" | "colar">("acervo");
  const [ref, setRef] = useState("");
  const [text, setText] = useState("");
  const [intention, setIntention] = useState("");
  const [start, setStart] = useState(today());
  const [reminder, setReminder] = useState("");
  const save = async () => {
    try {
      await createNovena({ title, prayerRef: source === "acervo" ? ref : null, text: source === "colar" ? text : "", intention, startDate: start, reminderTime: reminder || null });
      toast("Novena começada. Os dias aparecem na folha do dia.", "ok");
      onClose();
    } catch (e) {
      fail(e);
    }
  };
  return (
    <Modal
      title="Nova novena"
      onClose={onClose}
      wide
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" onClick={save}>
            Começar
          </button>
        </>
      }
    >
      <div className="field">
        <label>Nome</label>
        <input className="input" autoFocus maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Novena da Imaculada Conceição" />
      </div>
      <div className="field">
        <label>Oração</label>
        <div className="seg" style={{ width: "fit-content", height: 30, marginBottom: 8 }}>
          <button className={source === "acervo" ? "on" : ""} onClick={() => setSource("acervo")}>
            Do acervo
          </button>
          <button className={source === "colar" ? "on" : ""} onClick={() => setSource("colar")}>
            Colar o texto
          </button>
        </div>
        {source === "acervo" ? (
          <select className="select" value={ref} onChange={(e) => setRef(e.target.value)}>
            <option value="">Escolha…</option>
            <optgroup label="Orações tradicionais (com fonte)">
              {PRAYERS.map((p) => (
                <option key={p.key} value={`builtin:${p.key}`}>
                  {p.title}
                </option>
              ))}
            </optgroup>
            {personal.length > 0 && (
              <optgroup label="Minhas orações">
                {personal.map((p) => (
                  <option key={p.id} value={`item:${p.id}`}>
                    {p.title || "Sem título"}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        ) : (
          <textarea className="textarea serif-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Cole aqui o texto da novena, de uma fonte que você confia." />
        )}
      </div>
      <div className="field">
        <label>Intenção (opcional)</label>
        <input className="input" maxLength={2000} value={intention} onChange={(e) => setIntention(e.target.value)} />
      </div>
      <div className="field" style={{ flexDirection: "row", gap: 16 }}>
        <label>
          Primeiro dia <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label>
          Lembrete (opcional) <input className="input" type="time" value={reminder} onChange={(e) => setReminder(e.target.value)} />
        </label>
      </div>
    </Modal>
  );
}
