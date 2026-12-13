import { Link } from "react-router-dom";
import { Star } from "lucide-react";
import { TREASURE_TYPE_LABEL } from "../../config/areas";
import { getAttachment } from "../../db/repositories/attachments";
import { useQuery } from "../../hooks/useQuery";
import { excerpt } from "../../lib/text";
import { fileUrl } from "../../services/native";
import { Item, Tag } from "../../types/models";
import { previewKind } from "../item/AttachmentView";

/** Grade em colunas (alvenaria) que valoriza imagens e citações do Tesouro. */
export function TreasureGrid({ items, tags }: { items: Item[]; tags: Map<string, Tag[]> }) {
  return (
    <div className="treasure-grid">
      {items.map((item) => (
        <TreasureCard key={item.id} item={item} tags={tags.get(item.id) ?? []} />
      ))}
    </div>
  );
}

function TreasureCard({ item, tags }: { item: Item; tags: Tag[] }) {
  const { data: att } = useQuery(() => (item.attachmentId ? getAttachment(item.attachmentId) : Promise.resolve(null)), [item.attachmentId]);
  const image = att && previewKind(att.extension) === "image" ? fileUrl(att.storedPath) : null;
  const type = item.subtype ?? "text";
  const body = excerpt(item.content, 320);

  return (
    <Link to={`/item/${item.id}`} className="treasure-card">
      {image && <img src={image} alt="" loading="lazy" />}
      <div className="tc-body">
        <div className="tc-type">
          {TREASURE_TYPE_LABEL[type] ?? type}
          {item.favorite && <Star size={11} fill="currentColor" style={{ color: "var(--c-accent)" }} />}
        </div>
        {type === "quote" && body ? (
          <>
            <div className="tc-quote">{body}</div>
            {item.title && <div className="tc-desc">— {item.title}</div>}
          </>
        ) : (
          <>
            <div className="tc-title">{item.title || "Sem título"}</div>
            {(item.description || body) && <div className="tc-desc">{item.description || body}</div>}
          </>
        )}
        {item.url && <div className="tc-url">{item.url.replace(/^https?:\/\//, "")}</div>}
        {tags.length > 0 && (
          <div className="tags" style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 8 }}>
            {tags.map((t) => (
              <span key={t.id} className="tag">
                {t.name}
              </span>
            ))}
          </div>
        )}
      </div>
    </Link>
  );
}
