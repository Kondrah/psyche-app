/**
 * Modelos de página do caderno: só a estrutura (títulos de seção), escrita para o app. Nenhum
 * texto citado; o conteúdo é sempre do usuário.
 */
export interface NoteTemplate {
  key: string;
  label: string;
  /** Título sugerido (o usuário completa). */
  title: string;
  content: string;
}

export const NOTE_TEMPLATES: NoteTemplate[] = [
  {
    key: "aula",
    label: "Aula",
    title: "Aula: ",
    content: "**Matéria:** \n**Data:** \n\n## Tema\n\n## Pontos principais\n\n## Exemplos\n\n## Dúvidas\n\n## Para revisar\n",
  },
  {
    key: "leitura",
    label: "Leitura",
    title: "Leitura: ",
    content: "**Obra:** \n**Trecho (capítulo, páginas):** \n\n## Ideia central\n\n## Argumentos\n\n## Passagens marcadas\n\n## O que penso\n\n## Perguntas\n",
  },
  {
    key: "reuniao",
    label: "Reunião",
    title: "Reunião: ",
    content: "**Data:** \n**Participantes:** \n\n## Pauta\n\n## Decisões\n\n## Próximos passos\n\n- [ ] \n",
  },
  {
    key: "homilia",
    label: "Sermão ou homilia",
    title: "Homilia: ",
    content: "**Celebração:** \n**Leituras (referências):** \n\n## O que foi dito\n\n## O que me tocou\n\n## Propósito\n",
  },
];
