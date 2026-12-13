/**
 * Migrações versionadas do esquema.
 *
 * Regras:
 * - Nunca edite uma migração já publicada; crie uma nova versão.
 * - Cada migração roda numa transação junto com o seu registro (ver migrate.ts, comando db_tx):
 *   ou entra inteira, ou o banco fica como estava.
 */
export interface Migration {
  version: number;
  name: string;
  statements: string[];
}

/** Subconsulta com os nomes das tags de uma entidade (expressões SQL para tipo e id). */
const tagsOf = (typeExpr: string, idExpr: string) =>
  `(SELECT COALESCE(group_concat(t.name, ' '), '') FROM entity_tags et JOIN tags t ON t.id = et.tag_id
     WHERE et.entity_type = ${typeExpr} AND et.entity_id = ${idExpr})`;

/** Gatilhos que mantêm o índice de busca e limpam tags/relações ao excluir. */
function entityTriggers(table: string, type: string, title: string, body: string): string[] {
  const insert = (alias: string) => `INSERT INTO search_index (entity_type, entity_id, title, body, tags)
      VALUES ('${type}', ${alias}.id, ${title.replaceAll("$", alias)}, ${body.replaceAll("$", alias)}, ${tagsOf(`'${type}'`, `${alias}.id`)});`;
  return [
    `CREATE TRIGGER IF NOT EXISTS ${table}_ai AFTER INSERT ON ${table} BEGIN ${insert("NEW")} END`,
    `CREATE TRIGGER IF NOT EXISTS ${table}_au AFTER UPDATE ON ${table} BEGIN
       DELETE FROM search_index WHERE entity_type = '${type}' AND entity_id = OLD.id;
       ${insert("NEW")}
     END`,
    `CREATE TRIGGER IF NOT EXISTS ${table}_ad AFTER DELETE ON ${table} BEGIN
       DELETE FROM search_index WHERE entity_type = '${type}' AND entity_id = OLD.id;
       DELETE FROM entity_tags WHERE entity_type = '${type}' AND entity_id = OLD.id;
       DELETE FROM relations WHERE (a_type = '${type}' AND a_id = OLD.id) OR (b_type = '${type}' AND b_id = OLD.id);
     END`,
  ];
}

const refreshTags = (alias: string) => `UPDATE search_index SET tags = ${tagsOf(`${alias}.entity_type`, `${alias}.entity_id`)}
  WHERE entity_type = ${alias}.entity_type AND entity_id = ${alias}.entity_id;`;

/** Coloca a página NEW no fim do seu caderno (usado pelos gatilhos das Anotações). */
const placeAtEnd = `UPDATE nb_pages SET position = (
    SELECT COALESCE(MAX(p.position), 0) + 1 FROM nb_pages p JOIN items i ON i.id = p.item_id
    WHERE i.kind = 'note' AND i.category_id IS NEW.category_id AND i.id <> NEW.id)
  WHERE item_id = NEW.id;`;

/* ───────────── v26: índice de busca sem varredura ─────────────
 *
 * As colunas entity_type/entity_id do FTS5 são UNINDEXED: apagar a linha de uma entidade por elas
 * percorria o índice inteiro a cada gravação (o autosave grava a cada 700 ms). `search_map` guarda
 * o rowid de cada entidade no índice; os gatilhos apagam e atualizam por rowid. Os gatilhos de
 * atualização também passam a disparar só quando muda uma coluna que entra na busca.
 */
interface Indexed {
  table: string;
  type: string;
  title: string;
  body: string;
  /** Colunas cuja mudança exige reindexar. */
  cols: string[];
}

const INDEXED: Indexed[] = [
  { table: "items", type: "item", title: "$.title", body: "$.content || ' ' || $.description || ' ' || COALESCE($.url, '')", cols: ["title", "content", "description", "url"] },
  { table: "tasks", type: "task", title: "$.title", body: "$.notes", cols: ["title", "notes"] },
  { table: "deadlines", type: "deadline", title: "$.title", body: "$.description", cols: ["title", "description"] },
  { table: "fin_transactions", type: "transaction", title: "$.description", body: "$.notes || ' ' || COALESCE($.payment_method, '')", cols: ["description", "notes", "payment_method"] },
  { table: "study_subjects", type: "subject", title: "$.name", body: "$.description || ' ' || $.objectives || ' ' || $.bibliography", cols: ["name", "description", "objectives", "bibliography"] },
  { table: "projects", type: "project", title: "$.title", body: "$.outcome", cols: ["title", "outcome"] },
];

const mapRid = (type: string, id: string) => `(SELECT rid FROM search_map WHERE entity_type = ${type} AND entity_id = ${id})`;
const unindex = (type: string, id: string) =>
  `DELETE FROM search_index WHERE rowid = ${mapRid(type, id)};
   DELETE FROM search_map WHERE entity_type = ${type} AND entity_id = ${id};`;
const index = (type: string, id: string, title: string, body: string, tags: string) =>
  `INSERT INTO search_index (entity_type, entity_id, title, body, tags) VALUES (${type}, ${id}, ${title}, ${body}, ${tags});
   INSERT OR REPLACE INTO search_map (entity_type, entity_id, rid) VALUES (${type}, ${id}, last_insert_rowid());`;
const kmetaBody = (alias: string) => `(SELECT COALESCE(group_concat(value, ' '), '') FROM json_each(${alias}.fields))`;

function searchMapMigration(): string[] {
  const out: string[] = [
    `CREATE TABLE IF NOT EXISTS search_map (
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      rid INTEGER NOT NULL,
      PRIMARY KEY (entity_type, entity_id)
    ) WITHOUT ROWID`,
  ];
  const drop = (name: string) => out.push(`DROP TRIGGER IF EXISTS ${name}`);
  for (const e of INDEXED) {
    const t = `'${e.type}'`;
    const ins = (a: string) => index(t, `${a}.id`, e.title.replaceAll("$", a), e.body.replaceAll("$", a), tagsOf(t, `${a}.id`));
    for (const suffix of ["ai", "au", "ad"]) drop(`${e.table}_${suffix}`);
    out.push(
      `CREATE TRIGGER ${e.table}_ai AFTER INSERT ON ${e.table} BEGIN ${ins("NEW")} END`,
      `CREATE TRIGGER ${e.table}_au AFTER UPDATE OF ${e.cols.join(", ")} ON ${e.table} BEGIN
         ${unindex(t, "OLD.id")}
         ${ins("NEW")}
       END`,
      `CREATE TRIGGER ${e.table}_ad AFTER DELETE ON ${e.table} BEGIN
         ${unindex(t, "OLD.id")}
         DELETE FROM entity_tags WHERE entity_type = ${t} AND entity_id = OLD.id;
         DELETE FROM relations WHERE (a_type = ${t} AND a_id = OLD.id) OR (b_type = ${t} AND b_id = OLD.id);
       END`,
    );
  }
  // Tags: atualizam só a linha da entidade, por rowid.
  const retag = (a: string) => `UPDATE search_index SET tags = ${tagsOf(`${a}.entity_type`, `${a}.entity_id`)}
     WHERE rowid = ${mapRid(`${a}.entity_type`, `${a}.entity_id`)};`;
  for (const n of ["entity_tags_ai", "entity_tags_ad", "tags_au"]) drop(n);
  out.push(
    `CREATE TRIGGER entity_tags_ai AFTER INSERT ON entity_tags BEGIN ${retag("NEW")} END`,
    `CREATE TRIGGER entity_tags_ad AFTER DELETE ON entity_tags BEGIN ${retag("OLD")} END`,
    `CREATE TRIGGER tags_au AFTER UPDATE OF name ON tags BEGIN
       UPDATE search_index SET tags = (
         SELECT COALESCE(group_concat(t.name, ' '), '') FROM entity_tags et JOIN tags t ON t.id = et.tag_id
         WHERE et.entity_type = search_index.entity_type AND et.entity_id = search_index.entity_id)
       WHERE rowid IN (
         SELECT m.rid FROM search_map m JOIN entity_tags et ON et.entity_type = m.entity_type AND et.entity_id = m.entity_id
         WHERE et.tag_id = NEW.id);
     END`,
  );
  // Linhas derivadas: texto extraído de arquivos e campos dos registros do Conhecimento.
  for (const n of ["doc_text_ai", "doc_text_au", "doc_text_ad", "items_ad_doctext", "kn_meta_ai", "kn_meta_au", "kn_meta_ad", "items_ad_kmeta"]) drop(n);
  out.push(
    `CREATE TRIGGER doc_text_ai AFTER INSERT ON doc_text BEGIN ${index("'doctext'", "NEW.item_id", "''", "NEW.text", "''")} END`,
    `CREATE TRIGGER doc_text_au AFTER UPDATE ON doc_text BEGIN
       ${unindex("'doctext'", "OLD.item_id")}
       ${index("'doctext'", "NEW.item_id", "''", "NEW.text", "''")}
     END`,
    `CREATE TRIGGER doc_text_ad AFTER DELETE ON doc_text BEGIN ${unindex("'doctext'", "OLD.item_id")} END`,
    `CREATE TRIGGER items_ad_doctext AFTER DELETE ON items BEGIN
       DELETE FROM doc_text WHERE item_id = OLD.id;
       ${unindex("'doctext'", "OLD.id")}
     END`,
    `CREATE TRIGGER kn_meta_ai AFTER INSERT ON kn_meta BEGIN ${index("'kmeta'", "NEW.item_id", "''", kmetaBody("NEW"), "''")} END`,
    `CREATE TRIGGER kn_meta_au AFTER UPDATE OF fields ON kn_meta BEGIN
       ${unindex("'kmeta'", "OLD.item_id")}
       ${index("'kmeta'", "NEW.item_id", "''", kmetaBody("NEW"), "''")}
     END`,
    `CREATE TRIGGER kn_meta_ad AFTER DELETE ON kn_meta BEGIN ${unindex("'kmeta'", "OLD.item_id")} END`,
    `CREATE TRIGGER items_ad_kmeta AFTER DELETE ON items BEGIN
       DELETE FROM kn_meta WHERE item_id = OLD.id;
       ${unindex("'kmeta'", "OLD.id")}
     END`,
  );
  // Reconstrói o índice a partir das tabelas (é derivado: nada do usuário mora só nele).
  out.push("DELETE FROM search_map", "DELETE FROM search_index");
  for (const e of INDEXED) {
    out.push(
      `INSERT INTO search_index (entity_type, entity_id, title, body, tags)
       SELECT '${e.type}', x.id, ${e.title.replaceAll("$", "x")}, ${e.body.replaceAll("$", "x")}, ${tagsOf(`'${e.type}'`, "x.id")} FROM ${e.table} x`,
    );
  }
  out.push(
    `INSERT INTO search_index (entity_type, entity_id, title, body, tags) SELECT 'doctext', x.item_id, '', x.text, '' FROM doc_text x`,
    `INSERT INTO search_index (entity_type, entity_id, title, body, tags) SELECT 'kmeta', x.item_id, '', ${kmetaBody("x")}, '' FROM kn_meta x`,
    `INSERT INTO search_map (entity_type, entity_id, rid) SELECT entity_type, entity_id, rowid FROM search_index`,
  );
  return out;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "esquema inicial",
    statements: [
      `CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE (kind, name)
      )`,
      `CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY,
        original_name TEXT NOT NULL,
        stored_path TEXT NOT NULL UNIQUE,
        extension TEXT NOT NULL DEFAULT '',
        size INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS items (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('knowledge','document','note','treasure','prayer')),
        title TEXT NOT NULL DEFAULT '',
        icon TEXT,
        cover TEXT,
        cover_position INTEGER NOT NULL DEFAULT 50,
        content TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
        subtype TEXT,
        url TEXT,
        attachment_id TEXT REFERENCES attachments(id) ON DELETE SET NULL,
        pinned INTEGER NOT NULL DEFAULT 0,
        favorite INTEGER NOT NULL DEFAULT 0,
        archived_at TEXT,
        opened_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_items_kind ON items(kind, archived_at, updated_at)`,
      `CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
        due_date TEXT,
        done_at TEXT,
        position REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date, done_at)`,
      `CREATE TABLE IF NOT EXISTS deadlines (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        due_at TEXT NOT NULL,
        priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
        remind_minutes_before INTEGER,
        notified_at TEXT,
        done_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_deadlines_due ON deadlines(due_at, done_at)`,
      `CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE
      )`,
      `CREATE TABLE IF NOT EXISTS entity_tags (
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (entity_type, entity_id, tag_id)
      )`,
      `CREATE TABLE IF NOT EXISTS relations (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL CHECK (source IN ('manual','link')),
        a_type TEXT NOT NULL,
        a_id TEXT NOT NULL,
        b_type TEXT NOT NULL,
        b_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (source, a_type, a_id, b_type, b_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_relations_a ON relations(a_type, a_id)`,
      `CREATE INDEX IF NOT EXISTS idx_relations_b ON relations(b_type, b_id)`,
      `CREATE TABLE IF NOT EXISTS daily (
        date TEXT PRIMARY KEY,
        focus TEXT NOT NULL DEFAULT ''
      )`,
      `CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )`,
      `CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
        entity_type UNINDEXED, entity_id UNINDEXED, title, body, tags,
        tokenize = 'unicode61 remove_diacritics 2'
      )`,
      ...entityTriggers("items", "item", "$.title", "$.content || ' ' || $.description || ' ' || COALESCE($.url, '')"),
      ...entityTriggers("tasks", "task", "$.title", "$.notes"),
      ...entityTriggers("deadlines", "deadline", "$.title", "$.description"),
      `CREATE TRIGGER IF NOT EXISTS entity_tags_ai AFTER INSERT ON entity_tags BEGIN ${refreshTags("NEW")} END`,
      `CREATE TRIGGER IF NOT EXISTS entity_tags_ad AFTER DELETE ON entity_tags BEGIN ${refreshTags("OLD")} END`,
      `CREATE TRIGGER IF NOT EXISTS tags_au AFTER UPDATE OF name ON tags BEGIN
        UPDATE search_index SET tags = (
          SELECT COALESCE(group_concat(t.name, ' '), '') FROM entity_tags et JOIN tags t ON t.id = et.tag_id
          WHERE et.entity_type = search_index.entity_type AND et.entity_id = search_index.entity_id)
        WHERE rowid IN (
          SELECT si.rowid FROM search_index si JOIN entity_tags et
            ON et.entity_type = si.entity_type AND et.entity_id = si.entity_id
          WHERE et.tag_id = NEW.id);
      END`,
    ],
  },
  {
    version: 2,
    name: "categorias iniciais (estrutura das referências)",
    statements: [
      ...(
        [
          ["knowledge", ["Filosofia", "Computação", "Matemática", "Música"]],
          ["document", ["Livros", "PDF's", "Artigos", "Papers"]],
          ["note", ["Idéias", "Pensamentos Filosóficos", "Insights Programação", "Dúvidas da aula"]],
          ["treasure", ["Material", "Imaterial"]],
          ["prayer", ["Redenção"]],
        ] as const
      ).flatMap(([kind, names]) =>
        names.map(
          (name, i) =>
            `INSERT OR IGNORE INTO categories (id, kind, name, position, created_at)
             VALUES ('seed-${kind}-${i}', '${kind}', '${name.replaceAll("'", "''")}', ${i}, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
        ),
      ),
    ],
  },
  {
    version: 3,
    name: "tesouro: finanças pessoais",
    statements: [
      `CREATE TABLE IF NOT EXISTS fin_accounts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        institution TEXT NOT NULL DEFAULT '',
        type TEXT NOT NULL DEFAULT 'checking' CHECK (type IN ('checking','savings','cash','investment','wallet','other')),
        opening_balance INTEGER NOT NULL DEFAULT 0,
        opening_date TEXT,
        position INTEGER NOT NULL DEFAULT 0,
        archived_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS fin_cards (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        issuer TEXT NOT NULL DEFAULT '',
        limit_amount INTEGER,
        closing_day INTEGER NOT NULL CHECK (closing_day BETWEEN 1 AND 31),
        due_day INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
        payment_account_id TEXT REFERENCES fin_accounts(id) ON DELETE SET NULL,
        position INTEGER NOT NULL DEFAULT 0,
        archived_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS fin_categories (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('expense','income')),
        name TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE (kind, name)
      )`,
      `CREATE TABLE IF NOT EXISTS fin_imports (
        id TEXT PRIMARY KEY,
        file_name TEXT NOT NULL,
        stored_path TEXT,
        format TEXT NOT NULL,
        account_id TEXT,
        card_id TEXT,
        imported_count INTEGER NOT NULL DEFAULT 0,
        skipped_count INTEGER NOT NULL DEFAULT 0,
        undone_at TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS fin_recurrences (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('income','expense','transfer')),
        amount INTEGER NOT NULL CHECK (amount > 0),
        description TEXT NOT NULL,
        category_id TEXT REFERENCES fin_categories(id) ON DELETE SET NULL,
        account_id TEXT REFERENCES fin_accounts(id) ON DELETE CASCADE,
        to_account_id TEXT REFERENCES fin_accounts(id) ON DELETE CASCADE,
        card_id TEXT REFERENCES fin_cards(id) ON DELETE CASCADE,
        payment_method TEXT,
        frequency TEXT NOT NULL CHECK (frequency IN ('weekly','monthly','yearly')),
        start_date TEXT NOT NULL,
        end_date TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS fin_transactions (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('income','expense','transfer','card_payment','refund')),
        status TEXT NOT NULL DEFAULT 'cleared' CHECK (status IN ('planned','cleared')),
        amount INTEGER NOT NULL CHECK (amount > 0),
        date TEXT NOT NULL,
        ref_month TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category_id TEXT REFERENCES fin_categories(id) ON DELETE SET NULL,
        account_id TEXT REFERENCES fin_accounts(id) ON DELETE RESTRICT,
        to_account_id TEXT REFERENCES fin_accounts(id) ON DELETE RESTRICT,
        card_id TEXT REFERENCES fin_cards(id) ON DELETE RESTRICT,
        statement TEXT,
        payment_method TEXT,
        notes TEXT NOT NULL DEFAULT '',
        installment_group TEXT,
        installment_no INTEGER,
        installment_total INTEGER,
        recurrence_id TEXT REFERENCES fin_recurrences(id) ON DELETE SET NULL,
        import_id TEXT REFERENCES fin_imports(id) ON DELETE SET NULL,
        import_ref TEXT,
        refund_of TEXT,
        attachment_id TEXT REFERENCES attachments(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (recurrence_id, date)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_fin_tx_month ON fin_transactions(ref_month, kind, status)`,
      `CREATE INDEX IF NOT EXISTS idx_fin_tx_account ON fin_transactions(account_id)`,
      `CREATE INDEX IF NOT EXISTS idx_fin_tx_to_account ON fin_transactions(to_account_id)`,
      `CREATE INDEX IF NOT EXISTS idx_fin_tx_card ON fin_transactions(card_id, statement)`,
      `CREATE INDEX IF NOT EXISTS idx_fin_tx_import ON fin_transactions(import_id)`,
      `CREATE INDEX IF NOT EXISTS idx_fin_tx_group ON fin_transactions(installment_group)`,
      `CREATE TABLE IF NOT EXISTS fin_budgets (
        month TEXT NOT NULL,
        category_id TEXT NOT NULL REFERENCES fin_categories(id) ON DELETE CASCADE,
        amount INTEGER NOT NULL CHECK (amount >= 0),
        PRIMARY KEY (month, category_id)
      )`,
      ...entityTriggers("fin_transactions", "transaction", "$.description", "$.notes || ' ' || COALESCE($.payment_method, '')"),
      ...(
        [
          [
            "expense",
            ["Moradia", "Mercado", "Alimentação fora", "Transporte", "Saúde", "Educação", "Contas e serviços", "Assinaturas", "Lazer", "Vestuário", "Cuidados pessoais", "Doações e dízimo", "Presentes", "Viagens", "Impostos e taxas", "Outros"],
          ],
          ["income", ["Salário", "Trabalho autônomo", "Bolsa ou auxílio", "Rendimentos", "Presentes recebidos", "Outras receitas"]],
        ] as const
      ).flatMap(([kind, names]) =>
        names.map(
          (name, i) =>
            `INSERT OR IGNORE INTO fin_categories (id, kind, name, position, created_at)
             VALUES ('fin-${kind}-${i}', '${kind}', '${name}', ${i}, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
        ),
      ),
    ],
  },
  {
    version: 4,
    name: "estudos: matérias, conteúdos, sessões e revisão espaçada",
    statements: [
      `CREATE TABLE IF NOT EXISTS study_subjects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT 'ochre',
        objectives TEXT NOT NULL DEFAULT '',
        bibliography TEXT NOT NULL DEFAULT '',
        weekly_goal_minutes INTEGER,
        position INTEGER NOT NULL DEFAULT 0,
        archived_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS study_topics (
        id TEXT PRIMARY KEY,
        subject_id TEXT NOT NULL REFERENCES study_subjects(id) ON DELETE CASCADE,
        parent_id TEXT REFERENCES study_topics(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        level TEXT NOT NULL DEFAULT 'topic' CHECK (level IN ('module','unit','topic')),
        status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done')),
        position REAL NOT NULL DEFAULT 0,
        done_at TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_study_topics_subject ON study_topics(subject_id, parent_id, position)`,
      `CREATE TABLE IF NOT EXISTS study_sessions (
        id TEXT PRIMARY KEY,
        subject_id TEXT REFERENCES study_subjects(id) ON DELETE CASCADE,
        topic_id TEXT REFERENCES study_topics(id) ON DELETE SET NULL,
        status TEXT NOT NULL CHECK (status IN ('planned','done')),
        date TEXT NOT NULL,
        planned_minutes INTEGER,
        priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
        goal TEXT NOT NULL DEFAULT '',
        mode TEXT,
        started_at TEXT,
        ended_at TEXT,
        duration_seconds INTEGER,
        notes TEXT NOT NULL DEFAULT '',
        task_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_study_sessions_date ON study_sessions(date, status)`,
      `CREATE INDEX IF NOT EXISTS idx_study_sessions_subject ON study_sessions(subject_id, status)`,
      // A tarefa vinculada pode ser apagada em Hoje/Semana: a sessão perde só a referência.
      `CREATE TRIGGER IF NOT EXISTS tasks_ad_study AFTER DELETE ON tasks BEGIN
        UPDATE study_sessions SET task_id = NULL WHERE task_id = OLD.id;
      END`,
      `CREATE TABLE IF NOT EXISTS study_cards (
        id TEXT PRIMARY KEY,
        subject_id TEXT NOT NULL REFERENCES study_subjects(id) ON DELETE CASCADE,
        topic_id TEXT REFERENCES study_topics(id) ON DELETE SET NULL,
        front TEXT NOT NULL,
        back TEXT NOT NULL DEFAULT '',
        ease REAL NOT NULL DEFAULT 2.5,
        interval_days INTEGER NOT NULL DEFAULT 0,
        reps INTEGER NOT NULL DEFAULT 0,
        lapses INTEGER NOT NULL DEFAULT 0,
        due_date TEXT NOT NULL,
        suspended INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_study_cards_due ON study_cards(due_date, suspended)`,
      `CREATE TABLE IF NOT EXISTS study_reviews (
        id TEXT PRIMARY KEY,
        card_id TEXT NOT NULL REFERENCES study_cards(id) ON DELETE CASCADE,
        reviewed_at TEXT NOT NULL,
        date TEXT NOT NULL,
        grade INTEGER NOT NULL CHECK (grade BETWEEN 0 AND 3),
        interval_after INTEGER NOT NULL,
        ease_after REAL NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_study_reviews_date ON study_reviews(date)`,
      ...entityTriggers("study_subjects", "subject", "$.name", "$.description || ' ' || $.objectives || ' ' || $.bibliography"),
    ],
  },
  {
    version: 5,
    name: "orações: intenções, rotina, diário e notas litúrgicas",
    statements: [
      // Orações pessoais e entradas do diário continuam sendo `items` (kind = 'prayer'); aqui fica
      // só a classificação própria do microcosmo.
      `CREATE TABLE IF NOT EXISTS prayer_meta (
        item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
        category TEXT NOT NULL,
        reference TEXT NOT NULL DEFAULT ''
      )`,
      `CREATE TABLE IF NOT EXISTS prayer_intentions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','archived')),
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        closed_at TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS prayer_intention_log (
        id TEXT PRIMARY KEY,
        intention_id TEXT NOT NULL REFERENCES prayer_intentions(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_prayer_intention_log ON prayer_intention_log(intention_id, date)`,
      `CREATE TABLE IF NOT EXISTS prayer_routines (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        prayer_ref TEXT,
        time TEXT,
        days TEXT NOT NULL DEFAULT '1111111',
        reminder INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS prayer_routine_log (
        routine_id TEXT NOT NULL REFERENCES prayer_routines(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        PRIMARY KEY (routine_id, date)
      )`,
      `CREATE TABLE IF NOT EXISTS prayer_liturgy_notes (
        date TEXT PRIMARY KEY,
        readings TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      )`,
    ],
  },
  {
    version: 6,
    name: "documentos: pastas, metadados de arquivo e texto extraído",
    statements: [
      `CREATE TABLE IF NOT EXISTS doc_folders (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        parent_id TEXT REFERENCES doc_folders(id) ON DELETE CASCADE,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      // Pasta do documento. Excluir a pasta devolve os documentos para "Sem pasta".
      `CREATE TABLE IF NOT EXISTS doc_meta (
        item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
        folder_id TEXT REFERENCES doc_folders(id) ON DELETE SET NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_doc_meta_folder ON doc_meta(folder_id)`,
      // Dados do arquivo guardado: impressão digital, data do original e estado da indexação.
      `CREATE TABLE IF NOT EXISTS doc_files (
        attachment_id TEXT PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE,
        sha256 TEXT,
        source_modified_at TEXT,
        text_status TEXT NOT NULL DEFAULT 'pending' CHECK (text_status IN ('pending','indexed','empty','unsupported','failed')),
        text_chars INTEGER NOT NULL DEFAULT 0,
        missing INTEGER NOT NULL DEFAULT 0,
        checked_at TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS idx_doc_files_sha ON doc_files(sha256)`,
      // Texto extraído fica fora de `items.content` (que é o espaço de anotações do usuário) e
      // entra na busca como linha própria, apontando para o mesmo item.
      `CREATE TABLE IF NOT EXISTS doc_text (
        item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
        text TEXT NOT NULL
      )`,
      `CREATE TRIGGER IF NOT EXISTS doc_text_ai AFTER INSERT ON doc_text BEGIN
        INSERT INTO search_index (entity_type, entity_id, title, body, tags) VALUES ('doctext', NEW.item_id, '', NEW.text, '');
      END`,
      `CREATE TRIGGER IF NOT EXISTS doc_text_au AFTER UPDATE ON doc_text BEGIN
        DELETE FROM search_index WHERE entity_type = 'doctext' AND entity_id = OLD.item_id;
        INSERT INTO search_index (entity_type, entity_id, title, body, tags) VALUES ('doctext', NEW.item_id, '', NEW.text, '');
      END`,
      `CREATE TRIGGER IF NOT EXISTS doc_text_ad AFTER DELETE ON doc_text BEGIN
        DELETE FROM search_index WHERE entity_type = 'doctext' AND entity_id = OLD.item_id;
      END`,
      // Garantia extra: ao excluir o item, o texto indexado sai junto mesmo sem cascata de FK.
      `CREATE TRIGGER IF NOT EXISTS items_ad_doctext AFTER DELETE ON items BEGIN
        DELETE FROM doc_text WHERE item_id = OLD.id;
        DELETE FROM search_index WHERE entity_type = 'doctext' AND entity_id = OLD.id;
      END`,
    ],
  },
  {
    version: 7,
    name: "conhecimento: artes liberais, tipos de registro e coleções",
    statements: [
      // Áreas do conhecimento continuam sendo `categories` (kind = 'knowledge'); aqui fica a
      // árvore (subáreas) e o agrupamento Trivium / Quadrivium / demais áreas.
      `CREATE TABLE IF NOT EXISTS kn_area_tree (
        category_id TEXT PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,
        parent_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
        grp TEXT NOT NULL DEFAULT 'area' CHECK (grp IN ('trivium','quadrivium','area'))
      )`,
      ...(
        [
          ["trivium", ["Gramática", "Retórica", "Dialética"]],
          ["quadrivium", ["Aritmética", "Geometria", "Música", "Astronomia"]],
        ] as const
      ).flatMap(([grp, names]) =>
        names.flatMap((name, i) => [
          `INSERT OR IGNORE INTO categories (id, kind, name, position, created_at)
           VALUES ('kn-${grp}-${i}', 'knowledge', '${name}', ${i}, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
          // Se a área já existia com esse nome (ex.: "Música"), ela passa a ser a do Quadrivium.
          `INSERT OR REPLACE INTO kn_area_tree (category_id, parent_id, grp)
           SELECT id, NULL, '${grp}' FROM categories WHERE kind = 'knowledge' AND name = '${name}'`,
        ]),
      ),
      `INSERT OR IGNORE INTO kn_area_tree (category_id, parent_id, grp) SELECT id, NULL, 'area' FROM categories WHERE kind = 'knowledge'`,
      // Tipo de registro fica em items.subtype; os campos próprios de cada tipo, aqui.
      `CREATE TABLE IF NOT EXISTS kn_meta (
        item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
        fields TEXT NOT NULL DEFAULT '{}',
        reading TEXT NOT NULL DEFAULT '',
        understanding TEXT NOT NULL DEFAULT '',
        deepen INTEGER NOT NULL DEFAULT 0,
        question TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      )`,
      // Os valores dos campos (autor, editora, definição…) entram na busca, apontando para o item.
      `CREATE TRIGGER IF NOT EXISTS kn_meta_ai AFTER INSERT ON kn_meta BEGIN
        INSERT INTO search_index (entity_type, entity_id, title, body, tags)
        VALUES ('kmeta', NEW.item_id, '', (SELECT COALESCE(group_concat(value, ' '), '') FROM json_each(NEW.fields)), '');
      END`,
      `CREATE TRIGGER IF NOT EXISTS kn_meta_au AFTER UPDATE ON kn_meta BEGIN
        DELETE FROM search_index WHERE entity_type = 'kmeta' AND entity_id = OLD.item_id;
        INSERT INTO search_index (entity_type, entity_id, title, body, tags)
        VALUES ('kmeta', NEW.item_id, '', (SELECT COALESCE(group_concat(value, ' '), '') FROM json_each(NEW.fields)), '');
      END`,
      `CREATE TRIGGER IF NOT EXISTS kn_meta_ad AFTER DELETE ON kn_meta BEGIN
        DELETE FROM search_index WHERE entity_type = 'kmeta' AND entity_id = OLD.item_id;
      END`,
      `CREATE TRIGGER IF NOT EXISTS items_ad_kmeta AFTER DELETE ON items BEGIN
        DELETE FROM kn_meta WHERE item_id = OLD.id;
        DELETE FROM search_index WHERE entity_type = 'kmeta' AND entity_id = OLD.id;
      END`,
      `CREATE TABLE IF NOT EXISTS kn_collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS kn_collection_items (
        collection_id TEXT NOT NULL REFERENCES kn_collections(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        position REAL NOT NULL DEFAULT 0,
        added_at TEXT NOT NULL,
        PRIMARY KEY (collection_id, item_id)
      )`,
    ],
  },
  {
    version: 8,
    name: "anotações: cadernos, páginas numeradas, marcadores e histórico de versões",
    statements: [
      // Um caderno é uma categoria de anotações (kind = 'note'): as categorias que já existiam
      // viram cadernos sem nenhuma conversão. Aqui ficam só os dados próprios do caderno.
      `CREATE TABLE IF NOT EXISTS nb_notebooks (
        category_id TEXT PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,
        description TEXT NOT NULL DEFAULT '',
        cover TEXT,
        archived_at TEXT,
        updated_at TEXT NOT NULL
      )`,
      `INSERT OR IGNORE INTO nb_notebooks (category_id, updated_at)
       SELECT id, strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM categories WHERE kind = 'note'`,
      // Ordem da página dentro do caderno. O número exibido é derivado dessa ordem, então
      // reordenar ou arquivar uma página nunca deixa buracos na numeração.
      // bookmark: NULL = sem marcador; '' = marcador sem rótulo.
      `CREATE TABLE IF NOT EXISTS nb_pages (
        item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
        position REAL NOT NULL DEFAULT 0,
        bookmark TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS idx_nb_pages_position ON nb_pages(position)`,
      // Anotações já existentes entram na ordem em que foram criadas.
      `INSERT OR IGNORE INTO nb_pages (item_id, position)
       SELECT id, ROW_NUMBER() OVER (PARTITION BY category_id ORDER BY created_at, id) FROM items WHERE kind = 'note'`,
      // Toda anotação nova (de qualquer ponto do app: atalho, captura rápida, conversão) vai para
      // o fim do seu caderno; trocar de caderno também a leva para o fim do novo caderno.
      // (NOT EXISTS em vez de OR IGNORE: quando o gatilho dispara por uma ação de chave estrangeira,
      // o SQLite aplica a política de conflito da instrução externa e ignora o OR IGNORE.)
      `CREATE TRIGGER IF NOT EXISTS items_ai_nbpage AFTER INSERT ON items WHEN NEW.kind = 'note' BEGIN
        INSERT INTO nb_pages (item_id, position) SELECT NEW.id, 0 WHERE NOT EXISTS (SELECT 1 FROM nb_pages WHERE item_id = NEW.id);
        ${placeAtEnd}
      END`,
      `CREATE TRIGGER IF NOT EXISTS items_au_nbpage AFTER UPDATE OF kind, category_id ON items
       WHEN NEW.kind = 'note' AND (OLD.kind <> 'note' OR OLD.category_id IS NOT NEW.category_id) BEGIN
        INSERT INTO nb_pages (item_id, position) SELECT NEW.id, 0 WHERE NOT EXISTS (SELECT 1 FROM nb_pages WHERE item_id = NEW.id);
        ${placeAtEnd}
      END`,
      // Snapshots do texto antes de edições (histórico básico de modificações).
      `CREATE TABLE IF NOT EXISTS item_versions (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '',
        reason TEXT NOT NULL DEFAULT 'auto' CHECK (reason IN ('auto','manual','restore')),
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_item_versions ON item_versions(item_id, created_at)`,
      // Garantia extra, como nas outras tabelas auxiliares: nada fica órfão mesmo sem cascata de FK.
      `CREATE TRIGGER IF NOT EXISTS items_ad_notebook AFTER DELETE ON items BEGIN
        DELETE FROM nb_pages WHERE item_id = OLD.id;
        DELETE FROM item_versions WHERE item_id = OLD.id;
      END`,
    ],
  },
  {
    version: 9,
    name: "estudos: registro de revisões completo (pronto para FSRS)",
    statements: [
      // O SM-2 continua agendando. Estes campos permitem, no futuro, reprocessar o histórico com
      // FSRS (ts-fsrs) sem perder nada: estado do cartão, dias desde a revisão anterior e o
      // intervalo que estava agendado. Nota FSRS = grade + 1 (1 Errei … 4 Fácil).
      `ALTER TABLE study_reviews ADD COLUMN state TEXT`,
      `ALTER TABLE study_reviews ADD COLUMN elapsed_days INTEGER`,
      `ALTER TABLE study_reviews ADD COLUMN scheduled_days INTEGER`,
      `ALTER TABLE study_reviews ADD COLUMN due_before TEXT`,
      `CREATE INDEX IF NOT EXISTS idx_study_reviews_card ON study_reviews(card_id, reviewed_at)`,
    ],
  },
  {
    version: 10,
    name: "captura: caixa de entrada para a triagem",
    statements: [
      // O que foi capturado sem destino claro. Na triagem cada linha vira tarefa, nota, gasto,
      // pergunta ou intenção (ou é descartada); a linha fica marcada com o destino, para desfazer.
      `CREATE TABLE IF NOT EXISTS inbox (
        id TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL,
        processed_at TEXT,
        result_type TEXT,
        result_id TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS idx_inbox_open ON inbox(processed_at, created_at)`,
    ],
  },
  {
    version: 11,
    name: "tesouro: regras de categorização editáveis",
    statements: [
      // "Descrição contém <pattern> → categoria". Comparação sem acentos e sem maiúsculas.
      // Têm prioridade sobre o histórico e as palavras-chave embutidas.
      `CREATE TABLE IF NOT EXISTS fin_rules (
        id TEXT PRIMARY KEY,
        pattern TEXT NOT NULL,
        category_id TEXT NOT NULL REFERENCES fin_categories(id) ON DELETE CASCADE,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
    ],
  },
  {
    version: 12,
    name: "propósitos de tempo litúrgico",
    statements: [
      // Compromissos para um tempo (ex.: Quaresma de 2027): estudo (minutos), oração (dias),
      // esmola (centavos numa categoria do Tesouro) ou livre (marcado à mão).
      `CREATE TABLE IF NOT EXISTS purposes (
        id TEXT PRIMARY KEY,
        year INTEGER NOT NULL,
        period TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('study','prayer','alms','free')),
        text TEXT NOT NULL,
        target INTEGER,
        category_id TEXT REFERENCES fin_categories(id) ON DELETE SET NULL,
        done INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_purposes_period ON purposes(year, period)`,
    ],
  },
  {
    version: 13,
    name: "anotações: páginas preliminares em algarismos romanos",
    statements: [
      // Quantas páginas do início do caderno são preliminares (i, ii, iii…); a numeração arábica
      // recomeça em 1 depois delas. 0 = numeração arábica desde a primeira página.
      `ALTER TABLE nb_notebooks ADD COLUMN front_matter INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    version: 14,
    name: "leituras: página atual, fila e sessões cronometradas",
    statements: [
      // Acompanhamento de um livro/artigo do Conhecimento. Sem linha = não acompanhado.
      `CREATE TABLE IF NOT EXISTS reading_books (
        item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
        total_pages INTEGER,
        current_page INTEGER NOT NULL DEFAULT 0,
        queue_position REAL,
        started_on TEXT,
        finished_on TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS reading_sessions (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT NOT NULL,
        seconds INTEGER NOT NULL,
        from_page INTEGER NOT NULL,
        to_page INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_reading_sessions_item ON reading_sessions(item_id, date)`,
    ],
  },
  {
    version: 15,
    name: "florilégio: trechos marcados pelo usuário",
    statements: [
      // Trechos copiados de uma página do próprio usuário (Anotações, Lectio). As citações do
      // Conhecimento entram no florilégio por consulta, sem cópia.
      `CREATE TABLE IF NOT EXISTS florilegium (
        id TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        source_id TEXT REFERENCES items(id) ON DELETE SET NULL,
        source_title TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`,
    ],
  },
  {
    version: 16,
    name: "regra de vida: blocos do horário consagrado",
    statements: [
      // Blocos planejados de um dia típico (por dia da semana). O realizado não é gravado aqui:
      // vem do cronômetro de estudos, da rotina de oração e das tarefas concluídas.
      `CREATE TABLE IF NOT EXISTS rule_blocks (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('prayer','study','work','rest','other')),
        label TEXT NOT NULL DEFAULT '',
        start TEXT NOT NULL,
        end TEXT NOT NULL,
        days TEXT NOT NULL DEFAULT '1111111',
        created_at TEXT NOT NULL
      )`,
    ],
  },
  {
    version: 17,
    name: "novenas",
    statements: [
      // Nove dias seguidos a partir de start_date. A oração vem do acervo (prayer_ref: chave de uma
      // oração embutida ou id de uma oração pessoal) ou é colada pelo usuário (text).
      `CREATE TABLE IF NOT EXISTS novenas (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        prayer_ref TEXT,
        text TEXT NOT NULL DEFAULT '',
        intention TEXT NOT NULL DEFAULT '',
        start_date TEXT NOT NULL,
        reminder_time TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS novena_log (
        novena_id TEXT NOT NULL REFERENCES novenas(id) ON DELETE CASCADE,
        day INTEGER NOT NULL CHECK (day BETWEEN 1 AND 9),
        date TEXT NOT NULL,
        PRIMARY KEY (novena_id, day)
      )`,
    ],
  },
  {
    version: 18,
    name: "tesouro: caixinhas e metas de poupança",
    statements: [
      // Uma caixinha pode acompanhar o saldo de uma conta (ex.: poupança) ou guardar aportes à mão.
      `CREATE TABLE IF NOT EXISTS fin_goals (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        target INTEGER NOT NULL CHECK (target > 0),
        account_id TEXT REFERENCES fin_accounts(id) ON DELETE SET NULL,
        due_date TEXT,
        archived_at TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS fin_goal_moves (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL REFERENCES fin_goals(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        amount INTEGER NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`,
    ],
  },
  {
    version: 19,
    name: "tesouro: bens e dívidas informados (patrimônio líquido)",
    statements: [
      `CREATE TABLE IF NOT EXISTS fin_assets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('asset','debt')),
        archived_at TEXT,
        created_at TEXT NOT NULL
      )`,
      // Valor informado numa data; vale até o próximo valor informado.
      `CREATE TABLE IF NOT EXISTS fin_asset_values (
        asset_id TEXT NOT NULL REFERENCES fin_assets(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        value INTEGER NOT NULL CHECK (value >= 0),
        PRIMARY KEY (asset_id, date)
      )`,
    ],
  },
  {
    version: 20,
    name: "documentos com validade",
    statements: [
      // Vencimento de um documento (passaporte, CNH, garantia, contrato). O prazo vinculado é um
      // prazo comum (área Prazos), relacionado ao documento; o lembrete usa a antecedência escolhida.
      `CREATE TABLE IF NOT EXISTS doc_expiry (
        item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
        expires_on TEXT NOT NULL,
        remind_days INTEGER NOT NULL DEFAULT 30,
        deadline_id TEXT REFERENCES deadlines(id) ON DELETE SET NULL
      )`,
    ],
  },
  {
    version: 21,
    name: "anotações: palavras escritas por dia",
    statements: [
      // Palavras novas por dia (só o que cresce: apagar não desconta), para a meta e a sequência.
      `CREATE TABLE IF NOT EXISTS writing_log (
        date TEXT PRIMARY KEY,
        words INTEGER NOT NULL DEFAULT 0
      )`,
    ],
  },
  {
    version: 22,
    name: "estudos: estado FSRS dos cartões",
    statements: [
      // Estado do FSRS (JSON), mantido junto com o do SM-2: trocar de algoritmo não perde nada.
      `ALTER TABLE study_cards ADD COLUMN fsrs TEXT`,
    ],
  },
  {
    version: 23,
    name: "índices por data (teste de desempenho com banco grande)",
    statements: [
      // Consultas por data de movimentação (exame do dia, ano litúrgico, linha da vida, fluxo de
      // caixa) e por data de criação de páginas percorriam a tabela inteira.
      `CREATE INDEX IF NOT EXISTS idx_fin_tx_date ON fin_transactions(date, kind, status)`,
      `CREATE INDEX IF NOT EXISTS idx_items_created ON items(kind, created_at)`,
    ],
  },
  {
    version: 24,
    name: "tarefas: horário opcional",
    statements: [
      // HH:MM local. Só tem sentido com due_date; organiza o dia em ordem cronológica.
      `ALTER TABLE tasks ADD COLUMN due_time TEXT`,
    ],
  },
  {
    version: 25,
    name: "projetos e tarefas recorrentes",
    statements: [
      `CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        outcome TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','done')),
        due_date TEXT,
        done_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      // Excluir um projeto não apaga as tarefas.
      `ALTER TABLE tasks ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE SET NULL`,
      `CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id, done_at)`,
      // daily | weekdays | weekly | monthly. next_task_id: a ocorrência criada ao concluir, para desfazer.
      `ALTER TABLE tasks ADD COLUMN recurrence TEXT`,
      `ALTER TABLE tasks ADD COLUMN next_task_id TEXT`,
      ...entityTriggers("projects", "project", "$.title", "$.outcome"),
    ],
  },
  {
    version: 26,
    name: "índice de busca por rowid (search_map) e reindexação só do que muda",
    statements: searchMapMigration(),
  },
  {
    version: 27,
    name: "primeiro uso limpo: sem cadernos e categorias pessoais de exemplo",
    statements: [
      // A v2 criava em toda instalação cadernos ("Idéias", "Insights Programação"…) e categorias de
      // quem escreveu o app. Num banco recém-criado (nenhuma página e nenhuma configuração gravada,
      // o que só acontece quando todas as migrações rodam de uma vez) elas saem; num banco em uso
      // nada é tocado, mesmo que estejam vazias.
      `DELETE FROM categories
       WHERE (id LIKE 'seed-note-%' OR id LIKE 'seed-prayer-%' OR id LIKE 'seed-treasure-%')
         AND NOT EXISTS (SELECT 1 FROM items)
         AND NOT EXISTS (SELECT 1 FROM settings)`,
    ],
  },
  {
    version: 28,
    name: "lembretes em tarefas",
    statements: [
      // Minutos antes do horário da tarefa (ou das 9h, se ela não tiver horário). NULL = sem lembrete.
      `ALTER TABLE tasks ADD COLUMN remind_minutes_before INTEGER`,
      `ALTER TABLE tasks ADD COLUMN notified_at TEXT`,
    ],
  },
  {
    version: 29,
    name: "etapas (subtarefas) das tarefas",
    statements: [
      `CREATE TABLE IF NOT EXISTS task_steps (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        done_at TEXT,
        position REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_task_steps_task ON task_steps(task_id, position)`,
      // Garantia extra caso as chaves estrangeiras estejam desligadas numa conexão.
      `CREATE TRIGGER IF NOT EXISTS tasks_ad_steps AFTER DELETE ON tasks BEGIN
        DELETE FROM task_steps WHERE task_id = OLD.id;
      END`,
    ],
  },
  {
    version: 30,
    name: "tempo de foco em tarefas e página de notas dos projetos",
    statements: [
      // Sessões de foco fora de Estudos: o cronômetro global, iniciado numa tarefa.
      `CREATE TABLE IF NOT EXISTS time_entries (
        id TEXT PRIMARY KEY,
        task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        title TEXT NOT NULL DEFAULT '',
        started_at TEXT NOT NULL,
        ended_at TEXT NOT NULL,
        seconds INTEGER NOT NULL CHECK (seconds >= 0),
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_time_entries_task ON time_entries(task_id)`,
      `CREATE INDEX IF NOT EXISTS idx_time_entries_project ON time_entries(project_id)`,
      `CREATE INDEX IF NOT EXISTS idx_time_entries_started ON time_entries(started_at)`,
      `ALTER TABLE projects ADD COLUMN notes_item_id TEXT REFERENCES items(id) ON DELETE SET NULL`,
    ],
  },
  {
    version: 31,
    name: "datas marcadas no Calendário",
    statements: [
      `CREATE TABLE IF NOT EXISTS calendar_marks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        date TEXT NOT NULL,
        yearly INTEGER NOT NULL DEFAULT 0 CHECK (yearly IN (0, 1)),
        color TEXT NOT NULL DEFAULT 'gold',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_calendar_marks_date ON calendar_marks(date)`,
    ],
  },
  {
    version: 32,
    name: "conhecimento: grupos de áreas editáveis",
    statements: [
      // Trivium e Quadrivium deixam de ser fixos: viram grupos comuns, que o usuário renomeia,
      // reordena ou apaga. Área sem grupo (grp NULL) aparece em "Outras áreas".
      `CREATE TABLE IF NOT EXISTS kn_area_groups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `INSERT OR IGNORE INTO kn_area_groups (id, name, note, position, created_at) VALUES
        ('trivium', 'Trivium', 'as artes da palavra', 0, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        ('quadrivium', 'Quadrivium', 'as artes do número', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
      // O CHECK antigo só aceitava os três grupos fixos; o SQLite exige recriar a tabela para tirá-lo.
      `CREATE TABLE kn_area_tree_v32 (
        category_id TEXT PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,
        parent_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
        grp TEXT REFERENCES kn_area_groups(id) ON DELETE SET NULL
      )`,
      `INSERT INTO kn_area_tree_v32 (category_id, parent_id, grp)
       SELECT category_id, parent_id, CASE WHEN grp IN ('trivium','quadrivium') THEN grp END FROM kn_area_tree`,
      `DROP TABLE kn_area_tree`,
      `ALTER TABLE kn_area_tree_v32 RENAME TO kn_area_tree`,
    ],
  },
];
