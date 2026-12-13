export const newId = (): string => crypto.randomUUID();

export const nowIso = (): string => new Date().toISOString();

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export function requireText(value: unknown, field: string, max = 500): string {
  if (typeof value !== "string") throw new ValidationError(`${field} inválido.`);
  const v = value.trim();
  if (!v) throw new ValidationError(`${field} não pode ficar vazio.`);
  if (v.length > max) throw new ValidationError(`${field} excede ${max} caracteres.`);
  return v;
}

export function optionalText(value: unknown, max = 200_000): string {
  if (value == null) return "";
  if (typeof value !== "string") throw new ValidationError("Texto inválido.");
  if (value.length > max) throw new ValidationError(`Texto excede ${max} caracteres.`);
  return value;
}

export function clampPriority(p: unknown): 0 | 1 | 2 | 3 {
  const n = Number(p);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(3, Math.round(n))) as 0 | 1 | 2 | 3;
}

const URL_RE = /^(https?:\/\/|mailto:)/i;

export function normalizeUrl(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  const withScheme = URL_RE.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    if (!["http:", "https:", "mailto:"].includes(u.protocol)) throw new Error();
    return u.toString();
  } catch {
    throw new ValidationError("URL inválida.");
  }
}

export const bool = (v: unknown): boolean => v === 1 || v === true || v === "1";

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

/**
 * Mensagem de erro para o usuário: erros técnicos comuns (banco, sistema de arquivos) viram
 * frases comuns. Erros de validação do próprio app já vêm em português e passam como estão.
 * O texto técnico completo continua no console, para diagnóstico.
 */
export function friendlyError(e: unknown): string {
  const raw = errorMessage(e);
  const rules: [RegExp, string][] = [
    [/UNIQUE constraint failed/i, "Já existe um registro igual a este."],
    [/FOREIGN KEY constraint failed/i, "Este item está ligado a outro e não pode ser alterado assim."],
    [/database is locked|SQLITE_BUSY/i, "O app está terminando outra gravação. Tente de novo em instantes."],
    [/disk I\/O error|no space left|ENOSPC|disco cheio/i, "Não há espaço ou acesso ao disco para gravar. Verifique o espaço livre."],
    [/database disk image is malformed|SQLITE_CORRUPT/i, "O banco de dados apresenta danos. Restaure um backup em Configurações → Dados e backup."],
    [/permission denied|access is denied|acesso negado|EACCES|EPERM/i, "O Windows não permitiu acessar este arquivo ou pasta."],
    [/(No such file|not found|ENOENT|os error 2)/i, "O arquivo não foi encontrado (pode ter sido movido ou apagado)."],
    [/NetworkError|Failed to fetch/i, "Não foi possível concluir a operação."],
  ];
  for (const [re, text] of rules) if (re.test(raw)) return text;
  // Prefixos técnicos que não ajudam o usuário.
  return raw.replace(/^Erro no banco de dados:\s*/i, "").replace(/^error returned from database:\s*(\(code: \d+\)\s*)?/i, "");
}
