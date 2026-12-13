/**
 * Estrutura da biblioteca intelectual: tipos de registro com campos próprios e áreas sugeridas.
 * É uma estrutura vazia, sem conteúdo: nada aqui finge ser uma leitura ou uma nota do usuário.
 */
export type RecordType = "book" | "article" | "course" | "lecture" | "concept" | "theory" | "author" | "quote" | "reference" | "note" | "question";

export interface FieldDef {
  key: string;
  label: string;
  long?: boolean;
  placeholder?: string;
}

export interface TypeDef {
  key: RecordType;
  label: string;
  plural: string;
  /** Rótulo curto para a lombada da estante. */
  spine: string;
  fields: FieldDef[];
  /** Mostra o estado de leitura/andamento (obras, cursos). */
  reading?: boolean;
  /** Mostra o grau de compreensão (conceitos, teorias). */
  understanding?: boolean;
  /** Campo exibido como subtítulo nas listas (ex.: autor e ano). */
  subtitle?: (f: Record<string, string>) => string;
}

const by = (f: Record<string, string>, ...keys: string[]) => keys.map((k) => f[k]).filter(Boolean).join(", ");

export const RECORD_TYPES: TypeDef[] = [
  {
    key: "book",
    label: "Livro",
    plural: "Livros",
    spine: "LIV",
    reading: true,
    fields: [
      { key: "author", label: "Autor" },
      { key: "originalTitle", label: "Título original" },
      { key: "translator", label: "Tradução" },
      { key: "edition", label: "Edição" },
      { key: "publisher", label: "Editora" },
      { key: "year", label: "Ano" },
      { key: "pages", label: "Páginas" },
      { key: "isbn", label: "ISBN" },
    ],
    subtitle: (f) => by(f, "author", "year"),
  },
  {
    key: "article",
    label: "Artigo",
    plural: "Artigos",
    spine: "ART",
    reading: true,
    fields: [
      { key: "author", label: "Autor(es)" },
      { key: "venue", label: "Periódico ou publicação" },
      { key: "year", label: "Ano" },
      { key: "volume", label: "Volume, número, páginas" },
      { key: "doi", label: "DOI" },
    ],
    subtitle: (f) => by(f, "author", "year"),
  },
  {
    key: "course",
    label: "Curso",
    plural: "Cursos",
    spine: "CUR",
    reading: true,
    fields: [
      { key: "institution", label: "Instituição ou plataforma" },
      { key: "teacher", label: "Professor" },
      { key: "hours", label: "Carga horária" },
      { key: "period", label: "Período" },
    ],
    subtitle: (f) => by(f, "institution", "teacher"),
  },
  {
    key: "lecture",
    label: "Aula",
    plural: "Aulas",
    spine: "AUL",
    fields: [
      { key: "teacher", label: "Professor" },
      { key: "date", label: "Data" },
      { key: "course", label: "Disciplina ou curso" },
    ],
    subtitle: (f) => by(f, "course", "teacher", "date"),
  },
  {
    key: "concept",
    label: "Conceito",
    plural: "Conceitos",
    spine: "CON",
    understanding: true,
    fields: [
      { key: "definition", label: "Definição pessoal", long: true, placeholder: "Com as suas palavras" },
      { key: "examples", label: "Exemplos", long: true },
      { key: "sources", label: "Fontes", long: true, placeholder: "Onde aparece, quem o define" },
    ],
    subtitle: (f) => f.definition?.slice(0, 80) ?? "",
  },
  {
    key: "theory",
    label: "Teoria",
    plural: "Teorias",
    spine: "TEO",
    understanding: true,
    fields: [
      { key: "proponents", label: "Proponentes" },
      { key: "period", label: "Época" },
      { key: "thesis", label: "Tese central", long: true },
      { key: "objections", label: "Objeções conhecidas", long: true },
    ],
    subtitle: (f) => by(f, "proponents", "period"),
  },
  {
    key: "author",
    label: "Autor",
    plural: "Autores",
    spine: "AUT",
    fields: [
      { key: "dates", label: "Datas", placeholder: "Ex.: 1225–1274" },
      { key: "school", label: "Escola ou tradição" },
      { key: "works", label: "Obras principais", long: true },
    ],
    subtitle: (f) => by(f, "dates", "school"),
  },
  {
    key: "quote",
    label: "Citação",
    plural: "Citações",
    spine: "CIT",
    fields: [
      { key: "text", label: "Texto", long: true },
      { key: "author", label: "Autor" },
      { key: "work", label: "Obra" },
      { key: "locator", label: "Página ou passagem" },
    ],
    subtitle: (f) => by(f, "author", "work"),
  },
  {
    key: "reference",
    label: "Referência bibliográfica",
    plural: "Referências",
    spine: "REF",
    fields: [{ key: "citation", label: "Referência completa", long: true, placeholder: "No formato que você usa (ABNT, Chicago…)" }],
    subtitle: (f) => f.citation?.slice(0, 80) ?? "",
  },
  {
    key: "note",
    label: "Nota",
    plural: "Notas",
    spine: "NOT",
    fields: [{ key: "about", label: "Sobre (obra, aula, conceito)" }],
    subtitle: (f) => f.about ?? "",
  },
  {
    key: "question",
    label: "Pergunta",
    plural: "Perguntas",
    spine: "PER",
    fields: [
      { key: "context", label: "Contexto", long: true, placeholder: "De onde surgiu a pergunta" },
      { key: "answer", label: "Resposta provisória", long: true },
      // Quaestio: a forma do artigo escolástico (Videtur quod / Sed contra / Respondeo / respostas).
      { key: "videtur", label: "Videtur quod · objeções", long: true, placeholder: "Parece que… (1) … (2) …" },
      { key: "sedContra", label: "Sed contra · em sentido contrário", long: true, placeholder: "Uma autoridade ou razão em contrário" },
      { key: "respondeo", label: "Respondeo · respondo", long: true, placeholder: "A sua resposta, com a distinção que resolve a questão" },
      { key: "replies", label: "Respostas às objeções", long: true, placeholder: "Quanto à 1ª… Quanto à 2ª…" },
    ],
    subtitle: (f) => f.context?.slice(0, 80) ?? "",
  },
];

export const typeDef = (key: string | null | undefined): TypeDef => RECORD_TYPES.find((t) => t.key === key) ?? RECORD_TYPES.find((t) => t.key === "note")!;

export const READING_LABEL: Record<string, string> = {
  "": "—",
  to_read: "Quero ler",
  reading: "Lendo",
  read: "Lido",
  paused: "Pausado",
  abandoned: "Abandonado",
};

export const UNDERSTANDING_LABEL: Record<string, string> = {
  "": "—",
  unclear: "Ainda não compreendido",
  partial: "Compreensão parcial",
  understood: "Compreendido",
};

/** Rótulo das áreas que não estão em nenhum grupo. */
export const UNGROUPED_LABEL = "Outras áreas";

/** Áreas opcionais oferecidas na primeira configuração. São um ponto de partida, não uma classificação universal. */
export const SUGGESTED_AREAS = [
  "Filosofia", "Teologia", "História", "Literatura", "Linguística", "Ciências naturais", "Física", "Biologia", "Química",
  "Matemática", "Computação", "Engenharia", "Direito", "Política", "Economia", "Artes", "Arquitetura", "Psicologia",
  "Estudos clássicos", "Línguas antigas", "Línguas modernas",
];
