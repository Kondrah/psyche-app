import { lazy, Suspense, useEffect, useState } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { createItem } from "./db/repositories/items";
import { FeedbackProvider, useFeedback } from "./state/feedback";
import { OpenerProvider } from "./state/opener";
import { PrefsProvider, usePrefs } from "./state/prefs";
import { Sidebar } from "./components/layout/Sidebar";
import { SearchPalette } from "./components/search/SearchPalette";
import { DayPage } from "./features/home/DayPage";
import { needsSetup } from "./db/repositories/setup";
import { getSetting, setSetting } from "./db/repositories/settings";
import { useAtmosphere } from "./state/atmosphere";
import { ErrorBoundary, RouteLoading } from "./components/ui/ErrorBoundary";

// A folha do dia abre com o app; as demais telas carregam na primeira visita.
const page = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));
const HomePage = page(() => import("./features/home/HomePage"), "HomePage");
const WeekPage = page(() => import("./features/week/WeekPage"), "WeekPage");
const CalendarPage = page(() => import("./features/calendar/CalendarPage"), "CalendarPage");
const DeadlinesPage = page(() => import("./features/deadlines/DeadlinesPage"), "DeadlinesPage");
const ProjectsPage = page(() => import("./features/projects/ProjectsPage"), "ProjectsPage");
const ItemPage = page(() => import("./features/item/ItemPage"), "ItemPage");
const SettingsPage = page(() => import("./features/settings/SettingsPage"), "SettingsPage");
const TreasuryPage = page(() => import("./features/treasury/TreasuryPage"), "TreasuryPage");
const StudyPage = page(() => import("./features/study/StudyPage"), "StudyPage");
const PrayerPage = page(() => import("./features/prayer/PrayerPage"), "PrayerPage");
const DocumentsPage = page(() => import("./features/documents/DocumentsPage"), "DocumentsPage");
const KnowledgePage = page(() => import("./features/knowledge/KnowledgePage"), "KnowledgePage");
const NotesPage = page(() => import("./features/notes/NotesPage"), "NotesPage");
const NotebookView = page(() => import("./features/notes/NotebookView"), "NotebookView");
const NotebookPrint = page(() => import("./features/notes/NotebookPrint"), "NotebookPrint");
const TriagePage = page(() => import("./features/triage/TriagePage"), "TriagePage");
const ExamenPage = page(() => import("./features/examen/ExamenPage"), "ExamenPage");
const SetupPage = page(() => import("./features/setup/SetupPage"), "SetupPage");
const SeasonsPage = page(() => import("./features/seasons/SeasonsPage"), "SeasonsPage");
const YearBookPage = page(() => import("./features/seasons/YearBookPage"), "YearBookPage");
const LectioPage = page(() => import("./features/lectio/LectioPage"), "LectioPage");
const WeeklyReviewPage = page(() => import("./features/weekly/WeeklyReviewPage"), "WeeklyReviewPage");
const RulePage = page(() => import("./features/rule/RulePage"), "RulePage");
const TimelinePage = page(() => import("./features/timeline/TimelinePage"), "TimelinePage");

const applyZoom = (z: number) => {
  document.body.style.zoom = String(z);
};
import { CaptureModal } from "./components/capture/Capture";
import { ShortcutsPanel } from "./components/help/Shortcuts";
import { listen } from "@tauri-apps/api/event";
import { FocusOverlay } from "./features/study/FocusOverlay";
import { StudyTimerProvider } from "./state/studyTimer";

export function App() {
  return (
    <HashRouter>
      <FeedbackProvider>
        <PrefsProvider>
          <OpenerProvider>
            <StudyTimerProvider>
              <Shell />
            </StudyTimerProvider>
          </OpenerProvider>
        </PrefsProvider>
      </FeedbackProvider>
    </HashRouter>
  );
}

function Shell() {
  const [search, setSearch] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [help, setHelp] = useState(false);

  // "?" (fora de campos de texto) abre o painel de atalhos.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable='true'], .ProseMirror")) return;
      e.preventDefault();
      setHelp((h) => !h);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Dica ao passar o mouse em botões só com ícone: usa o aria-label quando falta o title.
  useEffect(() => {
    const fill = (root: ParentNode) =>
      root.querySelectorAll<HTMLElement>(".icon-btn[aria-label]:not([title])").forEach((el) => el.setAttribute("title", el.getAttribute("aria-label")!));
    fill(document);
    const obs = new MutationObserver((list) => {
      for (const m of list) m.addedNodes.forEach((n) => n instanceof HTMLElement && (n.matches(".icon-btn[aria-label]:not([title])") ? fill(n.parentElement ?? n) : fill(n)));
    });
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, []);

  // Tamanho do texto (Ctrl + / Ctrl − / Ctrl 0). Os estilos usam px, então a escala é aplicada à
  // página inteira (zoom), lembrada entre sessões.
  useEffect(() => {
    getSetting<number>("ui.zoom", 1).then(applyZoom, () => undefined);
  }, []);

  // Abas internas das áreas: ← / → passam para a aba vizinha.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (!el.classList?.contains("mc-tab") || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      const tabs = [...(el.parentElement?.querySelectorAll<HTMLElement>(".mc-tab") ?? [])];
      const i = tabs.indexOf(el);
      const next = tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
      if (next) {
        e.preventDefault();
        next.focus();
        next.click();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Primeiro uso (banco vazio e nunca configurado): configuração inicial.
  useEffect(() => {
    needsSetup().then((need) => need && navigate("/boas-vindas", { replace: true }), () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Atalho global do Windows (registrado no Rust): traz a janela e abre a captura.
  useEffect(() => {
    let off: (() => void) | undefined;
    listen("capture", () => setCapturing(true))
      .then((f) => (off = f))
      .catch(() => undefined);
    return () => off?.();
  }, []);
  const { prefs, update } = usePrefs();
  useAtmosphere(prefs);
  const navigate = useNavigate();
  const location = useLocation();

  // Transição suave entre telas e abas: reinicia uma animação curta de entrada no conteúdo,
  // sem remontar a página (o estado das telas é preservado).
  useEffect(() => {
    const main = document.querySelector<HTMLElement>("main.main");
    if (!main) return;
    main.classList.remove("route-enter");
    void main.offsetWidth;
    main.classList.add("route-enter");
  }, [location.pathname]);
  const { fail } = useFeedback();

  // Atalhos globais de teclado.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (!e.shiftKey && (k === "=" || k === "+" || k === "-" || k === "0")) {
        e.preventDefault();
        const z = Number(document.body.style.zoom || 1);
        const next = k === "0" ? 1 : Math.min(1.6, Math.max(0.8, Math.round((z + (k === "-" ? -0.1 : 0.1)) * 10) / 10));
        applyZoom(next);
        setSetting("ui.zoom", next).catch(() => undefined);
      } else if (e.shiftKey && (e.code === "Space" || k === " ")) {
        e.preventDefault();
        setCapturing(true);
      } else if (k === "k" && !e.shiftKey) {
        e.preventDefault();
        setSearch((s) => !s);
      } else if (k === "\\") {
        e.preventDefault();
        update({ sidebarCollapsed: !prefs.sidebarCollapsed });
      } else if (k === "n" && !e.shiftKey) {
        e.preventDefault();
        createItem({ kind: "knowledge" }).then((i) => navigate(`/item/${i.id}`), fail);
      } else if (k === "n" && e.shiftKey) {
        e.preventDefault();
        createItem({ kind: "note" }).then((i) => navigate(`/item/${i.id}`), fail);
      } else if (k === "t" && !e.shiftKey) {
        e.preventDefault();
        navigate("/");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prefs.sidebarCollapsed, update, navigate, fail]);

  return (
    <div className="shell">
      <Sidebar onSearch={() => setSearch(true)} />
      <main className="main">
        <ErrorBoundary resetKey={location.pathname} onHome={() => navigate("/")}>
        <Suspense fallback={<RouteLoading />}>
        <Routes>
          <Route path="/" element={<DayPage />} />
          <Route path="/forum" element={<HomePage />} />
          {/* Hoje foi fundido na folha do dia (Início). */}
          <Route path="/hoje" element={<Navigate to="/" replace />} />
          <Route path="/semana" element={<WeekPage />} />
          <Route path="/calendario" element={<CalendarPage />} />
          <Route path="/prazos" element={<DeadlinesPage />} />
          <Route path="/projetos/:id?" element={<ProjectsPage />} />
          <Route path="/conhecimento/:tab?" element={<KnowledgePage />} />
          <Route path="/documentos" element={<DocumentsPage />} />
          <Route path="/anotacoes/caderno/:id" element={<NotebookView />} />
          <Route path="/anotacoes/caderno/:id/imprimir" element={<NotebookPrint />} />
          <Route path="/anotacoes/:tab?" element={<NotesPage />} />
          <Route path="/tesouro/:tab?" element={<TreasuryPage />} />
          <Route path="/estudos/:tab?/:id?" element={<StudyPage />} />
          <Route path="/oracoes/:tab?" element={<PrayerPage />} />
          <Route path="/item/:id" element={<ItemPage />} />
          <Route path="/triagem" element={<TriagePage />} />
          <Route path="/exame" element={<ExamenPage />} />
          <Route path="/boas-vindas" element={<SetupPage />} />
          <Route path="/ano-liturgico" element={<SeasonsPage />} />
          <Route path="/ano-liturgico/livro/:year" element={<YearBookPage />} />
          <Route path="/lectio" element={<LectioPage />} />
          <Route path="/revisao-semanal" element={<WeeklyReviewPage />} />
          <Route path="/horario" element={<RulePage />} />
          <Route path="/linha-da-vida" element={<TimelinePage />} />
          <Route path="/configuracoes" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        </ErrorBoundary>
      </main>
      {search && <SearchPalette onClose={() => setSearch(false)} />}
      {capturing && <CaptureModal onClose={() => setCapturing(false)} />}
      {help && <ShortcutsPanel onClose={() => setHelp(false)} />}
      <FocusOverlay />
    </div>
  );
}
