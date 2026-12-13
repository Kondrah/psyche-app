/**
 * O que o app sabe fazer com cada tipo de arquivo. Três níveis, mostrados ao usuário:
 * - armazenado: todo arquivo importado (cópia na pasta do app, aberto no programa padrão);
 * - visualizável: há pré-visualização dentro do app;
 * - indexável: o texto pode ser extraído e entra na busca.
 * Nenhum formato é editado pelo app; o original nunca é modificado.
 */
export type FileGroup = "pdf" | "word" | "sheet" | "text" | "markdown" | "image" | "slides" | "archive" | "audio" | "video" | "other";

export const GROUP_LABEL: Record<FileGroup, string> = {
  pdf: "PDF",
  word: "Documento de texto",
  sheet: "Planilha",
  text: "Texto",
  markdown: "Markdown",
  image: "Imagem",
  slides: "Apresentação",
  archive: "Compactado",
  audio: "Áudio",
  video: "Vídeo",
  other: "Outro",
};

const GROUPS: Record<FileGroup, string[]> = {
  pdf: ["pdf"],
  word: ["docx", "doc", "odt", "rtf"],
  sheet: ["xlsx", "xls", "ods", "csv", "tsv"],
  text: ["txt", "log", "json", "xml", "yml", "yaml", "ini", "html", "htm"],
  markdown: ["md", "markdown"],
  image: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "tif", "tiff", "heic"],
  slides: ["pptx", "ppt", "odp", "key"],
  archive: ["zip", "rar", "7z", "tar", "gz"],
  audio: ["mp3", "wav", "flac", "ogg", "m4a"],
  video: ["mp4", "mkv", "mov", "avi", "webm"],
  other: [],
};

export const groupOf = (ext: string): FileGroup =>
  (Object.entries(GROUPS).find(([, list]) => list.includes(ext.toLowerCase()))?.[0] as FileGroup) ?? "other";

/** Extensões com extração de texto implementada. */
const EXTRACTABLE = ["pdf", "docx", "xlsx", "csv", "tsv", "txt", "md", "markdown", "json", "xml", "yml", "yaml", "log", "ini", "html", "htm"];
const PREVIEWABLE = ["pdf", "png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "txt", "md", "markdown", "csv", "json", "log", "xml", "yml", "yaml", "ini", "docx", "xlsx"];

export const isExtractable = (ext: string) => EXTRACTABLE.includes(ext.toLowerCase());
export const isPreviewable = (ext: string) => PREVIEWABLE.includes(ext.toLowerCase());
