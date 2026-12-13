import { Modal } from "../ui/Modal";

/** Todos os atalhos de teclado (abre com "?" fora de campos de texto). Mantido junto do README. */
const GROUPS: [string, [string, string][]][] = [
  [
    "Em qualquer lugar",
    [
      ["Ctrl K", "Buscar; comece com > para ações (nova tarefa, registrar gasto, Rosário…)"],
      ["Ctrl Shift Espaço", "Captura rápida (também com o app na bandeja)"],
      ["Ctrl T", "Ir para a folha do dia"],
      ["Ctrl N", "Nova página de Conhecimento"],
      ["Ctrl Shift N", "Nova anotação (folha solta)"],
      ["Ctrl \\", "Recolher ou expandir a barra lateral"],
      ["Ctrl +  /  Ctrl −  /  Ctrl 0", "Aumentar, diminuir ou restaurar o tamanho do texto"],
      ["?", "Mostrar estes atalhos"],
    ],
  ],
  [
    "Navegação",
    [
      ["← →", "Nas abas de uma área: aba vizinha"],
      ["Alt ← / Alt →", "Na Semana, com um cartão focado: muda a tarefa de dia"],
    ],
  ],
  [
    "Triagem",
    [
      ["T  N  G  K  O", "Enviar para tarefa, nota, gasto, pergunta ou intenção"],
      ["D", "Descartar"],
      ["J / ↑ ↓", "Mover entre itens"],
      ["E", "Editar o texto antes de triar"],
    ],
  ],
  [
    "Escrita",
    [
      ["[[", "Link para outra página"],
      ["Ctrl clique", "Abrir link externo no navegador"],
      ["Ctrl Shift F", "Anotações: escrita limpa (Esc volta)"],
      ["Ctrl PageUp / PageDown", "Anotações: página anterior / seguinte"],
      ["#  -  1.  >  ```", "Atalhos de Markdown: título, lista, lista numerada, citação, código"],
    ],
  ],
];

export function ShortcutsPanel({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Atalhos de teclado" onClose={onClose} wide>
      <div className="shortcuts-grid">
        {GROUPS.map(([title, rows]) => (
          <section key={title}>
            <h3 className="section-sub" style={{ marginTop: 0 }}>
              {title}
            </h3>
            <dl className="shortcuts-list">
              {rows.map(([keys, what]) => (
                <div key={keys} className="shortcuts-row">
                  <dt>
                    {keys.split(/\s{2,}|\s(?=\/)|(?<=\/)\s/).map((k, i) => (k.trim() === "/" ? <span key={i} className="faint"> / </span> : <kbd key={i}>{k.trim()}</kbd>))}
                  </dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
