import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import { createPrayerItem, JOURNAL_LABEL, JOURNAL_TYPES, listPrayerItems } from "../../db/repositories/prayer";
import { useQuery } from "../../hooks/useQuery";
import { excerpt } from "../../lib/text";
import { useFeedback } from "../../state/feedback";
import { Empty } from "../../components/ui/States";

/**
 * Diário espiritual em ordem cronológica, agrupado por mês. Cada entrada abre no editor do app
 * (salvamento automático, links internos, tags) com tipografia serifada.
 */
export function JournalView() {
  const navigate = useNavigate();
  const { fail } = useFeedback();
  const [type, setType] = useState<string>("");
  const [text, setText] = useState("");
  const { data: entries = [] } = useQuery(() => listPrayerItems("journal"), [], ["items", "prayer"]);
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const q = norm(text.trim());
  const filtered = entries.filter((e) => (!type || e.metaCategory === type) && (!q || norm(`${e.title} ${e.content}`).includes(q)));

  const groups = new Map<string, typeof filtered>();
  for (const e of filtered) {
    const k = new Date(e.createdAt).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }

  const create = async (category: string) => {
    try {
      const title = new Date().toLocaleDateString("pt-BR", { day: "numeric", month: "long" });
      const item = await createPrayerItem("journal", { title: `${JOURNAL_LABEL[category]} · ${title}`, category });
      navigate(`/item/${item.id}`);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <>
      <div className="journal-new">
        <span className="muted small">Nova entrada:</span>
        {JOURNAL_TYPES.map(([k, l]) => (
          <button key={k} className="btn ghost small" onClick={() => create(k)}>
            <Plus /> {l}
          </button>
        ))}
      </div>
      <div className="filters">
        <label className="search-inline">
          <Search />
          <input placeholder="Buscar no diário" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <select className="select compact" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Todos os tipos</option>
          {JOURNAL_TYPES.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {filtered.length === 0 && <Empty title={entries.length ? "Nada corresponde à busca." : "O diário está em branco."} />}
      {[...groups.entries()].map(([month, list]) => (
        <section key={month} className="journal-month">
          <h3 className="journal-month-title">{month.charAt(0).toUpperCase() + month.slice(1)}</h3>
          {list.map((e) => (
            <button key={e.id} className="journal-entry" onClick={() => navigate(`/item/${e.id}`)}>
              <span className="journal-day mono">{new Date(e.createdAt).getDate()}</span>
              <span className="journal-body">
                <span className="serif-title">{e.title || "Sem título"}</span>
                {e.content && <span className="serif-text excerpt">{excerpt(e.content, 180)}</span>}
                <span className="muted small">{e.metaCategory ? JOURNAL_LABEL[e.metaCategory] : "Registro"}</span>
              </span>
            </button>
          ))}
        </section>
      ))}
    </>
  );
}
