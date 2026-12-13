/**
 * Barramento simples de "dados mudaram". Repositórios emitem após gravar; telas assinam
 * e recarregam. É mais leve que uma biblioteca de estado global e suficiente para um app
 * local com uma única janela.
 */
export type ChangeTopic = "items" | "tasks" | "deadlines" | "tags" | "relations" | "categories" | "settings" | "daily" | "finance" | "study" | "prayer" | "documents" | "knowledge" | "inbox" | "projects" | "calendar";

type Listener = (topic: ChangeTopic) => void;
const listeners = new Set<Listener>();

export function emitChange(topic: ChangeTopic): void {
  for (const l of listeners) l(topic);
}

export function onChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
