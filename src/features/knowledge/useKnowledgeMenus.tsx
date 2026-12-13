import { useNavigate } from "react-router-dom";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  BookOpen,
  FolderInput,
  FolderPlus,
  Layers,
  Library,
  Pencil,
  Plus,
  Shapes,
  Star,
  StickyNote,
  Trash2,
} from "lucide-react";
import { RECORD_TYPES, RecordType, typeDef, UNGROUPED_LABEL } from "../../content/knowledge";
import {
  addToCollection,
  Area,
  AreaGroup,
  createArea,
  createAreaGroup,
  createCollection,
  createRecord,
  deleteArea,
  deleteAreaGroup,
  KnRecord,
  listAreaGroups,
  listAreas,
  listCollections,
  listRecords,
  moveArea,
  moveAreaGroup,
  renameArea,
  reorderArea,
  setAreaGroup,
  setRecordType,
  subtreeIds,
  updateAreaGroup,
} from "../../db/repositories/knowledge";
import { deleteItem, setArchived, updateItem } from "../../db/repositories/items";
import { useQuery } from "../../hooks/useQuery";
import { native } from "../../services/native";
import { useFeedback } from "../../state/feedback";
import { MenuEntry, useMenu } from "../../components/ui/Menu";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Menus do botão direito do Conhecimento: grupos, áreas e registros. Cada tela só liga o
 * `onContextMenu` ao menu certo; o que dá para fazer com cada coisa fica num lugar só.
 */
export function useKnowledgeMenus() {
  const navigate = useNavigate();
  const { fail, prompt, confirm, toast } = useFeedback();
  const [openMenu, menu] = useMenu();
  const { data: areas = [] } = useQuery(listAreas, [], ["knowledge", "categories"]);
  const { data: groups = [] } = useQuery(listAreaGroups, [], ["knowledge", "categories"]);
  const { data: records = [] } = useQuery(() => listRecords(), [], ["knowledge", "items"]);
  const { data: collections = [] } = useQuery(listCollections, [], ["knowledge"]);

  const recordsIn = (ids: string[]) => records.filter((r) => r.categoryId && ids.includes(r.categoryId)).length;
  const groupName = (id: string | null) => groups.find((g) => g.id === id)?.name ?? UNGROUPED_LABEL;

  const newArea = async (group: string | null, parentId: string | null = null) => {
    const parent = areas.find((a) => a.id === parentId);
    const name = await prompt(parent ? `Nova subárea de ${parent.name}` : `Nova área em ${groupName(group)}`, "", "Ex.: Metafísica");
    if (name) await createArea(name, group, parentId).catch(fail);
  };

  const newGroup = async (): Promise<string | null> => {
    const name = await prompt("Novo grupo de áreas", "", "Ex.: Ciências exatas");
    if (!name) return null;
    return createAreaGroup(name).catch((e) => (fail(e), null));
  };

  const newRecord = (type: RecordType, areaId: string | null) =>
    createRecord(type, { areaId }).then((i) => navigate(`/item/${i.id}`), fail);

  const typeEntries = (areaId: string | null): MenuEntry[] =>
    RECORD_TYPES.map((t) => ({ label: t.label, onSelect: () => newRecord(t.key, areaId) }));

  /* ───── Grupo (ou "Outras áreas", com `null`) ───── */
  const groupEntries = (g: AreaGroup | null): MenuEntry[] => {
    const roots = areas.filter((a) => !a.parentId && a.group === (g?.id ?? null));
    const all = subtreeIds(areas, roots.map((a) => a.id));
    const i = g ? groups.findIndex((x) => x.id === g.id) : -1;
    return [
      { label: g ? `Nova área em ${g.name}` : "Nova área", icon: Plus, onSelect: () => newArea(g?.id ?? null) },
      { label: "Novo grupo", icon: FolderPlus, onSelect: () => void newGroup() },
      ...(g
        ? ([
            "sep",
            {
              label: "Renomear grupo",
              icon: Pencil,
              onSelect: async () => {
                const n = await prompt("Renomear grupo", g.name);
                if (n) await updateAreaGroup(g.id, { name: n }).catch(fail);
              },
            },
            {
              label: g.note ? "Mudar a descrição" : "Pôr uma descrição",
              icon: StickyNote,
              onSelect: async () => {
                const n = await prompt(`Descrição de ${g.name}`, g.note, "Ex.: as artes da palavra");
                if (n !== null) await updateAreaGroup(g.id, { note: n }).catch(fail);
              },
            },
            { label: "Subir o grupo", icon: ArrowUp, hidden: i <= 0, onSelect: () => moveAreaGroup(g.id, -1).catch(fail) },
            { label: "Descer o grupo", icon: ArrowDown, hidden: i < 0 || i >= groups.length - 1, onSelect: () => moveAreaGroup(g.id, 1).catch(fail) },
            "sep",
            {
              label: "Excluir o grupo (manter as áreas)",
              icon: Trash2,
              danger: true,
              onSelect: async () => {
                if (
                  await confirm({
                    title: `Excluir o grupo “${g.name}”?`,
                    body: roots.length ? `${plural(roots.length, "área vai", "áreas vão")} para ${UNGROUPED_LABEL}. Nenhum registro é apagado.` : "O grupo está vazio.",
                    confirmLabel: "Excluir grupo",
                    danger: true,
                  })
                )
                  await deleteAreaGroup(g.id).catch(fail);
              },
            },
            {
              label: `Excluir o grupo e ${plural(all.length, "área", "áreas")}`,
              icon: Trash2,
              danger: true,
              hidden: all.length === 0,
              onSelect: async () => {
                const n = recordsIn(all);
                if (
                  await confirm({
                    title: `Excluir “${g.name}” com todas as áreas?`,
                    body: `Saem ${all.map((id) => areas.find((a) => a.id === id)?.name).join(", ")}. ${
                      n ? `${plural(n, "registro fica", "registros ficam")} sem área (não ${n === 1 ? "é apagado" : "são apagados"}).` : "Nenhum registro é apagado."
                    }`,
                    confirmLabel: "Excluir tudo",
                    danger: true,
                  })
                )
                  await deleteAreaGroup(g.id, { withAreas: true }).then(() => toast("Grupo e áreas excluídos.", "ok"), fail);
              },
            },
          ] as MenuEntry[])
        : []),
    ];
  };

  /* ───── Área ───── */
  const areaEntries = (a: Area): MenuEntry[] => {
    const own = subtreeIds(areas, [a.id]);
    const kids = areas.filter((x) => x.parentId === a.id);
    const siblings = areas.filter((x) => x.parentId === a.parentId && (a.parentId !== null || x.group === a.group));
    const i = siblings.findIndex((x) => x.id === a.id);
    const n = recordsIn([a.id]);
    const deep = recordsIn(own);
    return [
      { label: "Novo registro aqui", icon: Plus, children: typeEntries(a.id) },
      { label: "Nova subárea", icon: Layers, onSelect: () => newArea(a.group, a.id) },
      "sep",
      {
        label: "Renomear",
        icon: Pencil,
        onSelect: async () => {
          const name = await prompt("Renomear área", a.name);
          if (name && name !== a.name) await renameArea(a.id, name).catch(fail);
        },
      },
      {
        label: "Mudar de grupo",
        icon: Shapes,
        children: [
          ...groups.map((g) => ({ label: g.name, checked: !a.parentId && a.group === g.id, onSelect: () => setAreaGroup(a.id, g.id).catch(fail) })),
          { label: UNGROUPED_LABEL, checked: !a.parentId && a.group === null, onSelect: () => setAreaGroup(a.id, null).catch(fail) },
          "sep",
          {
            label: "Novo grupo…",
            icon: FolderPlus,
            onSelect: async () => {
              const id = await newGroup();
              if (id) await setAreaGroup(a.id, id).catch(fail);
            },
          },
        ],
      },
      {
        label: "Pôr dentro de outra área",
        icon: FolderInput,
        children: [
          { label: "Nenhuma (primeiro nível)", checked: !a.parentId, onSelect: () => moveArea(a.id, null).catch(fail) },
          "sep",
          ...areas
            .filter((x) => !own.includes(x.id))
            .map((x) => ({ label: x.name, checked: a.parentId === x.id, onSelect: () => moveArea(a.id, x.id).catch(fail) })),
        ],
      },
      { label: "Subir", icon: ArrowUp, hidden: i <= 0, onSelect: () => reorderArea(a.id, -1).catch(fail) },
      { label: "Descer", icon: ArrowDown, hidden: i < 0 || i >= siblings.length - 1, onSelect: () => reorderArea(a.id, 1).catch(fail) },
      "sep",
      {
        label: "Excluir área",
        icon: Trash2,
        danger: true,
        onSelect: async () => {
          if (
            await confirm({
              title: `Excluir “${a.name}”?`,
              body: `${n ? `${plural(n, "registro fica", "registros ficam")} sem área (não ${n === 1 ? "é apagado" : "são apagados"}). ` : "Nenhum registro é apagado. "}${
                kids.length ? `${plural(kids.length, "subárea sobe", "subáreas sobem")} um nível.` : ""
              }`,
              confirmLabel: "Excluir",
              danger: true,
            })
          )
            await deleteArea(a.id).catch(fail);
        },
      },
      {
        label: `Excluir com ${plural(own.length - 1, "subárea", "subáreas")}`,
        icon: Trash2,
        danger: true,
        hidden: kids.length === 0,
        onSelect: async () => {
          if (
            await confirm({
              title: `Excluir “${a.name}” e as subáreas?`,
              body: `Saem ${own.map((id) => areas.find((x) => x.id === id)?.name).join(", ")}. ${
                deep ? `${plural(deep, "registro fica", "registros ficam")} sem área (não ${deep === 1 ? "é apagado" : "são apagados"}).` : "Nenhum registro é apagado."
              }`,
              confirmLabel: "Excluir tudo",
              danger: true,
            })
          )
            await deleteArea(a.id, { withSubareas: true }).catch(fail);
        },
      },
    ];
  };

  /* ───── Registro ───── */
  const recordEntries = (r: KnRecord): MenuEntry[] => [
    { label: "Abrir", icon: BookOpen, onSelect: () => navigate(`/item/${r.id}`) },
    {
      label: "Renomear",
      icon: Pencil,
      onSelect: async () => {
        const t = await prompt(`Renomear ${typeDef(r.type).label.toLowerCase()}`, r.title);
        if (t !== null && t.trim() !== r.title) await updateItem(r.id, { title: t.trim() }).catch(fail);
      },
    },
    {
      label: "Mudar de área",
      icon: FolderInput,
      children: [
        { label: "Sem área", checked: !r.categoryId, onSelect: () => updateItem(r.id, { categoryId: null }).catch(fail) },
        "sep",
        ...areas.map((a) => ({ label: a.name, checked: r.categoryId === a.id, onSelect: () => updateItem(r.id, { categoryId: a.id }).catch(fail) })),
      ],
    },
    {
      label: "Mudar o tipo",
      icon: Shapes,
      children: RECORD_TYPES.map((t) => ({ label: t.label, checked: r.type === t.key, onSelect: () => setRecordType(r.id, t.key).catch(fail) })),
    },
    {
      label: "Pôr numa coleção",
      icon: Library,
      children: [
        ...collections.map((c) => ({
          label: c.name,
          onSelect: () => addToCollection(c.id, r.id).then(() => toast(`Em “${c.name}”.`, "ok"), fail),
        })),
        ...(collections.length ? (["sep"] as MenuEntry[]) : []),
        {
          label: "Nova coleção…",
          icon: Plus,
          onSelect: async () => {
            const name = await prompt("Nova coleção", "", "Ex.: Para a tese");
            if (!name) return;
            const id = await createCollection(name).catch((e) => (fail(e), null));
            if (id) await addToCollection(id, r.id).then(() => toast(`Em “${name}”.`, "ok"), fail);
          },
        },
      ],
    },
    {
      label: r.favorite ? "Tirar dos favoritos" : "Favoritar",
      icon: Star,
      onSelect: () => updateItem(r.id, { favorite: !r.favorite }).catch(fail),
    },
    "sep",
    {
      label: "Arquivar",
      icon: Archive,
      onSelect: () => setArchived(r.id, true).then(() => toast("Arquivado. Fica fora das estantes, mas não é apagado."), fail),
    },
    {
      label: "Excluir definitivamente",
      icon: Trash2,
      danger: true,
      onSelect: async () => {
        if (
          !(await confirm({
            title: "Excluir definitivamente?",
            body: `“${r.title || "Sem título"}” e suas relações serão excluídos. Prefira arquivar se quiser apenas tirar da vista.`,
            confirmLabel: "Excluir",
            danger: true,
          }))
        )
          return;
        try {
          const stored = await deleteItem(r.id);
          if (stored) await native.deleteAttachment(stored).catch(() => {});
          toast("Excluído.");
        } catch (e) {
          fail(e, "Não foi possível excluir");
        }
      },
    },
  ];

  return {
    menu,
    areas,
    groups,
    newArea,
    newGroup,
    groupMenu: (e: React.MouseEvent, g: AreaGroup | null) => openMenu(e, groupEntries(g)),
    areaMenu: (e: React.MouseEvent, a: Area) => openMenu(e, areaEntries(a)),
    recordMenu: (e: React.MouseEvent, r: KnRecord) => openMenu(e, recordEntries(r)),
  };
}
