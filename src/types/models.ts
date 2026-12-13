import type { Recurrence } from "../lib/recurrence";

/**
 * Modelos de dados do domínio.
 *
 * Decisão central: todas as "páginas" (conhecimento, documentos, anotações, tesouro,
 * orações) compartilham uma única entidade `Item`, diferenciada por `kind`. Assim editor,
 * tags, busca, relações e favoritos funcionam igual em todas as áreas, e converter uma
 * anotação em documento é apenas trocar o `kind`, preservando id, links e relações.
 */

export const ITEM_KINDS = ["knowledge", "document", "note", "treasure", "prayer"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const TREASURE_TYPES = ["link", "image", "text", "file", "reference", "quote", "resource"] as const;
export type TreasureType = (typeof TREASURE_TYPES)[number];

export type EntityType = "item" | "task" | "deadline" | "transaction" | "subject" | "project";

/** Tipo exibível de qualquer entidade (rótulo e ícone). */
export type EntityKind = ItemKind | "task" | "deadline" | "transaction" | "subject" | "project";

export interface EntityRef {
  type: EntityType;
  id: string;
}

export interface Item {
  id: string;
  kind: ItemKind;
  title: string;
  icon: string | null;
  cover: string | null;
  coverPosition: number;
  content: string;
  description: string;
  categoryId: string | null;
  subtype: string | null;
  url: string | null;
  attachmentId: string | null;
  pinned: boolean;
  favorite: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  kind: ItemKind;
  name: string;
  position: number;
}

export type Priority = 0 | 1 | 2 | 3;

export interface Task {
  id: string;
  title: string;
  notes: string;
  priority: Priority;
  /** Data local no formato YYYY-MM-DD, ou null para tarefas sem data. */
  dueDate: string | null;
  /** Horário local HH:MM, opcional (só com data). */
  dueTime: string | null;
  /** Lembrete: minutos antes do horário (ou das 9h do dia, sem horário). null = sem lembrete. */
  remindMinutesBefore: number | null;
  recurrence: Recurrence | null;
  /** Etapas (subtarefas): total e concluídas. */
  stepsTotal: number;
  stepsDone: number;
  projectId: string | null;
  projectTitle: string | null;
  doneAt: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface Deadline {
  id: string;
  title: string;
  description: string;
  /** Data e hora locais no formato YYYY-MM-DDTHH:mm. */
  dueAt: string;
  priority: Priority;
  remindMinutesBefore: number | null;
  notifiedAt: string | null;
  doneAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Tag {
  id: string;
  name: string;
}

export interface Attachment {
  id: string;
  originalName: string;
  storedPath: string;
  extension: string;
  size: number;
  createdAt: string;
}

export interface Relation {
  id: string;
  source: "manual" | "link";
  from: EntityRef;
  to: EntityRef;
  createdAt: string;
}

/** Resumo de qualquer entidade, usado em listas de relações e na busca. */
export interface EntitySummary {
  ref: EntityRef;
  title: string;
  kind: EntityKind;
  icon: string | null;
  archived: boolean;
}

export interface SearchResult extends EntitySummary {
  snippet: string;
}

export interface DailyEntry {
  date: string;
  focus: string;
}
