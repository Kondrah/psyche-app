import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, Copy, Plus, Search, Star, Layers } from "lucide-react";
import { memorizePrayer } from "../../db/repositories/links";
import { CATEGORY_LABEL, PRAYER_CATEGORIES, PrayerCategory, PRAYERS, BuiltinPrayer } from "../../content/prayers";
import { createPrayerItem, getFavorites, listPrayerItems, PrayerItem, toggleFavorite } from "../../db/repositories/prayer";
import { useQuery } from "../../hooks/useQuery";
import { excerpt } from "../../lib/text";
import { useFeedback } from "../../state/feedback";
import { Empty } from "../../components/ui/States";
import { ReaderContent } from "./Reader";
import { usePrayer } from "./PrayerPage";

/** Converte uma referência ("builtin:chave" ou "item:id") no conteúdo para o modo de leitura. */
export function useResolvePrayer(): (ref: string) => ReaderContent | null {
  const { data: mine = [] } = useQuery(() => listPrayerItems("prayer"), [], ["items", "prayer"]);
  return (ref: string) => {
    if (ref.startsWith("builtin:")) {
      const p = PRAYERS.find((x) => x.key === ref.slice(8));
      return p ? { title: p.title, text: p.text, source: p.source } : null;
    }
    const it = mine.find((x) => `item:${x.id}` === ref);
    return it ? { title: it.title || "Oração pessoal", text: plain(it.content), source: it.reference || "Oração pessoal" } : null;
  };
}

/** Markdown simples para texto corrido no modo de leitura. */
const plain = (md: string) => md.replace(/^#+\s*/gm, "").replace(/\*\*|__|`/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

function categoriesOf(i: PrayerItem): PrayerCategory[] {
  const c = (i.metaCategory && i.metaCategory in CATEGORY_LABEL ? i.metaCategory : "pessoais") as PrayerCategory;
  return c === "pessoais" ? ["pessoais"] : [c, "pessoais"];
}

type Entry = { ref: string; title: string; categories: PrayerCategory[]; text: string; source: string; builtin: BuiltinPrayer | null; item: PrayerItem | null };

export function PrayerLibrary() {
  const navigate = useNavigate();
  const { read } = usePrayer();
  const { fail, toast } = useFeedback();
  const [cat, setCat] = useState<PrayerCategory | "favoritas" | null>(null);
  const [text, setText] = useState("");
  const { data: mine = [] } = useQuery(() => listPrayerItems("prayer"), [], ["items", "prayer"]);
  const { data: favorites = [] } = useQuery(getFavorites, [], ["prayer", "settings"]);

  const entries: Entry[] = useMemo(
    () => [
      ...PRAYERS.map((p) => ({ ref: `builtin:${p.key}`, title: p.title, categories: p.categories, text: p.text, source: p.source, builtin: p, item: null })),
      ...mine.map((i) => ({
        ref: `item:${i.id}`,
        title: i.title || "Sem título",
        categories: categoriesOf(i),
        text: plain(i.content),
        source: i.reference || "Oração pessoal",
        builtin: null,
        item: i,
      })),
    ],
    [mine],
  );

  const q = text.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const filtered = entries.filter(
    (e) =>
      (cat === null || (cat === "favoritas" ? favorites.includes(e.ref) : e.categories.includes(cat))) && (!q || norm(`${e.title} ${e.text}`).includes(q)),
  );
  const count = (c: PrayerCategory) => entries.filter((e) => e.categories.includes(c)).length;

  const newPrayer = async (category: PrayerCategory = "pessoais", from?: BuiltinPrayer) => {
    try {
      const item = await createPrayerItem("prayer", {
        title: from ? `${from.title} (minha versão)` : "",
        content: from ? from.text : "",
        category,
        reference: from ? `Cópia pessoal de: ${from.source}` : "",
      });
      if (from) toast("Cópia pessoal criada. O texto original continua na biblioteca.", "ok");
      navigate(`/item/${item.id}`);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div className="prayer-library">
      <aside className="prayer-cats">
        <button className={`pc ${cat === null ? "on" : ""}`} onClick={() => setCat(null)}>
          Todas <span>{entries.length}</span>
        </button>
        <button className={`pc ${cat === "favoritas" ? "on" : ""}`} onClick={() => setCat("favoritas")}>
          Favoritas <span>{favorites.length || ""}</span>
        </button>
        <div className="pc-sep" />
        {PRAYER_CATEGORIES.map(([k, label]) => (
          <button key={k} className={`pc ${cat === k ? "on" : ""}`} onClick={() => setCat(k)}>
            {label} <span>{count(k) || ""}</span>
          </button>
        ))}
      </aside>
      <section>
        <div className="filters">
          <label className="search-inline">
            <Search />
            <input placeholder="Buscar no título e no texto" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <span className="grow" />
          <button className="btn small" onClick={() => newPrayer(cat && cat !== "favoritas" ? cat : "pessoais")}>
            <Plus /> Nova oração pessoal
          </button>
        </div>
        {filtered.length === 0 && (
          <Empty title={cat === "favoritas" ? "Nenhuma favorita ainda." : "Nada nesta categoria."}>
            {cat && cat !== "favoritas" && cat !== "pessoais" && (
              <p className="muted small">
                A biblioteca embutida traz apenas orações de redação tradicional estabelecida. Adicione aqui as orações que você reza, com a fonte quando houver.
              </p>
            )}
          </Empty>
        )}
        {filtered.map((e) => (
          <article key={e.ref} className="prayer-card">
            <header>
              <h3 className="serif-title">{e.title}</h3>
              <span className="grow" />
              <button className={`icon-btn small ${favorites.includes(e.ref) ? "fav" : ""}`} title={favorites.includes(e.ref) ? "Remover das favoritas" : "Favoritar"} onClick={() => toggleFavorite(e.ref).catch(fail)}>
                <Star />
              </button>
            </header>
            <div className="serif-text excerpt">{excerpt(e.text, 260)}</div>
            <div className="prayer-card-foot">
              <span className="muted small">
                {e.categories.map((c) => CATEGORY_LABEL[c]).join(" · ")} · {e.source}
              </span>
              <span className="grow" />
              {e.builtin ? (
                <>
                  <button
                    className="btn ghost small"
                    title="Cria cartões de revisão verso a verso, na matéria “Orações para memorizar” (Estudos)"
                    onClick={() =>
                      memorizePrayer(e.builtin!.key).then(
                        (n) => toast(n ? `${n} cartões criados em Estudos › Revisão.` : "Os cartões desta oração já existem.", "ok"),
                        fail,
                      )
                    }
                  >
                    <Layers /> Memorizar
                  </button>
                  <button className="btn ghost small" title="Criar uma cópia editável" onClick={() => newPrayer("pessoais", e.builtin!)}>
                    <Copy /> Cópia pessoal
                  </button>
                </>
              ) : (
                <button className="btn ghost small" onClick={() => navigate(`/item/${e.item!.id}`)}>
                  Editar
                </button>
              )}
              <button className="btn small" onClick={() => read({ title: e.title, text: e.text, source: e.source })}>
                <BookOpen /> Rezar
              </button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
