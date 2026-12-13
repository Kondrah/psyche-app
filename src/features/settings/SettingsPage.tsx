import { DigestConfig, DIGEST_DEFAULTS } from "../../lib/digest";
import { getAlgorithm, setAlgorithm } from "../../db/repositories/study";
import { Algorithm } from "../../lib/fsrs";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Bell, Database, Download, Eye, EyeOff, FolderOpen, HardDriveDownload, LockKeyhole, Pencil, RotateCcw, Save, ShieldCheck, Trash2 } from "lucide-react";
import { Modal } from "../../components/ui/Modal";
import { getVersion } from "@tauri-apps/api/app";
import { sendNotification } from "@tauri-apps/plugin-notification";
import { AREAS } from "../../config/areas";
import { ITEM_KINDS } from "../../types/models";
import { createCategory, deleteCategory, listCategories, renameCategory } from "../../db/repositories/categories";
import { CategoryEditor } from "../../components/ui/CategoryEditor";
import { listItems } from "../../db/repositories/items";
import { getSetting, setSetting } from "../../db/repositories/settings";
import { deleteTag, listTags, renameTag, tagsForMany } from "../../db/repositories/tags";
import { useQuery } from "../../hooks/useQuery";
import { createBackup, VerifyResult } from "../../services/backup";
import { buildJsonExport, buildMarkdownFiles } from "../../services/exporter";
import { dataDirInfo, native } from "../../services/native";
import { ensureNotificationPermission } from "../../services/reminders";
import { autostartEnabled, CLOSE_TO_TRAY_KEY, setAutostart, setCloseToTray } from "../../services/background";
import { listAccounts } from "../../db/repositories/finance";
import { useFeedback } from "../../state/feedback";
import { HOME_SECTION_LABEL, usePrefs } from "../../state/prefs";
import { PageFrame } from "../../components/layout/PageFrame";
import { formatSize } from "../item/AttachmentView";
import { ThemeBlocks } from "./ThemeBlocks";

function move<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Índice lateral: só as seções que existem nesta página. */
const SECTIONS: [string, string][] = [
  ["cfg-aparencia", "Aparência"],
  ["cfg-navegacao", "Navegação"],
  ["cfg-inicio", "Início"],
  ["cfg-estudos", "Estudos"],
  ["cfg-notificacoes", "Notificações"],
  ["cfg-tesouro", "Captura e Tesouro"],
  ["cfg-dados", "Dados e backup"],
  ["cfg-tags", "Tags e categorias"],
  ["cfg-sobre", "Sobre"],
];

export function SettingsPage() {
  const { prefs, update } = usePrefs();
  const { fail, toast, confirm, prompt } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const { data: dirs } = useQuery(dataDirInfo, []);
  const { data: backups = [], reload: reloadBackups } = useQuery(() => native.listBackups(), []);
  const { data: tags = [] } = useQuery(listTags, [], ["tags"]);
  const { data: docCategories = [] } = useQuery(() => listCategories("document"), [], ["categories"]);
  const { data: notify = true } = useQuery(() => getSetting("notifications.enabled", true), [], ["settings"]);
  const { data: autoBackup = true } = useQuery(() => getSetting("backup.auto", true), [], ["settings"]);
  const { data: version } = useQuery(() => getVersion(), []);
  const { data: mirror = null, reload: reloadMirror } = useQuery(() => native.backupMirrorInfo(), []);
  const { data: mirrorError = null } = useQuery(() => getSetting<{ at: number; message: string } | null>("backup.mirrorError", null), [], ["settings"]);
  const { data: lastVerify = null, reload: reloadVerify } = useQuery(() => getSetting<VerifyResult | null>("backup.lastVerify", null), [], ["settings"]);
  const { data: closeToTray = true } = useQuery(() => getSetting(CLOSE_TO_TRAY_KEY, true), [], ["settings"]);
  const { data: accounts = [] } = useQuery(() => listAccounts(), [], ["finance"]);
  const { data: captureAccount = null } = useQuery(() => getSetting<string | null>("capture.accountId", null), [], ["settings"]);
  const { data: autostart = false, reload: reloadAutostart } = useQuery(autostartEnabled, []);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const exportMarkdown = () =>
    run("md", async () => {
      const items = [...(await listItems({})), ...(await listItems({ archived: true }))];
      const categories = (await Promise.all(ITEM_KINDS.map((k) => listCategories(k)))).flat();
      const tagMap = await tagsForMany("item", items.map((i) => i.id));
      const files = buildMarkdownFiles(items, categories, tagMap);
      const dest = await native.exportMarkdown(files);
      if (dest) toast(`${files.length} páginas exportadas para ${dest}`, "ok");
    });

  const exportJson = () =>
    run("json", async () => {
      const json = await buildJsonExport();
      const saved = await native.saveTextFile(`psyche-dados-${new Date().toISOString().slice(0, 10)}.json`, json, "JSON", "json");
      if (saved) toast("Exportação completa salva.", "ok");
    });

  const backupNow = () =>
    run("backup", async () => {
      const name = await createBackup("manual");
      reloadBackups();
      reloadVerify();
      toast(`Backup criado: ${name}`, "ok");
    });

  const [crypt, setCrypt] = useState<{ mode: "save"; name: string } | { mode: "restore" } | null>(null);

  const restore = async (name?: string) => {
    const ok = await confirm({
      title: "Restaurar backup?",
      body: "O app será reiniciado e o banco atual será substituído pelo backup escolhido. Antes disso, o banco atual é guardado em backups/pre-restore-*.db, então nada é perdido.",
      confirmLabel: "Restaurar e reiniciar",
      danger: true,
    });
    if (!ok) return;
    await run("restore", async () => {
      if (name) await native.scheduleRestoreFromBackup(name);
      else if (!(await native.scheduleRestoreFromFile())) return;
      await native.restartApp();
    });
  };

  // Busca por nome de opção: esconde os blocos que não contêm o texto (título e descrição) e
  // as seções que ficarem vazias. Trabalha no DOM já renderizado, sem duplicar a estrutura.
  const [filter, setFilter] = useState("");
  const [noMatch, setNoMatch] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = bodyRef.current;
    if (!root) return;
    const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const q = norm(filter.trim());
    let any = false;
    let heading: HTMLElement | null = null;
    let headingHas = false;
    const close = () => heading && (heading.hidden = !!q && !headingHas);
    for (const el of Array.from(root.children) as HTMLElement[]) {
      if (el.classList.contains("section-sub")) {
        close();
        heading = el;
        headingHas = false;
      } else if (el.classList.contains("settings-block") || el.classList.contains("settings-about")) {
        const show = !q || norm(el.textContent ?? "").includes(q) || norm(heading?.textContent ?? "").includes(q);
        el.hidden = !show;
        if (show) (headingHas = true), (any = true);
      }
    }
    close();
    setNoMatch(!!q && !any);
  }, [filter]);

  return (
    <PageFrame crumbs={[{ label: "Configurações" }]}>
      <div className="page">
        <div className="page-body wide">
          <h1 className="page-title" style={{ marginTop: "var(--sp-10)" }}>
            Configurações
          </h1>
          <div className="settings-layout">
          <nav className="settings-toc" aria-label="Seções das configurações">
            <input
              className="input"
              type="search"
              placeholder="Buscar opção…"
              aria-label="Buscar opção nas configurações"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            {SECTIONS.map(([id, label]) => (
              <a key={id} href={`#${id}`} className="settings-toc-link" onClick={(e) => (e.preventDefault(), document.getElementById(id)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }))}>
                {label}
              </a>
            ))}
          </nav>
          <div className="settings-body" ref={bodyRef}>
          {filter && noMatch && <p className="muted">Nenhuma opção com “{filter}”.</p>}

          <div className="section-sub" id="cfg-aparencia">Aparência</div>
          <div className="settings-block">
            <div>
              <h3>Densidade</h3>
              <p>Compacta reduz espaçamentos e capas.</p>
            </div>
            <div className="seg" style={{ width: "fit-content", height: 30 }}>
              <button className={prefs.density === "auto" ? "on" : ""} onClick={() => update({ density: "auto" })} title="Compacta em janelas estreitas, confortável nas largas">
                Automática
              </button>
              <button className={prefs.density === "comfortable" ? "on" : ""} onClick={() => update({ density: "comfortable" })}>
                Confortável
              </button>
              <button className={prefs.density === "compact" ? "on" : ""} onClick={() => update({ density: "compact" })}>
                Compacta
              </button>
            </div>
          </div>
          <ThemeBlocks />
          <div className="settings-block">
            <div>
              <h3>Acento litúrgico</h3>
              <p>A cor de destaque acompanha discretamente a cor do dia: verde, roxo, dourado (branco), vermelho e rosa em Gaudete e Laetare.</p>
            </div>
            <div className="seg" style={{ width: "fit-content", height: 30 }}>
              <button className={!prefs.liturgicalAccent ? "on" : ""} onClick={() => update({ liturgicalAccent: false })}>
                Cor do tema
              </button>
              <button className={prefs.liturgicalAccent ? "on" : ""} onClick={() => update({ liturgicalAccent: true })}>
                Cor do dia
              </button>
            </div>
          </div>
          <div className="settings-block">
            <div>
              <h3>Luz do dia</h3>
              <p>Capas e fundo mudam levemente de calor com a hora: manhã mais fria, noite mais quente.</p>
            </div>
            <div className="seg" style={{ width: "fit-content", height: 30 }}>
              <button className={prefs.daylight ? "on" : ""} onClick={() => update({ daylight: true })}>
                Acompanhar a hora
              </button>
              <button className={!prefs.daylight ? "on" : ""} onClick={() => update({ daylight: false })}>
                Sempre igual
              </button>
            </div>
          </div>
          <div className="settings-block">
            <div>
              <h3>Modo vela</h3>
              <p>Nas páginas do caderno, na Lectio e na leitura contemplativa: menos brilho e texto em sépia claro.</p>
            </div>
            <div className="seg" style={{ width: "fit-content", height: 30 }}>
              {(
                [
                  ["off", "Desligado"],
                  ["night", "À noite (20h–6h)"],
                  ["always", "Sempre"],
                ] as const
              ).map(([k, label]) => (
                <button key={k} className={prefs.candle === k ? "on" : ""} onClick={() => update({ candle: k })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="section-sub" id="cfg-navegacao">Navegação</div>
          <div className="settings-block">
            <div>
              <h3>Navegação</h3>
              <p>Ordem e visibilidade das áreas na barra lateral e no Fórum.</p>
            </div>
            <div className="order-list">
              {prefs.areaOrder.map((key, i) => {
                const a = AREAS.find((x) => x.key === key)!;
                const hidden = prefs.hiddenAreas.includes(key);
                return (
                  <div className="order-row" key={key}>
                    <span className="grow" style={hidden ? { color: "var(--c-text-3)" } : undefined}>
                      {a.label}
                    </span>
                    <button className="icon-btn small" aria-label="Subir" onClick={() => update({ areaOrder: move(prefs.areaOrder, i, -1) })}>
                      <ArrowUp />
                    </button>
                    <button className="icon-btn small" aria-label="Descer" onClick={() => update({ areaOrder: move(prefs.areaOrder, i, 1) })}>
                      <ArrowDown />
                    </button>
                    <button
                      className="icon-btn small"
                      aria-label={hidden ? "Mostrar" : "Ocultar"}
                      title={hidden ? "Mostrar" : "Ocultar"}
                      onClick={() => update({ hiddenAreas: hidden ? prefs.hiddenAreas.filter((k) => k !== key) : [...prefs.hiddenAreas, key] })}
                    >
                      {hidden ? <EyeOff /> : <Eye />}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="section-sub" id="cfg-inicio">Início</div>
          <div className="settings-block">
            <div>
              <h3>Página inicial</h3>
              <p>Reordene ou oculte as seções do Início.</p>
            </div>
            <div>
              <div className="order-list">
                {prefs.homeSections.map((s, i) => (
                  <div className="order-row" key={s.id}>
                    <label className="check grow">
                      <input
                        type="checkbox"
                        checked={s.visible}
                        onChange={(e) => update({ homeSections: prefs.homeSections.map((x) => (x.id === s.id ? { ...x, visible: e.target.checked } : x)) })}
                      />
                      <span style={{ color: s.visible ? "var(--c-text)" : undefined }}>{HOME_SECTION_LABEL[s.id]}</span>
                    </label>
                    <button className="icon-btn small" aria-label="Subir" onClick={() => update({ homeSections: move(prefs.homeSections, i, -1) })}>
                      <ArrowUp />
                    </button>
                    <button className="icon-btn small" aria-label="Descer" onClick={() => update({ homeSections: move(prefs.homeSections, i, 1) })}>
                      <ArrowDown />
                    </button>
                  </div>
                ))}
              </div>
              <div className="field-row" style={{ marginTop: 14 }}>
                <div className="field">
                  <label>Título da grade de áreas</label>
                  <input className="input" defaultValue={prefs.forumTitle} onBlur={(e) => update({ forumTitle: e.target.value || "- O Fórum" })} />
                </div>
                <div className="field" style={{ maxWidth: 140 }}>
                  <label>Ícone da frase</label>
                  <input className="input" defaultValue={prefs.homeQuoteIcon} maxLength={6} onBlur={(e) => update({ homeQuoteIcon: e.target.value })} />
                </div>
              </div>
            </div>
          </div>

          <div className="section-sub" id="cfg-estudos">Estudos</div>
          <SrsAlgorithmBlock />

          <div className="section-sub" id="cfg-notificacoes">Notificações</div>
          <div className="settings-block">
            <div>
              <h3>Lembretes de prazos</h3>
              <p>Notificações nativas do Windows, verificadas a cada 30 s enquanto o app estiver aberto, inclusive escondido na bandeja. Se o teste não mostrar nada, confira se o modo “Não incomodar” do Windows está desligado.</p>
            </div>
            <div className="toolbar">
              <label className="check">
                <input type="checkbox" checked={notify} onChange={(e) => setSetting("notifications.enabled", e.target.checked).catch(fail)} /> Ativar lembretes
              </label>
              <span className="grow" />
              <button
                className="btn small"
                onClick={() =>
                  run("notif", async () => {
                    if (!(await ensureNotificationPermission())) return toast("O Windows não permitiu notificações para o app.", "error");
                    sendNotification({ title: "Psyché", body: "As notificações estão funcionando." });
                  })
                }
              >
                <Bell /> Testar notificação
              </button>
            </div>
          </div>

          <DigestBlock />

          <div className="settings-block">
            <div>
              <h3>Segundo plano</h3>
              <p>
                Com “fechar para a bandeja”, o botão × só esconde a janela: o Psyché fica no ícone perto do relógio do Windows e os lembretes de prazos, da rotina de
                oração e do cronômetro continuam. Para sair de vez, clique com o botão direito no ícone e escolha “Sair”.
              </p>
            </div>
            <div className="toolbar" style={{ flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
              <label className="check">
                <input type="checkbox" checked={closeToTray} onChange={(e) => setCloseToTray(e.target.checked).catch(fail)} /> Fechar para a bandeja
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={autostart}
                  onChange={(e) =>
                    setAutostart(e.target.checked)
                      .then(() => (reloadAutostart(), toast(e.target.checked ? "O Psyché vai abrir na bandeja quando o Windows iniciar." : "Inicialização automática desligada.", "ok")))
                      .catch(fail)
                  }
                />{" "}
                Iniciar com o Windows (abre na bandeja)
              </label>
            </div>
          </div>

          <div className="section-sub" id="cfg-tesouro">Captura e Tesouro</div>
          <div className="settings-block">
            <div>
              <h3>Captura rápida</h3>
              <p>
                <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Espaço</kbd> abre a captura de qualquer lugar do Windows (com o app aberto ou na bandeja). Gastos capturados
                (ex.: <i>café 12,50</i>) entram nesta conta.
              </p>
            </div>
            <div className="toolbar">
              <select className="select" style={{ width: "auto" }} value={captureAccount ?? ""} onChange={(e) => setSetting("capture.accountId", e.target.value || null).catch(fail)}>
                <option value="">{accounts[0] ? `Primeira conta (${accounts[0].name})` : "Nenhuma conta criada no Tesouro"}</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="section-sub" id="cfg-dados">Dados e backup</div>
          <div className="settings-block">
            <div>
              <h3>Onde ficam seus dados</h3>
              <p>Tudo é local. O banco SQLite guarda o conteúdo; arquivos importados e capas ficam em subpastas.</p>
            </div>
            <div>
              {dirs && (
                <>
                  <div className="field">
                    <label>Banco de dados</label>
                    <div className="path">{dirs.dbPath}</div>
                  </div>
                  <div className="field">
                    <label>Arquivos importados · capas · backups</label>
                    <div className="path">
                      {dirs.filesDir}
                      <br />
                      {dirs.coversDir}
                      <br />
                      {dirs.backupsDir}
                    </div>
                  </div>
                </>
              )}
              <button className="btn small" onClick={() => native.openDataDir().catch(fail)}>
                <FolderOpen /> Abrir pasta de dados
              </button>
            </div>
          </div>
          <div className="settings-block">
            <div>
              <h3>Backup</h3>
              <p>Um backup automático é feito ao abrir o app (no máximo um por dia). Ficam os 7 mais recentes, um por semana das últimas 4 semanas e um por mês dos últimos 12 meses. Cada backup também atualiza a cópia dos arquivos importados e das capas; ao restaurar, os arquivos que faltarem são devolvidos. Antes de atualizar o banco para uma versão nova do app, um backup <span className="mono">pre-migration-*</span> é feito e nunca é apagado automaticamente.</p>
            </div>
            <div>
              <div className="toolbar" style={{ marginBottom: 10 }}>
                <button className="btn small primary" disabled={busy === "backup"} onClick={backupNow}>
                  <HardDriveDownload /> Fazer backup agora
                </button>
                <button className="btn small" disabled={busy === "restore"} onClick={() => restore()}>
                  <RotateCcw /> Restaurar de arquivo…
                </button>
                <button className="btn small" disabled={busy === "restore"} onClick={() => setCrypt({ mode: "restore" })} title="Restaurar um backup .psyche-enc com a senha">
                  <LockKeyhole /> Restaurar criptografado…
                </button>
                <span className="grow" />
                <label className="check">
                  <input type="checkbox" checked={autoBackup} onChange={(e) => setSetting("backup.auto", e.target.checked).catch(fail)} /> Backup automático
                </label>
              </div>
              <div className="toolbar" style={{ margin: "0 0 10px", flexWrap: "wrap" }}>
                <span className="muted small">
                  Segundo local: {mirror ? <span className="code">{mirror}</span> : "nenhum (os backups ficam só neste disco)"}
                </span>
                <span className="grow" />
                <button className="btn small" onClick={() => native.chooseBackupMirror().then((p) => (reloadMirror(), p && toast("Os próximos backups também serão copiados para lá.", "ok")), fail)}>
                  <FolderOpen /> {mirror ? "Trocar pasta" : "Escolher pasta (pendrive, outro disco, OneDrive…)"}
                </button>
                {mirror && (
                  <button className="btn small ghost" onClick={() => native.clearBackupMirror().then(reloadMirror, fail)}>
                    Parar de copiar
                  </button>
                )}
              </div>
              {mirror && mirrorError && <p className="warn-text">Última cópia para o segundo local falhou: {mirrorError.message}</p>}
              {lastVerify && (
                <p className={lastVerify.ok ? "muted small" : "warn-text"} style={{ marginBottom: 8 }}>
                  Último teste de restauração ({new Date(lastVerify.at).toLocaleString("pt-BR")}, {lastVerify.name}): {lastVerify.message}.
                </p>
              )}
              <div className="order-list">
                {backups.length === 0 && <div className="faint" style={{ fontSize: 12.5 }}>Nenhum backup ainda.</div>}
                {backups.map((b) => (
                  <div className="order-row" key={b.name}>
                    <Database />
                    <span className="grow mono" style={{ fontSize: 12.5 }}>
                      {b.name}
                    </span>
                    <span className="faint" style={{ fontSize: 12 }}>
                      {new Date(b.modifiedMs).toLocaleString("pt-BR")} · {formatSize(b.size)}
                    </span>
                    <button className="icon-btn small" title="Salvar uma cópia em outro lugar" onClick={() => native.saveBackupCopy(b.name).then((p) => p && toast("Cópia salva.", "ok")).catch(fail)}>
                      <Save />
                    </button>
                    <button className="icon-btn small" title="Salvar uma cópia criptografada com senha" onClick={() => setCrypt({ mode: "save", name: b.name })}>
                      <LockKeyhole />
                    </button>
                    <button
                      className="icon-btn small"
                      title="Testar este backup (abre só para leitura e confere a integridade)"
                      onClick={() =>
                        native
                          .verifyBackup(b.name)
                          .then((c) => toast(c.ok ? `Íntegro: ${Object.entries(c.counts).filter(([, n]) => n >= 0).map(([t, n]) => `${n} ${t}`).slice(0, 3).join(", ")}…` : `Problema: ${c.quickCheck}`, c.ok ? "ok" : "error"))
                          .catch(fail)
                      }
                    >
                      <ShieldCheck />
                    </button>
                    <button className="icon-btn small" title="Restaurar este backup" onClick={() => restore(b.name)}>
                      <RotateCcw />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="settings-block">
            <div>
              <h3>Exportar</h3>
              <p>Markdown: uma pasta por área, com metadados e links internos convertidos. JSON: todos os dados estruturados.</p>
            </div>
            <div className="toolbar">
              <button className="btn small" disabled={busy === "md"} onClick={exportMarkdown}>
                <Download /> Exportar páginas (Markdown)
              </button>
              <button className="btn small" disabled={busy === "json"} onClick={exportJson}>
                <Download /> Exportar tudo (JSON)
              </button>
            </div>
          </div>

          <div className="section-sub" id="cfg-tags">Tags e categorias</div>
          <div className="settings-block">
            <div>
              <h3>Categorias de documentos</h3>
              <p>Excluir uma categoria não apaga os documentos: eles ficam sem categoria.</p>
            </div>
            <CategoryEditor
              items={docCategories}
              deleteNote="Os documentos não são apagados: ficam sem categoria."
              onCreate={(name) => createCategory("document", name)}
              onRename={renameCategory}
              onDelete={deleteCategory}
            />
          </div>
          <div className="settings-block">
            <div>
              <h3>Gerenciar tags</h3>
              <p>Renomear atualiza todos os itens; excluir remove a tag (os itens permanecem).</p>
            </div>
            <div className="order-list">
              {tags.length === 0 && <div className="faint" style={{ fontSize: 12.5 }}>Nenhuma tag criada.</div>}
              {tags.map((t) => (
                <div className="order-row" key={t.id}>
                  <span className="tag">{t.name}</span>
                  <span className="grow faint" style={{ fontSize: 12 }}>
                    {t.count} {t.count === 1 ? "uso" : "usos"}
                  </span>
                  <button
                    className="icon-btn small"
                    aria-label="Renomear tag"
                    onClick={async () => {
                      const n = await prompt("Renomear tag", t.name);
                      if (n) await renameTag(t.id, n).catch(fail);
                    }}
                  >
                    <Pencil />
                  </button>
                  <button
                    className="icon-btn small"
                    aria-label="Excluir tag"
                    onClick={async () => {
                      if (await confirm({ title: `Excluir a tag “${t.name}”?`, body: "Ela será removida de todos os itens.", confirmLabel: "Excluir", danger: true }))
                        await deleteTag(t.id).catch(fail);
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="section-sub" id="cfg-sobre">Sobre</div>
          <p className="muted settings-about">
            Psyché {version ?? ""} — segundo cérebro local. Capas: gravuras de Gustave Doré e Giovanni Battista Piranesi (domínio público, via Wikimedia Commons).
          </p>
          </div>
          </div>
        </div>
      </div>
      {crypt && (
        <PasswordDialog
          mode={crypt.mode}
          onClose={() => setCrypt(null)}
          onSubmit={async (password) => {
            if (crypt.mode === "save") {
              const path = await native.saveEncryptedBackup(crypt.name, password);
              if (path) toast("Backup criptografado salvo.", "ok");
              setCrypt(null);
            } else {
              if (!(await native.scheduleRestoreFromEncrypted(password))) return;
              setCrypt(null);
              await native.restartApp();
            }
          }}
        />
      )}
    </PageFrame>
  );
}

/** Algoritmo da revisão espaçada: SM-2 (padrão) ou FSRS. Trocar reprocessa o histórico. */
function SrsAlgorithmBlock() {
  const { fail, toast, confirm } = useFeedback();
  const { data: alg, reload } = useQuery(getAlgorithm, [], ["settings"]);
  const [busy, setBusy] = useState(false);
  const pick = async (next: Algorithm) => {
    if (next === alg || busy) return;
    const ok = await confirm({
      title: next === "fsrs" ? "Usar o FSRS?" : "Voltar ao SM-2?",
      body: "O histórico de revisões de todos os cartões é refeito com o algoritmo escolhido e as próximas datas mudam. Nenhuma revisão é perdida, e dá para voltar a qualquer momento.",
      confirmLabel: "Trocar e reprocessar",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const n = await setAlgorithm(next);
      reload();
      toast(`${n} ${n === 1 ? "cartão reprocessado" : "cartões reprocessados"} com o ${next === "fsrs" ? "FSRS" : "SM-2"}.`, "ok");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="settings-block">
      <div>
        <h3>Revisão espaçada</h3>
        <p>SM-2 simplificado (padrão) ou FSRS, um algoritmo mais recente que estima a estabilidade da memória de cada cartão. Os dois usam as mesmas respostas.</p>
      </div>
      <div className="seg" style={{ width: "fit-content", height: 30 }}>
        <button className={alg !== "fsrs" ? "on" : ""} disabled={busy} onClick={() => pick("sm2")}>
          SM-2
        </button>
        <button className={alg === "fsrs" ? "on" : ""} disabled={busy} onClick={() => pick("fsrs")}>
          FSRS
        </button>
      </div>
    </div>
  );
}

/** Senha de um backup criptografado. Nunca é guardada: vai ao Rust e some ao fim da chamada. */
function PasswordDialog({ mode, onClose, onSubmit }: { mode: "save" | "restore"; onClose: () => void; onSubmit: (password: string) => Promise<void> }) {
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = mode === "save";
  const ok = save ? pw.length >= 8 && pw === again : pw.length > 0;
  const submit = async () => {
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(pw);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={save ? "Backup criptografado" : "Restaurar backup criptografado"}
      onClose={onClose}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className={`btn ${save ? "primary" : "danger"}`} disabled={!ok || busy} onClick={submit}>
            {save ? "Criptografar e salvar…" : "Escolher arquivo e restaurar"}
          </button>
        </>
      }
    >
      <p className="callout-soft">
        {save
          ? "A senha não é guardada em lugar nenhum. Sem ela não há como recuperar este backup: nem o app, nem ninguém consegue abri-lo. A cópia cifrada leva só o banco: os arquivos importados em Documentos não vão junto."
          : "O app será reiniciado e o banco atual será guardado em backups/pre-restore-*.db antes da troca."}
      </p>
      <div className="field">
        <label>Senha{save ? " (mínimo de 8 caracteres)" : ""}</label>
        <input className="input" type="password" autoFocus autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
      </div>
      {save && (
        <div className="field">
          <label>Repita a senha</label>
          <input className="input" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
          {again && pw !== again && <p className="small" style={{ color: "var(--c-danger-text)" }}>As senhas não conferem.</p>}
        </div>
      )}
      {busy && <p className="muted small">Derivando a chave (Argon2id)… isso leva alguns segundos de propósito.</p>}
      {error && <p className="small" style={{ color: "var(--c-danger-text)" }}>{error}</p>}
    </Modal>
  );
}

/** Resumo da manhã e convite da noite (notificações do Windows, uma vez por dia cada). */
function DigestBlock() {
  const { fail } = useFeedback();
  const { data: morning = DIGEST_DEFAULTS.morning } = useQuery(
    async () => ({ ...DIGEST_DEFAULTS.morning, ...(await getSetting<Partial<DigestConfig>>("notifications.morning", {})) }),
    [],
    ["settings"],
  );
  const { data: evening = DIGEST_DEFAULTS.evening } = useQuery(
    async () => ({ ...DIGEST_DEFAULTS.evening, ...(await getSetting<Partial<DigestConfig>>("notifications.evening", {})) }),
    [],
    ["settings"],
  );
  const row = (key: "notifications.morning" | "notifications.evening", cfg: DigestConfig, label: string) => (
    <div className="toolbar">
      <label className="check">
        <input type="checkbox" checked={cfg.enabled} onChange={(e) => setSetting(key, { ...cfg, enabled: e.target.checked }).catch(fail)} /> {label}
      </label>
      <input
        className="input"
        type="time"
        style={{ width: 110 }}
        value={cfg.time}
        aria-label={`Horário: ${label}`}
        onChange={(e) => e.target.value && setSetting(key, { ...cfg, time: e.target.value }).catch(fail)}
      />
    </div>
  );
  return (
    <div className="settings-block">
      <div>
        <h3>Resumo do dia</h3>
        <p>De manhã, uma notificação com o que a folha do dia traz (tarefas, atrasos, primeiro compromisso, orações e revisões). À noite, um convite para o exame do dia. Uma vez por dia cada; se o app abrir depois do horário, o aviso vem na abertura.</p>
      </div>
      <div style={{ display: "grid", gap: 6 }}>
        {row("notifications.morning", morning, "Resumo da manhã")}
        {row("notifications.evening", evening, "Convite da noite")}
      </div>
    </div>
  );
}
