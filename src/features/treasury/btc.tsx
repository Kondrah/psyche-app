import { ReactNode, useState } from "react";
import { Pencil, RefreshCw } from "lucide-react";
import { BtcSettings, getBtc, setBtcRate, setBtcShow } from "../../db/repositories/btc";
import { useQuery } from "../../hooks/useQuery";
import { formatBtc } from "../../lib/btc";
import { formatMoney } from "../../lib/money";
import { native } from "../../services/native";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";
import { MoneyInput } from "./shared";

/** Busca a cotação pela parte nativa (só quando o usuário clica) e a guarda. */
async function fetchRate(): Promise<void> {
  const q = await native.btcQuote();
  await setBtcRate(q.cents, q.source);
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";

/** Troca R$ ↔ ₿ dos totais do Tesouro. A escolha vale para todas as telas e fica guardada. */
export function useBtc() {
  const { fail } = useFeedback();
  const { data } = useQuery(getBtc, [], ["settings"]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const on = !!data?.show && !!data.rate;

  const refresh = () => {
    setBusy(true);
    fetchRate()
      .catch((e) => fail(e, "Cotação não atualizada"))
      .finally(() => setBusy(false));
  };

  const switcher: ReactNode = (
    <span className="seg btc-switch" role="group" aria-label="Moeda do total">
      <button className={on ? "" : "on"} aria-pressed={!on} title="Ver em reais" onClick={() => setBtcShow(false).catch(fail)}>
        R$
      </button>
      <button
        className={on ? "on" : ""}
        aria-pressed={on}
        aria-label="Bitcoin"
        title="Ver em Bitcoin"
        onClick={() => (data?.rate ? setBtcShow(true).catch(fail) : setEditing(true))}
      >
        ₿
      </button>
    </span>
  );

  const note: ReactNode = on && data && (
    <span className="btc-note">
      1 BTC ={" "}
      {formatMoney(data.rate!)} · {data.source}, {when(data.at)}{" "}
      <button className="icon-btn small" title="Mudar o valor do Bitcoin" aria-label="Mudar o valor do Bitcoin" onClick={() => setEditing(true)}>
        <Pencil />
      </button>
      <button className="icon-btn small" title="Buscar a cotação de agora" aria-label="Buscar a cotação de agora" disabled={busy} onClick={refresh}>
        <RefreshCw />
      </button>
    </span>
  );

  return {
    on,
    /** O valor na moeda escolhida. */
    format: (cents: number) => (on && formatBtc(cents, data?.rate)) || formatMoney(cents),
    switcher,
    note,
    dialog: editing && <RateDialog current={data} onClose={() => setEditing(false)} />,
  };
}

function RateDialog({ current, onClose }: { current?: BtcSettings; onClose: () => void }) {
  const { fail } = useFeedback();
  const [rate, setRate] = useState<number | null>(current?.rate ?? null);
  const [busy, setBusy] = useState(false);
  const fetchNow = () => {
    setBusy(true);
    fetchRate().then(onClose, (e) => {
      setBusy(false);
      fail(e, "Cotação não obtida");
    });
  };
  return (
    <Modal
      title="Valor do Bitcoin"
      onClose={onClose}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" disabled={busy || !rate} onClick={() => setBtcRate(rate ?? 0, "digitada").then(onClose, fail)}>
            Usar este valor
          </button>
        </>
      }
    >
      <p className="muted small">
        O total aparece em Bitcoin por esta cotação; seus registros continuam em reais. A busca só acontece quando você clica e não envia nenhum
        dado seu.
      </p>
      <button className="btn" disabled={busy} onClick={fetchNow}>
        <RefreshCw /> {busy ? "Buscando…" : "Buscar a cotação de agora"}
      </button>
      <div className="field" style={{ marginTop: 16 }}>
        <label>Ou digite quanto vale 1 BTC</label>
        <MoneyInput value={rate} onChange={setRate} placeholder="350.000,00" />
      </div>
    </Modal>
  );
}
