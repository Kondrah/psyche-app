import { DayPicker } from "../../components/ui/DayPicker";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AREAS } from "../../config/areas";
import { createAccount } from "../../db/repositories/finance";
import { createRoutine } from "../../db/repositories/prayer";
import { finishSetup } from "../../db/repositories/setup";
import { createSubject } from "../../db/repositories/study";
import { parseMoney } from "../../lib/money";
import { today } from "../../lib/dates";
import { useFeedback } from "../../state/feedback";
import { usePrefs } from "../../state/prefs";
import { Logo } from "../../components/ui/Logo";

const STEPS = ["Seu espaço", "Áreas", "Primeira matéria", "Primeira conta", "Oração"] as const;

/**
 * Configuração inicial (5 passos, todos podem ser pulados). Cada passo cria dados reais do
 * usuário; nada de exemplo é inserido.
 */
export function SetupPage() {
  const navigate = useNavigate();
  const { prefs, update } = usePrefs();
  const { fail } = useFeedback();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(prefs.workspaceName);
  const [hidden, setHidden] = useState<string[]>(prefs.hiddenAreas);
  const [subject, setSubject] = useState("");
  const [account, setAccount] = useState("");
  const [balance, setBalance] = useState("");
  const [routine, setRoutine] = useState({ name: "", time: "", days: "1111111" });

  const done = async () => {
    await finishSetup().catch(fail);
    navigate("/", { replace: true });
  };

  const next = async () => {
    try {
      if (step === 0 && name.trim()) update({ workspaceName: name.trim() });
      if (step === 1) update({ hiddenAreas: hidden as never });
      if (step === 2 && subject.trim()) await createSubject({ name: subject });
      if (step === 3 && account.trim()) await createAccount({ name: account, openingBalance: parseMoney(balance) ?? 0, openingDate: today() });
      if (step === 4 && routine.name.trim())
        await createRoutine({ name: routine.name, prayerRef: null, time: routine.time || null, days: routine.days, reminder: !!routine.time });
      if (step === STEPS.length - 1) await done();
      else setStep(step + 1);
    } catch (e) {
      fail(e, "Não foi possível salvar este passo");
    }
  };

  return (
    <div className="scroll">
      <div className="setup">
        <Logo size={48} />
        <h1 className="page-title" style={{ textAlign: "center" }}>
          Bem-vindo ao Psyché
        </h1>
        <ol className="setup-steps" aria-label="Passos">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? "on" : i < step ? "done" : ""} aria-current={i === step ? "step" : undefined}>
              {s}
            </li>
          ))}
        </ol>

        <section className="setup-card">
          {step === 0 && (
            <>
              <h2 className="serif-title big">Como chamar este espaço?</h2>
              <p className="muted">Aparece na barra lateral e no topo da folha do dia.</p>
              <input className="input" autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && next()} />
            </>
          )}
          {step === 1 && (
            <>
              <h2 className="serif-title big">Quais áreas você vai usar?</h2>
              <p className="muted">Dá para mudar depois em Configurações. Áreas ocultas não perdem nada.</p>
              <div className="setup-areas">
                {AREAS.filter((a) => a.key !== "hoje").map((a) => (
                  <label key={a.key} className="check">
                    <input
                      type="checkbox"
                      checked={!hidden.includes(a.key)}
                      onChange={(e) => setHidden(e.target.checked ? hidden.filter((h) => h !== a.key) : [...hidden, a.key])}
                    />{" "}
                    <b>{a.label}</b> <span className="muted small">— {a.description}</span>
                  </label>
                ))}
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <h2 className="serif-title big">Uma matéria que você estuda agora</h2>
              <p className="muted">Ex.: Redes de Computadores, Lógica, Latim. Depois você planeja sessões e cria cartões de revisão.</p>
              <input className="input" autoFocus value={subject} placeholder="Nome da matéria" onChange={(e) => setSubject(e.target.value)} onKeyDown={(e) => e.key === "Enter" && next()} />
            </>
          )}
          {step === 3 && (
            <>
              <h2 className="serif-title big">Sua conta principal</h2>
              <p className="muted">Com o saldo de hoje, o Tesouro passa a calcular o saldo a partir das movimentações. Nada é conectado ao banco.</p>
              <div className="field-row">
                <input className="input" autoFocus value={account} placeholder="Ex.: Conta corrente" onChange={(e) => setAccount(e.target.value)} />
                <input className="input mono" value={balance} placeholder="Saldo hoje (ex.: 1.250,00)" onChange={(e) => setBalance(e.target.value)} />
              </div>
            </>
          )}
          {step === 4 && (
            <>
              <h2 className="serif-title big">Uma oração na rotina (opcional)</h2>
              <p className="muted">Ex.: Laudes às 6h30, Terço à noite. Com horário, o app lembra (inclusive na bandeja).</p>
              <div className="field-row">
                <input className="input" autoFocus value={routine.name} placeholder="Nome" onChange={(e) => setRoutine({ ...routine, name: e.target.value })} />
                <input className="input" type="time" value={routine.time} onChange={(e) => setRoutine({ ...routine, time: e.target.value })} aria-label="Horário" />
              </div>
              <div className="setup-days">
                <DayPicker value={routine.days} onChange={(days) => setRoutine({ ...routine, days })} />
              </div>
            </>
          )}
          <div className="toolbar" style={{ marginTop: 20 }}>
            <button className="btn ghost small" onClick={done}>
              Pular tudo
            </button>
            <span className="grow" />
            {step > 0 && (
              <button className="btn ghost" onClick={() => setStep(step - 1)}>
                Voltar
              </button>
            )}
            <button className="btn ghost" onClick={() => (step === STEPS.length - 1 ? done() : setStep(step + 1))}>
              Pular
            </button>
            <button className="btn primary" onClick={next}>
              {step === STEPS.length - 1 ? "Concluir" : "Continuar"}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
