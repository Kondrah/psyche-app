import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { BtcSettings, getBtc, setBtcRate } from "../../db/repositories/btc";
import { accountBalances, listAccounts, setAccountBalances } from "../../db/repositories/finance";
import { btcToCents, formatBtc, formatBtcAmount, parseBtc } from "../../lib/btc";
import { formatMoney } from "../../lib/money";
import { native } from "../../services/native";
import { useFeedback } from "../../state/feedback";
import { Account } from "../../types/finance";
import { Modal } from "../../components/ui/Modal";
import { Empty } from "../../components/ui/States";
import { MoneyInput } from "./shared";

/** Campo em BTC ligado a um valor em centavos, pela cotação. */
function BtcInput({ cents, rate, label, onChange }: { cents: number; rate: number; label: string; onChange: (cents: number) => void }) {
  const [text, setText] = useState(formatBtcAmount(cents, rate));
  useEffect(() => {
    // Só reescreve quando o valor mudou por fora: o que foi digitado fica como está.
    setText((t) => {
      const sats = parseBtc(t);
      return sats != null && btcToCents(sats, rate) === cents ? t : formatBtcAmount(cents, rate);
    });
  }, [cents, rate]);
  return (
    <label className="money-input">
      <span>₿</span>
      <input
        className="input mono"
        inputMode="decimal"
        aria-label={label}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const sats = parseBtc(e.target.value);
          if (sats != null) onChange(btcToCents(sats, rate));
        }}
        onBlur={() => parseBtc(text) == null && setText(formatBtcAmount(cents, rate))}
      />
    </label>
  );
}

/** Corrige o saldo das contas, em reais ou em Bitcoin, e o valor do Bitcoin usado no Tesouro. */
export function BalanceDialog({ accountId, onClose }: { accountId?: string; onClose: () => void }) {
  const { fail, toast } = useFeedback();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [initial, setInitial] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState<Record<string, number>>({});
  const [btc, setBtc] = useState<BtcSettings | null>(null);
  const [rate, setRate] = useState<number | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Lido uma vez ao abrir, para uma recarga não apagar o que está sendo digitado.
  useEffect(() => {
    Promise.all([listAccounts(true), accountBalances(), getBtc()]).then(([list, balances, b]) => {
      const current = Object.fromEntries(list.map((a) => [a.id, balances.get(a.id)?.current ?? 0]));
      // Contas arquivadas com saldo também entram no total do Painel.
      setAccounts(list.filter((a) => (accountId ? a.id === accountId : !a.archivedAt || current[a.id] !== 0)));
      setInitial(current);
      setDraft(current);
      setBtc(b);
      setRate(b.rate);
    }, fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!accounts || !btc) return null;
  const changed = accounts.filter((a) => draft[a.id] !== initial[a.id]);
  // Apagar o campo da cotação não conta como mudança: mantém a guardada.
  const rateChanged = rate != null && rate > 0 && (rate !== btc.rate || source != null);
  const total = accounts.reduce((s, a) => s + draft[a.id], 0);

  const fetchNow = () => {
    setBusy(true);
    native
      .btcQuote()
      .then(
        (q) => {
          setRate(q.cents);
          setSource(q.source);
        },
        (e) => fail(e, "Cotação não obtida"),
      )
      .finally(() => setBusy(false));
  };
  const save = async () => {
    setBusy(true);
    try {
      if (changed.length) await setAccountBalances(Object.fromEntries(changed.map((a) => [a.id, draft[a.id]])));
      if (rateChanged) await setBtcRate(rate, source ?? "digitada", btc.show);
      toast(changed.length ? "Saldo atualizado." : "Valor do Bitcoin atualizado.", "ok");
      onClose();
    } catch (e) {
      fail(e, "Não foi possível salvar");
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Editar saldo"
      onClose={onClose}
      wide
      footer={
        <>
          {accounts.length > 1 && (
            <span className="muted small">
              Total {formatMoney(total)}
              {rate ? ` · ${formatBtc(total, rate)}` : ""}
            </span>
          )}
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" disabled={busy || (!changed.length && !rateChanged)} onClick={save}>
            Salvar
          </button>
        </>
      }
    >
      {accounts.length === 0 && <Empty inline>Nenhuma conta cadastrada.</Empty>}
      {accounts.map((a, i) => (
        <div key={a.id} className="field">
          <label>
            {a.name}
            {a.archivedAt ? " (arquivada)" : ""}
          </label>
          <div className="balance-row">
            <MoneyInput value={draft[a.id]} allowNegative autoFocus={i === 0} onChange={(v) => v != null && setDraft((d) => ({ ...d, [a.id]: v }))} />
            {!!rate && <BtcInput cents={draft[a.id]} rate={rate} label={`${a.name} em Bitcoin`} onChange={(v) => setDraft((d) => ({ ...d, [a.id]: v }))} />}
          </div>
        </div>
      ))}
      <p className="muted small">
        Escreva o saldo de hoje. A diferença entra no saldo inicial da conta, sem criar receita nem despesa; por isso a evolução dos meses anteriores
        também se desloca. O valor fica guardado em reais.
      </p>
      <hr className="divider" />
      <div className="field">
        <label>Valor de 1 Bitcoin</label>
        <div className="balance-row">
          <MoneyInput
            value={rate}
            placeholder="350.000,00"
            onChange={(v) => {
              setRate(v);
              setSource(null);
            }}
          />
          <button className="btn" disabled={busy} onClick={fetchNow}>
            <RefreshCw /> Buscar a cotação de agora
          </button>
        </div>
      </div>
    </Modal>
  );
}
