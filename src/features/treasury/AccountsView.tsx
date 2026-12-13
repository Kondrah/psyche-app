import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Archive, ArchiveRestore, Landmark, MoreHorizontal, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { accountBalances, AccountInput, createAccount, deleteAccount, setAccountArchived, updateAccount } from "../../db/repositories/finance";
import { useQuery } from "../../hooks/useQuery";
import { today } from "../../lib/dates";
import { formatMoney } from "../../lib/money";
import { useFeedback } from "../../state/feedback";
import { Account, ACCOUNT_TYPE_LABEL, AccountType } from "../../types/finance";
import { Modal } from "../../components/ui/Modal";
import { useMenu } from "../../components/ui/Menu";
import { Empty } from "../../components/ui/States";
import { MoneyInput, useFinRefs } from "./shared";
import { BalanceDialog } from "./BalanceDialog";

export function AccountsView() {
  const refs = useFinRefs();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { fail, confirm, toast } = useFeedback();
  const [openMenu, menu] = useMenu();
  const [editing, setEditing] = useState<Account | "new" | null>(null);
  const [balance, setBalance] = useState<{ accountId?: string } | null>(null);
  const { data: balances = new Map() } = useQuery(accountBalances, [], ["finance"]);

  useEffect(() => {
    if (params.get("nova")) {
      setEditing("new");
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const list = refs.allAccounts;
  const active = list.filter((a) => !a.archivedAt);
  const archived = list.filter((a) => a.archivedAt);
  const total = active.reduce((s, a) => s + (balances.get(a.id)?.current ?? 0), 0);

  const actions = (e: React.MouseEvent, a: Account) => {
    e.stopPropagation();
    openMenu(e, [
      { label: "Editar saldo", icon: Wallet, onSelect: () => setBalance({ accountId: a.id }) },
      { label: "Editar conta", icon: Pencil, onSelect: () => setEditing(a) },
      {
        label: a.archivedAt ? "Reativar" : "Arquivar",
        icon: a.archivedAt ? ArchiveRestore : Archive,
        onSelect: () => setAccountArchived(a.id, !a.archivedAt).catch(fail),
      },
      {
        label: "Excluir",
        icon: Trash2,
        danger: true,
        onSelect: async () => {
          if (!(await confirm({ title: `Excluir “${a.name}”?`, body: "Só é possível excluir contas sem movimentações.", confirmLabel: "Excluir", danger: true }))) return;
          try {
            await deleteAccount(a.id);
            toast("Conta excluída.");
          } catch (err) {
            fail(err);
          }
        },
      },
    ]);
  };

  const row = (a: Account) => {
    const b = balances.get(a.id);
    return (
      <div key={a.id} className={`acct ${a.archivedAt ? "archived" : ""}`} onClick={() => navigate(`/tesouro/movimentacoes?source=acc:${a.id}&size=12`)}>
        <Landmark className="acct-icon" />
        <div className="acct-main">
          <div className="acct-name">{a.name}</div>
          <div className="muted small">
            {ACCOUNT_TYPE_LABEL[a.type]}
            {a.institution ? ` · ${a.institution}` : ""}
          </div>
        </div>
        <div className="acct-bal">
          <div className="mono">{formatMoney(b?.current ?? a.openingBalance)}</div>
          {b && b.projected !== b.current && <div className="muted small">previsto {formatMoney(b.projected)}</div>}
        </div>
        <button className="icon-btn" onClick={(e) => actions(e, a)} aria-label="Ações da conta">
          <MoreHorizontal />
        </button>
      </div>
    );
  };

  return (
    <>
      <div className="section-sub" style={{ marginTop: 0 }}>
        Contas · {formatMoney(total)}
        <span className="grow" />
        {list.length > 0 && (
          <button className="btn ghost small" onClick={() => setBalance({})}>
            <Wallet /> Editar saldos
          </button>
        )}
        <button className="btn ghost small" onClick={() => setEditing("new")}>
          <Plus /> Nova conta
        </button>
      </div>
      <p className="muted small" style={{ marginTop: -4 }}>
        Saldos <b>estimados</b>: saldo inicial + movimentações realizadas até hoje. Para conferir com o banco, compare com o extrato e use
        “Editar saldos” ou registre o que faltar.
      </p>
      {active.length === 0 && (
        <Empty title="Nenhuma conta cadastrada." vignette={{ cover: "tesouro" }}>
          <p className="muted small">Comece pela conta em que o dinheiro entra; as outras podem vir depois.</p>
          <button className="btn" style={{ marginTop: 12 }} onClick={() => setEditing("new")}>
            <Plus /> Cadastrar conta
          </button>
        </Empty>
      )}
      <div className="acct-list">{active.map(row)}</div>
      {archived.length > 0 && (
        <>
          <div className="section-sub">Arquivadas</div>
          <div className="acct-list">{archived.map(row)}</div>
        </>
      )}
      {menu}
      {balance && <BalanceDialog accountId={balance.accountId} onClose={() => setBalance(null)} />}
      {editing && <AccountDialog account={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function AccountDialog({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const { fail, toast } = useFeedback();
  const [f, setF] = useState<AccountInput>(
    account
      ? { name: account.name, institution: account.institution, type: account.type, openingBalance: account.openingBalance, openingDate: account.openingDate }
      : { name: "", institution: "", type: "checking", openingBalance: 0, openingDate: today() },
  );
  const save = async () => {
    try {
      if (account) await updateAccount(account.id, f);
      else await createAccount(f);
      toast(account ? "Conta atualizada." : "Conta criada.", "ok");
      onClose();
    } catch (e) {
      fail(e, "Não foi possível salvar");
    }
  };
  return (
    <Modal
      title={account ? "Editar conta" : "Nova conta"}
      onClose={onClose}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" onClick={save}>
            Salvar
          </button>
        </>
      }
    >
      <div className="field">
        <label>Nome</label>
        <input className="input" autoFocus value={f.name} placeholder="Ex.: Conta corrente" onChange={(e) => setF({ ...f, name: e.target.value })} />
      </div>
      <div className="field-row">
        <div className="field">
          <label>Instituição</label>
          <input className="input" value={f.institution} placeholder="Opcional" onChange={(e) => setF({ ...f, institution: e.target.value })} />
        </div>
        <div className="field">
          <label>Tipo</label>
          <select className="select" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as AccountType })}>
            {(Object.keys(ACCOUNT_TYPE_LABEL) as AccountType[]).map((t) => (
              <option key={t} value={t}>
                {ACCOUNT_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label>Saldo inicial</label>
          <MoneyInput value={f.openingBalance ?? 0} allowNegative onChange={(v) => setF({ ...f, openingBalance: v ?? 0 })} />
        </div>
        <div className="field">
          <label>Em</label>
          <input className="input" type="date" value={f.openingDate ?? ""} onChange={(e) => setF({ ...f, openingDate: e.target.value || null })} />
        </div>
      </div>
      <p className="muted small">O saldo inicial é o ponto de partida. Movimentações anteriores a essa data também somam, se você as registrar.</p>
    </Modal>
  );
}
