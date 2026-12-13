import { useState } from "react";
import { Modal } from "../ui/Modal";

const EMOJIS = (
  "❤️‍🔥 🔥 ✝ ☩ ✠ 🕯️ 📜 📖 📚 📕 📗 📘 📙 🗂️ 📁 📄 📝 ✒️ 🖋️ 🪶 " +
  "🏛️ ⚖️ 🗝️ 🔑 ⏳ ⌛ 🕰️ 📅 🗓️ ☀️ 🌙 ⭐ ✨ 🌌 🌊 🌿 🌳 🍂 🪨 ⛰️ " +
  "🧠 💡 🔭 🔬 🧪 🧮 📐 ♾️ ∑ 🎼 🎻 🎹 🎨 🖼️ 🗿 ⚔️ 🛡️ 👁️ 🕊️ 🦉 " +
  "💎 🏺 🪙 📿 🙏 ⛪ 🌹 🍷 🍞 ⚓ 🧭 🗺️ 💻 ⌨️ 🖥️ 🧩 ⚙️ 🔗 📌 ✅"
).split(" ");

interface Props {
  onPick: (icon: string | null) => void;
  onClose: () => void;
}

export function IconPicker({ onPick, onClose }: Props) {
  const [custom, setCustom] = useState("");
  return (
    <Modal title="Ícone" onClose={onClose}>
      <div className="emoji-grid">
        {EMOJIS.map((e) => (
          <button
            key={e}
            onClick={() => {
              onPick(e);
              onClose();
            }}
          >
            {e}
          </button>
        ))}
      </div>
      <div className="toolbar" style={{ marginTop: 14 }}>
        <input
          className="input"
          style={{ width: 200 }}
          placeholder="Ou cole um emoji/símbolo"
          value={custom}
          maxLength={8}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && custom.trim()) {
              onPick(custom.trim());
              onClose();
            }
          }}
        />
        <span className="grow" />
        <button
          className="btn ghost"
          onClick={() => {
            onPick(null);
            onClose();
          }}
        >
          Remover ícone
        </button>
      </div>
    </Modal>
  );
}
