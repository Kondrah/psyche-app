/**
 * Abas internas das áreas. Ficam aqui, e não nas páginas, porque a paleta de comandos precisa delas
 * ao abrir o app: importá-las das páginas traria o código de todas para o pacote inicial.
 */
export const TREASURY_TABS = [
  ["painel", "Painel"],
  ["movimentacoes", "Movimentações"],
  ["contas", "Contas"],
  ["cartoes", "Cartões e faturas"],
  ["orcamento", "Orçamento"],
  ["patrimonio", "Patrimônio"],
  ["relatorios", "Relatórios"],
  ["regras", "Regras e categorias"],
] as const;

export const STUDY_TABS = [
  ["painel", "Painel"],
  ["materias", "Matérias"],
  ["planejador", "Planejador"],
  ["cronometro", "Cronômetro"],
  ["revisao", "Revisão"],
  ["progresso", "Progresso"],
] as const;

export const PRAYER_TABS = [
  ["hoje", "Hoje"],
  ["biblioteca", "Biblioteca"],
  ["rosario", "Rosário"],
  ["calendario", "Calendário"],
  ["intencoes", "Intenções"],
  ["novenas", "Novenas"],
  ["diario", "Diário"],
  ["rotina", "Rotina"],
] as const;

export const KNOWLEDGE_TABS = [
  ["biblioteca", "Biblioteca"],
  ["leituras", "Leituras"],
  ["exploracao", "Exploração"],
  ["colecoes", "Coleções"],
  ["grafo", "Grafo"],
  ["areas", "Áreas"],
] as const;

export const NOTES_TABS = [
  ["cadernos", "Cadernos"],
  ["marcadores", "Marcadores"],
  ["favoritas", "Favoritas"],
  ["florilegio", "Florilégio"],
  ["arquivo", "Arquivo"],
] as const;
