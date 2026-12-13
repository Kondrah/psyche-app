import {
  CalendarDays,
  CalendarRange,
  CheckSquare,
  Feather,
  FileText,
  Flame,
  Gem,
  Hourglass,
  Library,
  LucideProps,
  Sun,
  File,
  Coins,
  GraduationCap,
  Target,
} from "lucide-react";
import { ComponentType } from "react";
import { EntityKind } from "../../types/models";

const MAP: Record<string, ComponentType<LucideProps>> = {
  library: Library,
  "file-text": FileText,
  feather: Feather,
  gem: Gem,
  sun: Sun,
  "calendar-days": CalendarDays,
  "calendar-range": CalendarRange,
  hourglass: Hourglass,
  flame: Flame,
  coins: Coins,
  "graduation-cap": GraduationCap,
  task: CheckSquare,
  file: File,
  target: Target,
};

export function AreaIcon({ name, ...props }: { name: string } & LucideProps) {
  const C = MAP[name] ?? FileText;
  return <C {...props} />;
}

const KIND_ICON: Record<EntityKind, string> = {
  knowledge: "file-text",
  document: "file",
  note: "feather",
  treasure: "gem",
  prayer: "flame",
  task: "task",
  deadline: "hourglass",
  transaction: "coins",
  subject: "graduation-cap",
  project: "target",
};

/** Ícone de uma entidade: emoji personalizado, se houver, senão o ícone do tipo. */
export function EntityIcon({ kind, icon }: { kind: EntityKind; icon?: string | null }) {
  if (icon) return <span aria-hidden>{icon}</span>;
  return <AreaIcon name={KIND_ICON[kind]} />;
}
