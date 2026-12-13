import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { Plus, Upload } from "lucide-react";
import { areaByKey } from "../../config/areas";
import { TREASURY_TABS } from "../../config/tabs";
import { materializeRecurrences } from "../../db/repositories/finance";
import { listItems } from "../../db/repositories/items";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { PageFrame } from "../../components/layout/PageFrame";
import { AreaHeader } from "../../components/page/AreaHeader";
import { AreaIcon } from "../../components/ui/Icon";
import { TxDefaults, TxDialog } from "./TxDialog";
import { ImportWizard } from "./ImportWizard";
import { Dashboard } from "./Dashboard";
import { TransactionsView } from "./TransactionsView";
import { AccountsView } from "./AccountsView";
import { CardsView } from "./CardsView";
import { BudgetView } from "./BudgetView";
import { ReportsView } from "./ReportsView";
import { AcervoView } from "./AcervoView";
import { RulesView } from "./RulesView";
import { WealthView } from "./WealthView";

const TABS = TREASURY_TABS;

interface TreasuryCtx {
  newTx: (defaults?: TxDefaults) => void;
  editTx: (id: string) => void;
  importFile: () => void;
}

const Ctx = createContext<TreasuryCtx | null>(null);
export const useTreasury = () => useContext(Ctx)!;

/**
 * Tesouro: finanças pessoais. Mantém a capa e o cabeçalho editorial da área; abaixo, um
 * microcosmo com navegação própria. Todos os números vêm do que foi registrado ou importado.
 */
export function TreasuryPage() {
  const area = areaByKey("tesouro")!;
  const { tab = "painel" } = useParams();
  const { fail } = useFeedback();
  const [dialog, setDialog] = useState<{ id?: string; defaults?: TxDefaults } | null>(null);
  const [importing, setImporting] = useState(false);
  const { data: treasureCount = 0 } = useQuery(async () => (await listItems({ kind: "treasure", light: true })).length, [], ["items"]);

  // Gera as ocorrências previstas das recorrências ao abrir a área (idempotente).
  useEffect(() => {
    materializeRecurrences().catch(fail);
  }, [fail]);

  const ctx: TreasuryCtx = {
    newTx: (defaults) => setDialog({ defaults }),
    editTx: (id) => setDialog({ id }),
    importFile: () => setImporting(true),
  };
  const tabs: (readonly [string, string])[] = [...TABS, ...(treasureCount > 0 || tab === "acervo" ? ([["acervo", "Acervo"]] as const) : [])];
  const current = tabs.find(([k]) => k === tab) ?? tabs[0];

  let body: ReactNode;
  switch (current[0]) {
    case "movimentacoes":
      body = <TransactionsView />;
      break;
    case "contas":
      body = <AccountsView />;
      break;
    case "cartoes":
      body = <CardsView />;
      break;
    case "orcamento":
      body = <BudgetView />;
      break;
    case "patrimonio":
      body = <WealthView />;
      break;
    case "relatorios":
      body = <ReportsView />;
      break;
    case "regras":
      body = <RulesView />;
      break;
    case "acervo":
      body = <AcervoView />;
      break;
    default:
      body = <Dashboard />;
  }

  return (
    <Ctx.Provider value={ctx}>
      <PageFrame
        crumbs={[{ label: area.label, icon: <AreaIcon name={area.icon} size={15} />, to: "/tesouro" }, { label: current[1] }]}
        actions={
          <>
            <button className="btn ghost small" onClick={() => setImporting(true)}>
              <Upload /> Importar extrato ou fatura
            </button>
            <button className="btn small primary" onClick={() => setDialog({})}>
              <Plus /> Nova movimentação
            </button>
          </>
        }
      >
        <div className="page">
          <AreaHeader
            area={area}
            strip={current[0] !== "painel"}
            wide
          >
            <nav className="mc-tabs" aria-label="Seções do Tesouro">
              {tabs.map(([k, label]) => (
                <NavLink key={k} to={`/tesouro/${k}`} className={() => `mc-tab ${current[0] === k ? "on" : ""}`}>
                  {label}
                </NavLink>
              ))}
            </nav>
            {body}
          </AreaHeader>
        </div>
      </PageFrame>
      {dialog && <TxDialog id={dialog.id} defaults={dialog.defaults} onClose={() => setDialog(null)} />}
      {importing && <ImportWizard onClose={() => setImporting(false)} />}
    </Ctx.Provider>
  );
}
