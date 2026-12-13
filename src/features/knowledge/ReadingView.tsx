import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, BookOpen, Check, Pause, Play, Plus, X } from "lucide-react";
import {
  ActiveReading,
  enqueue,
  finishReading,
  getActiveReading,
  listReadingBooks,
  moveInQueue,
  readingSessions,
  ReadingBook,
  ReadingSession,
  recordReading,
  setActiveReading,
  setTotalPages,
  startReading,
  stopTracking,
  untrackedBooks,
} from "../../db/repositories/reading";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, today } from "../../lib/dates";
import { finishForecast, pagesPerDay } from "../../lib/reading";
import { formatClock } from "../../lib/timer";
import { useFeedback } from "../../state/feedback";
import { Empty } from "../../components/ui/States";
import { Modal } from "../../components/ui/Modal";

/** Leituras: o que estou lendo (com ritmo e previsão só de dados reais), a fila e as concluídas. */
export function ReadingView() {
  const { fail, toast } = useFeedback();
  const { data: books = [] } = useQuery(listReadingBooks, [], ["knowledge"]);
  const { data: sessions = [] } = useQuery(() => readingSessions(), [], ["knowledge"]);
  const { data: candidates = [] } = useQuery(untrackedBooks, [], ["knowledge", "items"]);
  const { data: active, reload: reloadActive } = useQuery(getActiveReading, [], ["settings"]);
  const [ending, setEnding] = useState<ActiveReading | null>(null);
  const [pick, setPick] = useState("");
  const t = today();

  const reading = books.filter((b) => !b.finishedOn && b.queuePosition == null);
  const queue = books.filter((b) => b.queuePosition != null);
  const done = books.filter((b) => b.finishedOn).sort((a, b) => (b.finishedOn ?? "").localeCompare(a.finishedOn ?? ""));
  const byBook = useMemo(() => {
    const m = new Map<string, ReadingSession[]>();
    for (const s of sessions) m.set(s.itemId, [...(m.get(s.itemId) ?? []), s]);
    return m;
  }, [sessions]);

  const run = (p: Promise<unknown>, ok?: string) =>
    p.then(() => {
      reloadActive();
      if (ok) toast(ok, "ok");
    }, fail);

  const startSession = (itemId: string) => {
    if (active) return toast("Já há uma sessão de leitura em andamento.", "info");
    void run(setActiveReading({ itemId, startedAt: new Date().toISOString() }));
  };

  const card = (b: ReadingBook) => {
    const rate = pagesPerDay(byBook.get(b.itemId) ?? [], t);
    const eta = finishForecast(b.currentPage, b.totalPages, rate, t);
    const pct = b.totalPages ? Math.min(100, (b.currentPage / b.totalPages) * 100) : 0;
    const isActive = active?.itemId === b.itemId;
    return (
      <article key={b.itemId} className="reading-card">
        <header>
          <Link to={`/item/${b.itemId}`} className="serif-title">
            {b.title || "Sem título"}
          </Link>
          {b.author && <span className="muted small">{b.author}</span>}
        </header>
        <div className="reading-pages">
          <span className="num">
            p. {b.currentPage}
            {b.totalPages ? ` de ${b.totalPages}` : ""}
          </span>
          {!b.totalPages && <TotalPages itemId={b.itemId} />}
        </div>
        {b.totalPages ? (
          <div className="progress" aria-label={`${Math.round(pct)}% lido`}>
            <div style={{ width: `${pct}%` }} />
          </div>
        ) : null}
        <p className="muted small">
          {rate ? `${rate.toFixed(1).replace(".", ",")} páginas por dia` : "Ritmo aparece depois de dois dias com sessões."}
          {eta && ` · previsão de término: ${formatShortDate(eta)}`}
        </p>
        <div className="toolbar">
          {isActive ? (
            <>
              <ActiveClock since={active!.startedAt} />
              <button className="btn small primary" onClick={() => setEnding(active!)}>
                <Pause /> Encerrar sessão
              </button>
            </>
          ) : (
            <button className="btn small" onClick={() => startSession(b.itemId)}>
              <Play /> Sessão de leitura
            </button>
          )}
          <span className="grow" />
          <button className="btn ghost small" onClick={() => run(finishReading(b.itemId), "Leitura concluída.")}>
            <Check /> Terminei
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="reading">
      <section>
        <h2 className="section-sub">Lendo agora</h2>
        {reading.length === 0 ? (
          <Empty title="Nenhuma leitura em andamento." vignette={{ cover: "conhecimento", at: [62, 40] }}>
            <p className="muted small">Comece um livro da fila, ou ponha na fila um livro ou artigo da Biblioteca.</p>
          </Empty>
        ) : (
          <div className="reading-grid">{reading.map(card)}</div>
        )}
      </section>

      <section>
        <h2 className="section-sub">Fila de leitura</h2>
        {queue.length === 0 && <p className="muted small">A fila está vazia.</p>}
        <ol className="reading-queue">
          {queue.map((b, i) => (
            <li key={b.itemId}>
              <span className="num faint">{i + 1}</span>
              <Link to={`/item/${b.itemId}`} className="grow">
                {b.title || "Sem título"}
                {b.author && <span className="muted small"> · {b.author}</span>}
              </Link>
              <button className="icon-btn small" title="Subir" disabled={i === 0} onClick={() => run(moveInQueue(b.itemId, -1))}>
                <ArrowUp />
              </button>
              <button className="icon-btn small" title="Descer" disabled={i === queue.length - 1} onClick={() => run(moveInQueue(b.itemId, 1))}>
                <ArrowDown />
              </button>
              <button className="btn ghost small" onClick={() => run(startReading(b.itemId), "Leitura começada.")}>
                <BookOpen /> Começar
              </button>
              <button className="icon-btn small" title="Tirar da fila" onClick={() => run(stopTracking(b.itemId))}>
                <X />
              </button>
            </li>
          ))}
        </ol>
        {candidates.length > 0 ? (
          <div className="toolbar" style={{ marginTop: 8 }}>
            <select className="select" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Livro ou artigo para a fila">
              <option value="">Livro ou artigo da Biblioteca…</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title || "Sem título"}
                </option>
              ))}
            </select>
            <button className="btn small" disabled={!pick} onClick={() => run(enqueue(pick).then(() => setPick("")))}>
              <Plus /> Pôr na fila
            </button>
          </div>
        ) : (
          <p className="faint small">Todos os livros e artigos da Biblioteca já estão aqui.</p>
        )}
      </section>

      {done.length > 0 && (
        <section>
          <h2 className="section-sub">Concluídas</h2>
          <ul className="reading-queue">
            {done.map((b) => (
              <li key={b.itemId}>
                <Link to={`/item/${b.itemId}`} className="grow">
                  {b.title || "Sem título"}
                  {b.author && <span className="muted small"> · {b.author}</span>}
                </Link>
                <span className="muted small">{formatShortDate(b.finishedOn!)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ending && (
        <EndSession
          active={ending}
          book={books.find((b) => b.itemId === ending.itemId)}
          onClose={() => setEnding(null)}
          onSaved={() => {
            setEnding(null);
            reloadActive();
          }}
        />
      )}
    </div>
  );
}

function ActiveClock({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const h = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(h);
  }, []);
  return <span className="num reading-clock">{formatClock(now - Date.parse(since))}</span>;
}

function TotalPages({ itemId }: { itemId: string }) {
  const { fail } = useFeedback();
  const [v, setV] = useState("");
  return (
    <span className="reading-total">
      <input className="input small" inputMode="numeric" placeholder="total" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ""))} style={{ width: 70 }} />
      <button className="btn ghost small" disabled={!v} onClick={() => setTotalPages(itemId, Number(v)).catch(fail)}>
        Definir
      </button>
    </span>
  );
}

function EndSession({ active, book, onClose, onSaved }: { active: ActiveReading; book?: ReadingBook; onClose: () => void; onSaved: () => void }) {
  const { fail, toast } = useFeedback();
  const [page, setPage] = useState(String(book?.currentPage ?? 0));
  const save = async () => {
    try {
      await recordReading({ itemId: active.itemId, startedAt: active.startedAt, endedAt: new Date().toISOString(), toPage: Number(page) });
      await setActiveReading(null);
      toast("Sessão de leitura registrada.", "ok");
      onSaved();
    } catch (e) {
      fail(e);
    }
  };
  return (
    <Modal
      title="Encerrar sessão de leitura"
      onClose={onClose}
      footer={
        <>
          <button
            className="btn ghost"
            onClick={() =>
              setActiveReading(null).then(() => {
                toast("Sessão descartada.");
                onSaved();
              }, fail)
            }
          >
            Descartar
          </button>
          <span style={{ flex: 1 }} />
          <button className="btn primary" onClick={save}>
            Registrar
          </button>
        </>
      }
    >
      <p className="serif-text">{book?.title}</p>
      <div className="field">
        <label>Parei na página</label>
        <input className="input" autoFocus inputMode="numeric" value={page} onChange={(e) => setPage(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => e.key === "Enter" && save()} />
      </div>
    </Modal>
  );
}
