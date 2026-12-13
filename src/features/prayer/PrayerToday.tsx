import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, Check, Flame, Star } from "lucide-react";
import { prayerOfTheDay } from "../../content/prayers";
import {
  getFavorites,
  getLiturgyNote,
  getRegion,
  getRosaryState,
  setRosaryState,
  listIntentions,
  listPrayerItems,
  listRoutines,
  logIntentionPrayer,
  practiceDays,
  routineLog,
  scheduledOn,
  setLiturgyNote,
  setRoutineDone,
} from "../../db/repositories/prayer";
import { useQuery } from "../../hooks/useQuery";
import { addDays, formatShortDate, today, isoToLocalDate } from "../../lib/dates";
import { rosarySteps } from "../../content/rosary";
import { liturgicalDay, MYSTERY_SET_LABEL, mysteriesFor, RANK_LABEL, SEASON_LABEL, upcomingCelebrations } from "../../lib/liturgy";
import { useFeedback } from "../../state/feedback";
import { Empty } from "../../components/ui/States";
import { COLOR_LABEL, usePrayer } from "./PrayerPage";
import { useResolvePrayer } from "./PrayerLibrary";

export function PrayerToday() {
  const navigate = useNavigate();
  const { read } = usePrayer();
  const { fail, toast, confirm } = useFeedback();
  const resolve = useResolvePrayer();
  const t = today();
  const { data: region = "brasil" } = useQuery(getRegion, [], ["prayer"]);
  const day = liturgicalDay(t, region);
  const pod = prayerOfTheDay(t);
  const { data: note } = useQuery(() => getLiturgyNote(t), [t], ["prayer"]);
  const { data: rosary } = useQuery(getRosaryState, [], ["prayer", "settings"]);
  const { data: routines = [] } = useQuery(() => listRoutines(), [], ["prayer"]);
  const { data: done = new Set<string>() } = useQuery(() => routineLog(t, t), [t], ["prayer"]);
  const { data: intentions = [] } = useQuery(() => listIntentions("open"), [], ["prayer"]);
  const { data: favorites = [] } = useQuery(getFavorites, [], ["prayer", "settings"]);
  const { data: journal = [] } = useQuery(() => listPrayerItems("journal"), [], ["items", "prayer"]);
  const { data: practice = new Map<string, number>() } = useQuery(() => practiceDays(28, t), [t], ["prayer", "items"]);
  const [editing, setEditing] = useState(false);
  const [readings, setReadings] = useState("");
  const upcoming = upcomingCelebrations(addDays(t, 1), 21, region).slice(0, 6);
  const todays = routines.filter((r) => scheduledOn(r, t));
  const set = mysteriesFor(t);

  return (
    <div className="prayer-today">
      <section className="lit-day">
        <div className="lit-kicker">
          <span className={`lit-dot lit-${day.color}`} /> {SEASON_LABEL[day.season]}
          {day.week ? ` · ${day.week}ª semana` : ""} · Ano {day.sundayCycle} · Ano ferial {day.weekdayCycle}
          {day.psalterWeek ? ` · Saltério, semana ${["I", "II", "III", "IV"][day.psalterWeek - 1]}` : ""}
        </div>
        <h2 className="lit-title">{day.celebration.name}</h2>
        <div className="lit-sub">
          {RANK_LABEL[day.celebration.rank]}
          {day.celebration.name !== day.temporal && ` · ${day.temporal}`} · cor litúrgica: {COLOR_LABEL[day.color].toLowerCase()}
        </div>
        {day.commemorations.length > 0 && <div className="lit-sub">Comemoração: {day.commemorations.map((c) => c.name).join("; ")}</div>}
        {day.celebration.note && <p className="muted small">{day.celebration.note}</p>}

        <div className="lit-readings">
          <div className="mini-head">Leituras e Liturgia das Horas</div>
          {editing ? (
            <>
              <textarea
                className="textarea serif-text"
                autoFocus
                value={readings}
                placeholder="Cole aqui as referências ou o texto das leituras do dia, a partir do Lecionário, do Missal ou do site da CNBB."
                onChange={(e) => setReadings(e.target.value)}
              />
              <div className="st-actions" style={{ marginTop: 8 }}>
                <button
                  className="btn small primary"
                  onClick={() =>
                    setLiturgyNote(t, readings, note?.notes ?? "").then(() => {
                      setEditing(false);
                      toast("Leituras registradas para hoje.", "ok");
                    }, fail)
                  }
                >
                  Salvar
                </button>
                <button className="btn small ghost" onClick={() => setEditing(false)}>
                  Cancelar
                </button>
              </div>
            </>
          ) : note?.readings ? (
            <>
              <div className="serif-text pre">{note.readings}</div>
              <button className="btn ghost small" onClick={() => (setReadings(note.readings), setEditing(true))}>
                Editar
              </button>
            </>
          ) : (
            <p className="muted small">
              O Psyché funciona sem internet e não reproduz os textos litúrgicos. Os dados acima são calculados localmente; as leituras e a
              Liturgia das Horas devem vir de uma fonte oficial.{" "}
              <button className="link" onClick={() => (setReadings(""), setEditing(true))}>
                Registrar as leituras de hoje
              </button>
            </p>
          )}
        </div>
      </section>

      <div className="mc-grid">
        <section className="mc-panel">
          <header>
            <h3>Oração do dia</h3>
            <span className="muted small">sugestão da biblioteca</span>
          </header>
          <div className="serif-text excerpt">{pod.text.split("\n")[0].slice(0, 220)}…</div>
          <button className="btn small" style={{ marginTop: 10 }} onClick={() => read({ title: pod.title, text: pod.text, source: pod.source })}>
            <BookOpen /> Rezar · {pod.title}
          </button>
        </section>

        <section className="mc-panel">
          {/* Uma coisa só: o terço em andamento OU os mistérios de hoje (nunca as duas sugestões juntas). */}
          <header>
            <h3>Rosário</h3>
            <span className="muted small">
              {rosary ? `${MYSTERY_SET_LABEL[rosary.set]}, ${rosary.step + 1}/${rosarySteps(rosary.set).length}` : `Mistérios de hoje: ${MYSTERY_SET_LABEL[set]}`}
            </span>
          </header>
          <p className="muted small">{rosary ? "Há um terço em andamento; ele continua de onde parou." : "Contemplação guiada, conta a conta, com pausa e retomada."}</p>
          <button className="btn small primary" onClick={() => navigate("/oracoes/rosario")}>
            <Flame /> {rosary ? "Continuar o terço" : "Rezar o terço"}
          </button>
          {rosary && rosary.set !== set && (
            <button
              className="link small"
              style={{ marginLeft: 12 }}
              onClick={async () => {
                const ok = await confirm({
                  title: `Começar os ${MYSTERY_SET_LABEL[set].toLowerCase()}?`,
                  body: `O terço em andamento (${MYSTERY_SET_LABEL[rosary.set].toLowerCase()}, passo ${rosary.step + 1}) deixa de ser guardado.`,
                  confirmLabel: "Começar",
                });
                if (!ok) return;
                await setRosaryState({ set, step: 0, updatedAt: new Date().toISOString() }).catch(fail);
                navigate("/oracoes/rosario");
              }}
            >
              ou começar os de hoje ({MYSTERY_SET_LABEL[set]})
            </button>
          )}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Rotina de hoje</h3>
          </header>
          {todays.length === 0 && (
            <Empty inline>
              Nenhuma prática prevista para hoje.{" "}
              <button className="link" onClick={() => navigate("/oracoes/rotina")}>
                Organizar a rotina
              </button>
            </Empty>
          )}
          {todays.map((r) => {
            const isDone = done.has(`${r.id}:${t}`);
            const ref = r.prayerRef ? resolve(r.prayerRef) : null;
            return (
              <div key={r.id} className={`ledger-row static ${isDone ? "planned" : ""}`}>
                <button className={`check-circle ${isDone ? "on" : ""}`} onClick={() => setRoutineDone(r.id, t, !isDone).catch(fail)} aria-label={isDone ? "Desmarcar" : "Marcar como rezada"}>
                  {isDone && <Check size={12} />}
                </button>
                <span className="d">{r.time ?? ""}</span>
                <span className="t">{r.name}</span>
                {ref && (
                  <button className="btn ghost small" onClick={() => read(ref)}>
                    Abrir
                  </button>
                )}
              </div>
            );
          })}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Intenções</h3>
            <span className="grow" />
            <button className="btn ghost small" onClick={() => navigate("/oracoes/intencoes")}>
              Ver todas
            </button>
          </header>
          {intentions.length === 0 && <Empty inline>Nenhuma intenção aberta.</Empty>}
          {intentions.slice(0, 6).map((i) => (
            <div key={i.id} className="ledger-row static">
              <span className="t serif-inline">{i.title}</span>
              {i.lastPrayed === t ? (
                <span className="muted small">rezada hoje</span>
              ) : (
                <button className="btn ghost small" onClick={() => logIntentionPrayer(i.id, t).then(() => toast("Registrado.", "ok"), fail)}>
                  Rezei hoje
                </button>
              )}
            </div>
          ))}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Favoritas</h3>
          </header>
          {favorites.length === 0 && (
            <Empty inline>
              Marque orações com <Star size={12} /> na Biblioteca.
            </Empty>
          )}
          {favorites.map((f) => {
            const p = resolve(f);
            return p ? (
              <button key={f} className="ledger-row" onClick={() => read(p)}>
                <span className="t serif-inline">{p.title}</span>
              </button>
            ) : null;
          })}
        </section>

        <section className="mc-panel">
          <header>
            <h3>Próximas celebrações</h3>
          </header>
          {upcoming.length === 0 && <Empty inline>Nenhuma solenidade ou festa nas próximas três semanas.</Empty>}
          {upcoming.map((u) => (
            <div key={u.date} className="ledger-row static">
              <span className="d">{formatShortDate(u.date)}</span>
              <span className="t">
                {u.c.name} <span className="muted small">· {RANK_LABEL[u.c.rank].toLowerCase()}</span>
              </span>
            </div>
          ))}
        </section>

        <section className="mc-panel span-2">
          <header>
            <h3>Histórico</h3>
            <span className="muted small">últimos 28 dias · rotina, terços e diário</span>
          </header>
          <div className="practice-row" role="img" aria-label="Dias com prática de oração registrada">
            {Array.from({ length: 28 }, (_, i) => addDays(t, i - 27)).map((d) => (
              <span key={d} className={`practice-cell ${practice.get(d) ? "on" : ""} ${d === t ? "today" : ""}`} title={`${formatShortDate(d)}${practice.get(d) ? "" : " · sem registro"}`} />
            ))}
          </div>
          <p className="muted small">Um registro da constância, não uma medida da vida espiritual. Dias sem marca são apenas dias sem registro.</p>
          {journal.slice(0, 3).map((j) => (
            <button key={j.id} className="ledger-row" onClick={() => navigate(`/item/${j.id}`)}>
              <span className="d">{formatShortDate(isoToLocalDate(j.createdAt))}</span>
              <span className="t serif-inline">{j.title || "Sem título"}</span>
            </button>
          ))}
        </section>
      </div>
    </div>
  );
}
