import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Pause } from "lucide-react";
import { prayerByKey } from "../../content/prayers";
import { rosarySteps } from "../../content/rosary";
import { getMeditations, getRosaryLog, getRosaryState, logRosary, setMeditation, setRosaryState } from "../../db/repositories/prayer";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, today } from "../../lib/dates";
import { MYSTERIES, MYSTERY_SET_LABEL, MysterySet, mysteriesFor } from "../../lib/liturgy";
import { nowIso } from "../../lib/util";
import { useFeedback } from "../../state/feedback";
import { RosaryBeadsSvg } from "./RosaryBeads";

const SETS: MysterySet[] = ["gozosos", "luminosos", "dolorosos", "gloriosos"];
const DAYS: Record<MysterySet, string> = {
  gozosos: "segunda e sábado",
  luminosos: "quinta-feira",
  dolorosos: "terça e sexta",
  gloriosos: "quarta e domingo",
};

/**
 * Rosário guiado, conta a conta. O progresso é salvo a cada passo, então dá para interromper e
 * retomar depois, até em outro dia. Sem animações nem recompensas: só o texto, a contemplação e
 * um indicador discreto de onde se está.
 */
export function RosaryView() {
  const { fail, toast } = useFeedback();
  const t = today();
  const { data: saved, loading } = useQuery(getRosaryState, [], ["settings", "prayer"]);
  const { data: meditations = {} } = useQuery(getMeditations, [], ["prayer"]);
  const { data: log = [] } = useQuery(getRosaryLog, [], ["prayer"]);
  const [state, setState] = useState<{ set: MysterySet; step: number } | null>(null);
  const [choice, setChoice] = useState<MysterySet>(mysteriesFor(t));
  const [full, setFull] = useState(false);
  const [medText, setMedText] = useState<string | null>(null);

  // Ao abrir a aba, retoma automaticamente um terço salvo.
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (!restored && saved !== undefined) {
      if (saved) setState({ set: saved.set, step: saved.step });
      setRestored(true);
    }
  }, [saved, restored]);

  const steps = useMemo(() => (state ? rosarySteps(state.set) : []), [state?.set]);
  const go = (step: number) => {
    if (!state) return;
    const s = { set: state.set, step: Math.max(0, Math.min(steps.length - 1, step)) };
    setState(s);
    setMedText(null);
    setRosaryState({ ...s, updatedAt: nowIso() }).catch(fail);
  };
  const finish = async () => {
    if (!state) return;
    try {
      await logRosary(state.set, t);
      await setRosaryState(null);
      setState(null);
      setFull(false);
      toast("Terço concluído e registrado no histórico.", "ok");
    } catch (e) {
      fail(e);
    }
  };

  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        if (state.step < steps.length - 1) go(state.step + 1);
      } else if (e.key === "ArrowLeft") go(state.step - 1);
      else if (e.key === "Escape" && full) setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (loading && !saved) return null;

  if (!state) {
    return (
      <div className="rosary-start">
        <p className="serif-text">Escolha os mistérios a contemplar.</p>
        <div className="mystery-sets">
          {SETS.map((s) => (
            <button key={s} className={`mystery-set ${choice === s ? "on" : ""}`} onClick={() => setChoice(s)}>
              <span className="serif-title">{MYSTERY_SET_LABEL[s]}</span>
              <span className="muted small">{DAYS[s]}</span>
              <ol>
                {MYSTERIES[s].map((m) => (
                  <li key={m.title}>{m.title}</li>
                ))}
              </ol>
            </button>
          ))}
        </div>
        {saved && (
          <button className="btn" style={{ marginRight: 8 }} onClick={() => setState({ set: saved.set, step: saved.step })}>
            Retomar {MYSTERY_SET_LABEL[saved.set].toLowerCase()} (passo {saved.step + 1})
          </button>
        )}
        <button
          className="btn primary"
          onClick={() => {
            const s = { set: choice, step: 0 };
            setState(s);
            setRosaryState({ ...s, updatedAt: nowIso() }).catch(fail);
          }}
        >
          Começar o terço
        </button>
        <p className="muted small" style={{ marginTop: 16, maxWidth: 640 }}>
          Para hoje, a sugestão é: <b>{MYSTERY_SET_LABEL[mysteriesFor(t)]}</b>. A distribuição semanal é a proposta por São João Paulo II
          (Rosarium Virginis Mariae, 2002, n. 38), que o próprio documento apresenta como indicação, não como regra. Há quem reze os gozosos
          nos domingos do Advento e do Natal e os dolorosos nos domingos da Quaresma.
        </p>
        {log.length > 0 && (
          <>
            <div className="mini-head" style={{ marginTop: 24 }}>
              Terços concluídos
            </div>
            <p className="muted small">
              {log.length} no total · último em {formatShortDate(log[0].date)} ({MYSTERY_SET_LABEL[log[0].set as MysterySet] ?? log[0].set})
            </p>
          </>
        )}
      </div>
    );
  }

  const step = steps[state.step];
  const mystery = step.mystery != null ? MYSTERIES[state.set][step.mystery] : null;
  const medKey = step.mystery != null ? `${state.set}:${step.mystery}` : "";
  const p = step.prayer === "mystery" ? null : prayerByKey(step.prayer);
  const last = state.step === steps.length - 1;

  return (
    <div className={`rosary ${full ? "full" : ""}`}>
      <div className="rosary-top">
        <span className="muted small">{MYSTERY_SET_LABEL[state.set]}</span>
        <span className="grow" />
        <button className="btn ghost small" onClick={() => setFull(!full)}>
          {full ? <Minimize2 /> : <Maximize2 />} {full ? "Sair da leitura" : "Modo leitura"}
        </button>
        <button
          className="btn ghost small"
          title="O progresso já está salvo"
          onClick={() => {
            setState(null);
            setFull(false);
            toast("Terço interrompido. Ele fica salvo para retomar depois.");
          }}
        >
          <Pause /> Interromper
        </button>
      </div>

      <div className="rosary-body">
        <RosaryBeadsSvg step={state.step} onGo={go} />
      <div className="rosary-step">
        {mystery && (
          <div className="rosary-mystery">
            <div className="lit-kicker">{step.mystery! + 1}º mistério</div>
            <div className="serif-title big">{mystery.title}</div>
            <div className="muted small">{mystery.ref}</div>
          </div>
        )}
        {step.prayer === "mystery" ? (
          <div className="rosary-contemplation">
            <p className="muted small">
              Leia a passagem indicada e contemple o mistério em silêncio. Se quiser, registre abaixo uma meditação pessoal: ela volta a aparecer
              sempre que este mistério for rezado.
            </p>
            <textarea
              className="textarea serif-text"
              value={medText ?? meditations[medKey] ?? ""}
              placeholder="Minha meditação sobre este mistério (opcional)"
              onChange={(e) => setMedText(e.target.value)}
              onBlur={() => medText != null && setMeditation(medKey, medText).catch(fail)}
            />
          </div>
        ) : (
          <>
            <div className="rosary-label">{step.label}</div>
            <div className="serif-text rosary-text">{p?.text}</div>
          </>
        )}
      </div>
      </div>

      <div className="rosary-nav">
        <button className="btn ghost" onClick={() => go(state.step - 1)} disabled={state.step === 0}>
          <ChevronLeft /> Voltar
        </button>
        <span className="muted small mono">
          {state.step + 1}/{steps.length}
        </span>
        {last ? (
          <button className="btn primary" onClick={finish}>
            Concluir
          </button>
        ) : (
          <button className="btn primary" onClick={() => go(state.step + 1)}>
            Avançar <ChevronRight />
          </button>
        )}
      </div>
      <p className="muted small center">← → ou espaço para navegar. O progresso é salvo a cada passo.</p>
    </div>
  );
}
