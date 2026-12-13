import { useState } from "react";
import { AlarmClock, Bell, CircleAlert, Plus, Wallet } from "lucide-react";
import { areaByKey } from "../../config/areas";
import { isOverdue, listDeadlines } from "../../db/repositories/deadlines";
import { agendaBetween } from "../../db/repositories/agenda";
import { formatMoney } from "../../lib/money";
import { AGENDA_TOPICS, AgendaRow } from "../../components/agenda/Agenda";
import { useQuery } from "../../hooks/useQuery";
import { addDays, toLocalDateTime, today } from "../../lib/dates";
import { useOpener } from "../../state/opener";
import { Deadline } from "../../types/models";
import { PageFrame } from "../../components/layout/PageFrame";
import { AreaHeader } from "../../components/page/AreaHeader";
import { AreaIcon } from "../../components/ui/Icon";
import { Empty, Loading } from "../../components/ui/States";
import { DeadlineRow } from "../../components/tasks/DeadlineRow";

export function DeadlinesPage() {
  const area = areaByKey("prazos")!;
  const { newDeadline } = useOpener();
  const [order, setOrder] = useState<"date" | "priority">("date");
  const [showDone, setShowDone] = useState(false);
  const q = useQuery(() => listDeadlines({ includeDone: true, order }), [order], ["deadlines"]);
  const all = q.data ?? [];
  const t = today();
  const { data: bills = [] } = useQuery(() => agendaBetween(t, addDays(t, 30), { ref: t, overdue: true, sources: ["finance"] }), [t], [...AGENDA_TOPICS]);
  const toPay = bills.filter((b) => b.direction === "out");
  const toPayTotal = toPay.reduce((n, b) => n + (b.amount ?? 0), 0);

  const now = new Date();
  const weekLimit = `${addDays(today(), 7)}T23:59`;
  const pending = all.filter((d) => !d.doneAt);
  const overdue = pending.filter((d) => isOverdue(d, now));
  const thisWeek = pending.filter((d) => !isOverdue(d, now) && d.dueAt <= weekLimit);
  const later = pending.filter((d) => d.dueAt > weekLimit);
  const done = all.filter((d) => d.doneAt);
  const nowLocal = toLocalDateTime(now);

  const Group = ({ title, list, tone }: { title: string; list: Deadline[]; tone?: string }) =>
    list.length === 0 ? null : (
      <>
        <div className="section-sub" style={tone ? { color: tone } : undefined}>
          {title} <span className="mono">· {list.length}</span>
        </div>
        {list.map((d) => (
          <DeadlineRow key={d.id} d={d} />
        ))}
      </>
    );

  return (
    <PageFrame
      crumbs={[{ label: area.label, icon: <AreaIcon name={area.icon} size={15} /> }]}
      actions={
        <button className="btn small primary" onClick={() => newDeadline()}>
          <Plus /> Novo prazo
        </button>
      }
    >
      <div className="page">
        <AreaHeader
          area={area}
          meta={
            <>
              <div className="meta-label">
                <AlarmClock /> Pendentes
              </div>
              <div className="meta-value strong">{pending.length}</div>
              <div className="meta-label">
                <CircleAlert /> Atrasados
              </div>
              <div className="meta-value" style={{ color: overdue.length ? "var(--c-danger)" : undefined }}>
                {overdue.length || <span className="meta-empty">Nenhum</span>}
              </div>
              <div className="meta-label">
                <Bell /> Lembretes
              </div>
              <div className="meta-value muted">
                {pending.filter((d) => d.remindMinutesBefore != null && !d.notifiedAt && d.dueAt > nowLocal).length} agendados · notificações do Windows com o app aberto
              </div>
              {toPay.length > 0 && (
                <>
                  <div className="meta-label">
                    <Wallet /> A pagar
                  </div>
                  <div className="meta-value" style={{ color: toPay.some((b) => b.overdue) ? "var(--c-danger)" : undefined }}>
                    {formatMoney(toPayTotal)} em {toPay.length} {toPay.length === 1 ? "conta" : "contas"} até 30 dias
                    {toPay.some((b) => b.overdue) && ` · ${toPay.filter((b) => b.overdue).length} ${toPay.filter((b) => b.overdue).length === 1 ? "atrasada" : "atrasadas"}`}
                  </div>
                </>
              )}
            </>
          }
        >
          <div className="filters">
            <div className="seg">
              <button className={order === "date" ? "on" : ""} onClick={() => setOrder("date")}>
                Por data
              </button>
              <button className={order === "priority" ? "on" : ""} onClick={() => setOrder("priority")}>
                Por prioridade
              </button>
            </div>
            <span style={{ flex: 1 }} />
            <label className="check">
              <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Mostrar concluídos
            </label>
          </div>
          {q.loading && !q.data && <Loading />}
          {!q.loading && pending.length === 0 && !showDone && bills.length > 0 && <Empty inline>Nenhum prazo pendente.</Empty>}
          {!q.loading && pending.length === 0 && !showDone && bills.length === 0 && (
            <Empty title="Nenhum prazo pendente." vignette={{ cover: "prazos" }}>
              <p className="muted small">Nada vencendo. Quando surgir uma data que não pode passar, registre-a aqui.</p>
              <button className="btn" style={{ marginTop: 12 }} onClick={() => newDeadline()}>
                <Plus /> Registrar prazo
              </button>
            </Empty>
          )}
          <Group title="Atrasados" list={overdue} tone="var(--c-danger)" />
          <Group title="Próximos 7 dias" list={thisWeek} />
          <Group title="Mais adiante" list={later} />
          {showDone && <Group title="Concluídos" list={done} />}
          {bills.length > 0 && (
            <>
              <div className="section-sub">
                Contas e faturas <span className="mono">· {bills.length}</span>
                <span className="grow" />
                <span className="faint small">do Tesouro, próximos 30 dias</span>
              </div>
              {bills.map((b) => (
                <AgendaRow key={b.key} e={b} showDate />
              ))}
            </>
          )}
        </AreaHeader>
      </div>
    </PageFrame>
  );
}
