import { ReactNode, useRef } from "react";
import { Download } from "lucide-react";
import { fileSlug, tableRows, toCsv } from "../../lib/csv";
import { native } from "../../services/native";
import { useFeedback } from "../../state/feedback";

/** Botão "CSV" que salva os dados de uma tabela (pelo diálogo nativo de salvar). */
export function CsvButton({ name, rows }: { name: string; rows: () => (string | number | null | undefined)[][] }) {
  const { fail, toast } = useFeedback();
  return (
    <button
      className="link small csv-btn"
      title="Exportar estes dados como CSV"
      onClick={async () => {
        try {
          const path = await native.saveTextFile(`${fileSlug(name)}.csv`, toCsv(rows()), "CSV", "csv");
          if (path) toast("CSV exportado.", "ok");
        } catch (e) {
          fail(e, "Falha ao exportar");
        }
      }}
    >
      <Download size={12} /> CSV
    </button>
  );
}

/** Envolve um relatório em tabela e oferece exportá-lo como CSV, exatamente como está na tela. */
export function Exportable({ name, children }: { name: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div className="exportable" ref={ref}>
      <CsvButton
        name={name}
        rows={() => {
          const t = ref.current?.querySelector("table");
          return t ? tableRows(t) : [];
        }}
      />
      {children}
    </div>
  );
}
