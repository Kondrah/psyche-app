import inicio from "../assets/covers/inicio.jpg";
import conhecimento from "../assets/covers/conhecimento.jpg";
import documentos from "../assets/covers/documentos.jpg";
import anotacoes from "../assets/covers/anotacoes.jpg";
import tesouro from "../assets/covers/tesouro.jpg";
import hoje from "../assets/covers/hoje.jpg";
import semana from "../assets/covers/semana.jpg";
import prazos from "../assets/covers/prazos.jpg";
import oracoes from "../assets/covers/oracoes.jpg";
import abismo from "../assets/covers/abismo.jpg";
import estudos from "../assets/covers/estudos.jpg";
import { EntityKind, ItemKind } from "../types/models";

/** Capas embutidas (gravuras de domínio público — ver README). */
export const BUILTIN_COVERS: Record<string, { src: string; label: string; position: number }> = {
  inicio: { src: inicio, label: "Doré — Caronte (Inferno III)", position: 42 },
  conhecimento: { src: conhecimento, label: "Piranesi — Arco de Tito", position: 45 },
  documentos: { src: documentos, label: "Doré — Avaros e pródigos (Inferno VII)", position: 40 },
  anotacoes: { src: anotacoes, label: "Doré — Paraíso Perdido", position: 50 },
  tesouro: { src: tesouro, label: "Doré — Rafael e Adão (Paraíso Perdido)", position: 30 },
  hoje: { src: hoje, label: "Doré — Os Titãs (Inferno XXXI)", position: 45 },
  semana: { src: semana, label: "Doré — A Morte no cavalo amarelo", position: 40 },
  prazos: { src: prazos, label: "Doré — Dante e Virgílio na selva", position: 55 },
  oracoes: { src: oracoes, label: "Doré — A destruição do Leviatã", position: 60 },
  abismo: { src: abismo, label: "Doré — O desespero de Satã", position: 40 },
  estudos: { src: estudos, label: "Rembrandt — Fausto no seu gabinete", position: 47 },
};

export type AreaKey = "hoje" | "semana" | "calendario" | "prazos" | "projetos" | "estudos" | "conhecimento" | "documentos" | "anotacoes" | "tesouro" | "oracoes";

export interface AreaDef {
  key: AreaKey;
  label: string;
  path: string;
  /** Tipo de item armazenado na área (para as bibliotecas). */
  kind?: ItemKind;
  icon: string;
  cover: string;
  /** Rótulo singular usado em botões ("Nova anotação"). */
  newLabel?: string;
  description: string;
}

export const AREAS: AreaDef[] = [
  { key: "estudos", label: "Estudos", path: "/estudos", icon: "graduation-cap", cover: "estudos", description: "Matérias, planejamento, sessões cronometradas, revisão espaçada e progresso." },
  { key: "conhecimento", label: "Conhecimento", path: "/conhecimento", kind: "knowledge", icon: "library", cover: "conhecimento", newLabel: "Nova página", description: "Biblioteca intelectual: obras, conceitos, autores, citações e perguntas, organizados pelas artes liberais e pelas suas áreas." },
  { key: "documentos", label: "Documentos", path: "/documentos", kind: "document", icon: "file-text", cover: "documentos", newLabel: "Novo documento", description: "Gerenciador de arquivos: pastas, busca no texto, detalhes e integridade." },
  { key: "anotacoes", label: "Anotações", path: "/anotacoes", kind: "note", icon: "feather", cover: "anotacoes", newLabel: "Nova anotação", description: "Ideias, pensamentos e observações rápidas." },
  { key: "tesouro", label: "Tesouro", path: "/tesouro", kind: "treasure", icon: "gem", cover: "tesouro", description: "Finanças pessoais: contas, cartões, faturas, orçamento e análises." },
  { key: "hoje", label: "Hoje", path: "/hoje", icon: "sun", cover: "hoje", description: "Tarefas, foco e notas do dia." },
  { key: "semana", label: "Semana", path: "/semana", icon: "calendar-range", cover: "semana", description: "Planejamento da semana." },
  { key: "calendario", label: "Calendário", path: "/calendario", icon: "calendar-days", cover: "inicio", description: "O mês com as datas que você marca, prazos e contas a pagar." },
  { key: "prazos", label: "Prazos", path: "/prazos", icon: "hourglass", cover: "prazos", description: "Datas importantes e vencimentos." },
  { key: "projetos", label: "Projetos", path: "/projetos", icon: "target", cover: "abismo", description: "Resultados com várias tarefas: progresso e próxima ação." },
  { key: "oracoes", label: "Orações", path: "/oracoes", kind: "prayer", icon: "flame", cover: "oracoes", newLabel: "Novo registro", description: "Orações, Rosário, calendário litúrgico, intenções, diário espiritual e rotina." },
];

export const DEFAULT_AREA_ORDER: AreaKey[] = AREAS.map((a) => a.key);

export const areaByKey = (key: string): AreaDef | undefined => AREAS.find((a) => a.key === key);
export const areaByKind = (kind: ItemKind): AreaDef => AREAS.find((a) => a.kind === kind)!;

export const KIND_LABEL: Record<EntityKind, string> = {
  knowledge: "Conhecimento",
  document: "Documentos",
  note: "Anotações",
  treasure: "Tesouro",
  prayer: "Orações",
  task: "Tarefa",
  deadline: "Prazo",
  transaction: "Movimentação",
  subject: "Matéria",
  project: "Projeto",
};

export const TREASURE_TYPE_LABEL: Record<string, string> = {
  link: "Link",
  image: "Imagem",
  text: "Texto",
  file: "Arquivo",
  reference: "Referência",
  quote: "Citação",
  resource: "Recurso de estudo",
};

export const PRIORITY_LABEL = ["Nenhuma", "Baixa", "Média", "Alta"] as const;
