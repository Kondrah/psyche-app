import { useEffect, useRef, useState } from "react";
import { Check, RotateCcw, Save, Trash2 } from "lucide-react";
import { COLOR_KEYS, COLOR_LABEL, ColorKey, CORNERS, CornerKey, FontKey, FONTS, PRESETS, resolveTheme, sameTheme, ThemePreset } from "../../lib/theme";
import { newId } from "../../lib/util";
import { useFeedback } from "../../state/feedback";
import { usePrefs } from "../../state/prefs";

/** Amostra de um tema: a barra, o fundo, uma linha de texto e o destaque. */
function ThemeCard({ t, on, onPick, onDelete }: { t: ThemePreset; on: boolean; onPick: () => void; onDelete?: () => void }) {
  const { used } = resolveTheme(t.theme, t.colors);
  return (
    <div className={`theme-card ${on ? "on" : ""}`}>
      <button className="theme-pick" aria-pressed={on} aria-label={`Tema ${t.name}`} onClick={onPick}>
        <span className="theme-sample" style={{ background: used.bg }} aria-hidden>
          <span className="theme-side" style={{ background: used.sidebar }} />
          <span className="theme-lines">
            <span style={{ background: used.accent, width: "55%" }} />
            <span style={{ background: used.text, width: "80%" }} />
            <span style={{ background: used.text, width: "62%", opacity: 0.6 }} />
          </span>
        </span>
        <span className="theme-name">
          {t.name} {on && <Check size={12} aria-hidden />}
        </span>
      </button>
      {onDelete && (
        <button className="icon-btn small theme-del" aria-label={`Excluir o tema ${t.name}`} onClick={onDelete}>
          <Trash2 />
        </button>
      )}
    </div>
  );
}

/** Seletor de uma cor. Mostra na hora e grava com uma pequena espera (arrastar gera muitos eventos). */
function ColorField({ k, value, used, custom, onChange, onReset }: { k: ColorKey; value: string; used: string; custom: boolean; onChange: (hex: string) => void; onReset: () => void }) {
  const [draft, setDraft] = useState(value);
  const timer = useRef<number | undefined>(undefined);
  const commit = useRef(onChange);
  commit.current = onChange;
  useEffect(() => setDraft(value), [value]);
  const set = (hex: string) => {
    setDraft(hex);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => commit.current(hex), 120);
  };
  return (
    <div className="color-field">
      <input id={`color-${k}`} type="color" value={draft} onChange={(e) => set(e.target.value)} />
      <label htmlFor={`color-${k}`}>
        {COLOR_LABEL[k]}
        <span className="mono">{draft}</span>
        {custom && used !== value && <span className="color-adjusted">exibida como {used}, para continuar legível</span>}
      </label>
      {custom && (
        <button
          className="icon-btn small"
          title="Voltar à cor do tema"
          aria-label={`Voltar ${COLOR_LABEL[k]} à cor do tema`}
          onClick={() => {
            window.clearTimeout(timer.current);
            onReset();
          }}
        >
          <RotateCcw />
        </button>
      )}
    </div>
  );
}

/** Aparência: temas prontos, temas do usuário, cores uma a uma, letra e cantos. */
export function ThemeBlocks() {
  const { prefs, update } = usePrefs();
  const { prompt, confirm, toast } = useFeedback();
  const current = { theme: prefs.theme, colors: prefs.colors };
  const { used } = resolveTheme(prefs.theme, prefs.colors);
  const custom = Object.keys(prefs.colors).length > 0;
  const known = [...PRESETS, ...prefs.savedThemes].some((t) => sameTheme(t, current));
  const pick = (t: ThemePreset) => update({ theme: t.theme, colors: { ...t.colors } });

  const setColor = (k: ColorKey, hex: string) => update({ colors: { ...prefs.colors, [k]: hex } });
  const resetColor = (k: ColorKey) => {
    const next = { ...prefs.colors };
    delete next[k];
    update({ colors: next });
  };
  const saveTheme = async () => {
    const name = await prompt("Nome do tema", "", "Ex.: Meu azul");
    if (!name) return;
    update({ savedThemes: [...prefs.savedThemes, { id: newId(), name: name.slice(0, 40), theme: prefs.theme, colors: { ...prefs.colors } }] });
    toast("Tema salvo.", "ok");
  };
  const removeTheme = async (t: ThemePreset) => {
    if (await confirm({ title: "Excluir tema?", body: `“${t.name}” sai da lista. As cores em uso não mudam.`, confirmLabel: "Excluir", danger: true }))
      update({ savedThemes: prefs.savedThemes.filter((x) => x.id !== t.id) });
  };

  return (
    <>
      <div className="settings-block">
        <div>
          <h3>Tema</h3>
          <p>Escolha um tema pronto como ponto de partida. Carvão é o padrão; Pergaminho, Neve, Sálvia e Rosa antigo são claros.</p>
        </div>
        <div>
          <div className="theme-grid">
            {PRESETS.map((t) => (
              <ThemeCard key={t.id} t={t} on={sameTheme(t, current)} onPick={() => pick(t)} />
            ))}
            {prefs.savedThemes.map((t) => (
              <ThemeCard key={t.id} t={t} on={sameTheme(t, current)} onPick={() => pick(t)} onDelete={() => removeTheme(t)} />
            ))}
          </div>
        </div>
      </div>
      <div className="settings-block">
        <div>
          <h3>Cores</h3>
          <p>Mude cor por cor; o app acompanha na hora. Superfícies, linhas e textos secundários são calculados a partir destas cores, sempre com leitura garantida.</p>
        </div>
        <div>
          <div className="color-grid">
            {COLOR_KEYS.map((k) => (
              <ColorField
                key={k}
                k={k}
                value={prefs.colors[k] ?? used[k]}
                used={used[k]}
                custom={!!prefs.colors[k]}
                onChange={(hex) => setColor(k, hex)}
                onReset={() => resetColor(k)}
              />
            ))}
          </div>
          <div className="toolbar" style={{ marginTop: 12 }}>
            <button className="btn small" disabled={known} onClick={saveTheme} title={known ? "Estas cores já são um tema da lista" : undefined}>
              <Save /> Salvar como tema
            </button>
            <button className="btn ghost small" disabled={!custom && prefs.theme === "dark"} onClick={() => update({ theme: "dark", colors: {} })}>
              <RotateCcw /> Voltar ao padrão
            </button>
          </div>
        </div>
      </div>
      <div className="settings-block">
        <div>
          <h3>Letra e cantos</h3>
          <p>A letra da interface (títulos e leituras continuam serifados) e o arredondamento de botões, campos e cartões.</p>
        </div>
        <div className="toolbar" style={{ flexWrap: "wrap", gap: 10 }}>
          <div className="seg" role="group" aria-label="Letra da interface" style={{ width: "fit-content", height: 30 }}>
            {(Object.keys(FONTS) as FontKey[]).map((k) => (
              <button key={k} className={prefs.font === k ? "on" : ""} aria-pressed={prefs.font === k} style={FONTS[k].css ? { fontFamily: FONTS[k].css } : undefined} onClick={() => update({ font: k })}>
                {FONTS[k].label}
              </button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Cantos" style={{ width: "fit-content", height: 30 }}>
            {(Object.keys(CORNERS) as CornerKey[]).map((k) => (
              <button key={k} className={prefs.corners === k ? "on" : ""} aria-pressed={prefs.corners === k} onClick={() => update({ corners: k })}>
                {CORNERS[k].label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
