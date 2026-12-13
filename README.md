# Psyché — segundo cérebro digital

Aplicativo desktop para Windows, local e privado, que reúne conhecimento, documentos,
anotações, tarefas, prazos, materiais de referência e registros pessoais.
Feito com **Tauri 2 + React 19 + TypeScript + SQLite**.

## Áreas

| Área | O que faz |
|---|---|
| **Início · A folha do dia** | A data em serifada e o dia litúrgico; a linha de captura; o foco principal; duas colunas: **Fazer** (tarefas, atrasadas, sessões de estudo com ▶ para começar, contas e faturas, prazos próximos) e **Cultivar** (rotina de oração, revisões, Rosário, leituras do dia, intenções). Fecha com uma citação dos seus próprios registros. Depois das 20h, o botão **Exame do dia**. O antigo Início (grade do Fórum, recentes, favoritos) está em **O Fórum** (`/forum`). |
| **A Triagem** | Caixa de entrada da captura rápida. Cada item vai para tarefa, nota, gasto, pergunta ou intenção com uma tecla (T N G K O; D descarta), com desfazer. |
| **Exame do dia** | (grupo **Ritmo** da barra lateral, com os demais rituais abaixo) Resumo do dia contado dos registros (estudo, revisões, tarefas, gastos, oração, escrita) e as suas perguntas, salvo no Diário com o dia litúrgico; o foco de amanhã vai para a folha de amanhã. |
| **O ano litúrgico** | Estudo, gastos, dias com oração e páginas escritas por tempo (Advento, Natal, Quaresma, Tríduo, Páscoa, Tempo Comum) e os **propósitos** de cada tempo: estudo, oração e esmola medidos pelos registros; livres marcados à mão; revisão ao fim. |
| **Revisão da semana** | Ritual de domingo (`/revisao-semanal`): Triagem, prazos da semana seguinte, orçamento, estudo × meta, rotina de oração e intenções, contados dos registros; até três perguntas suas; salva no Diário. |
| **Horário consagrado** | Regra de vida (`/horario`): blocos de oração, estudo, trabalho e descanso e, ao lado, o que aconteceu segundo o cronômetro, a rotina e as tarefas; comparação semanal. |
| **Linha da vida** | (`/linha-da-vida`) Uma só linha do tempo: páginas, leituras terminadas, estudo, gastos grandes, solenidades e intenções atendidas, com zoom e filtros. |
| **Lectio divina** | Lectio, meditatio, oratio, contemplatio e actio sobre um texto que você cola de uma fonte oficial; vira página no caderno “Lectio divina” e entra na concordância pessoal por livro e capítulo. |
| **Início (Fórum)** | Saudação, foco do dia, tarefas, próximos prazos, atalhos, "O Fórum" (grade de áreas), recentes e favoritos. As seções podem ser reordenadas ou ocultadas em Configurações. |
| **Semana** | 7 colunas; arraste tarefas entre dias ou para "Sem data"; prazos aparecem no dia; visão detalhada ou compacta. Cada dia mostra também sessões de estudo, revisões, contas e rotinas de oração, com filtros por área (lembrados entre sessões). |
| **Prazos** | Data, hora, prioridade, descrição e lembrete; agrupados em atrasados, próximos 7 dias e mais adiante. A seção **Contas e faturas** traz do Tesouro o que vence em 30 dias (e o que está atrasado), com o total a pagar. |
| **Calendário** | (`/calendario`) O mês em grade com as datas que você marca (com cor, nota e repetição anual), os prazos e as contas a pagar; tarefas são opcionais. Clique num dia para ver o que há nele, clique duplo para marcar. |
| **Aparência** | Em Configurações: temas prontos (escuros e claros), cores uma a uma (fundo, barra lateral, texto, destaque, alertas, ganhos e tom das gravuras), temas próprios salvos, letra e cantos. O contraste de leitura é garantido por cálculo (`src/lib/theme.ts`). |
| **Projetos** | (`/projetos`) Um resultado que exige várias tarefas: objetivo, prazo, situação, progresso e a **próxima ação** sempre à vista. As tarefas continuam comuns (aparecem na folha do dia e na Semana). Projeto parado aparece na folha do dia e na Revisão da semana. Excluir um projeto não apaga as tarefas. |
| **Estudos** | Matérias com conteúdos em módulos → unidades → tópicos, objetivos, bibliografia e materiais relacionados. Inclui planejador semanal (arrastar sessões entre dias), cronômetro Pomodoro/regressivo/livre com modo foco, revisão espaçada por cartões, progresso e metas opcionais. Uma sessão planejada pode gerar uma tarefa vinculada em Hoje/Semana. |
| **Orações** | O dia litúrgico (tempo, celebração, cor, ciclos e semana do Saltério) e a oração do dia. Inclui a biblioteca de orações tradicionais (com fonte) e pessoais, o Rosário guiado conta a conta (com pausa e retomada) e desenhado em SVG, o calendário litúrgico mensal, intenções, novenas (nove dias, com lembrete), o diário espiritual, a rotina com lembretes opcionais e o modo de leitura contemplativa. |
| **Conhecimento** | Biblioteca intelectual. É organizada pelas artes liberais (Trivium e Quadrivium) e por áreas opcionais, com subáreas. Os registros têm onze tipos (livro, artigo, curso, aula, conceito, teoria, autor, citação, referência, nota, pergunta), cada um com campos próprios, estado de leitura ou compreensão e marca "a aprofundar". Inclui estantes visuais ou catálogo compacto, a aba **Exploração** (perguntas em aberto, conceitos a compreender, leituras pendentes, conexões entre disciplinas), coleções temáticas e um grafo opcional das relações. Começa vazia: há estrutura, mas nenhum conteúdo inventado. A aba **Leituras** acompanha página atual, sessões cronometradas, ritmo e previsão (só com dados reais) e a fila. |
| **Anotações** | Caderno pessoal. A estante reúne os cadernos (com gravura ou capa pautada); cada caderno tem folha de rosto, índice com páginas numeradas, páginas fixadas no alto e busca no próprio texto. As páginas se escrevem em serifada, com cabeço, fólio e folhear para a anterior ou a seguinte, em dois modos: com ferramentas ou escrita limpa. Há marcadores com rótulo, favoritas, arquivo de cadernos e páginas, folhas soltas (páginas fora de cadernos) e histórico de versões de cada página, com comparação e restauração. Também: modelos de página, sumário pelos títulos, meta de palavras e sequência, máquina de escrever, **Florilégio** (trechos marcados) e exportação do caderno em Markdown ou PDF diagramado. |
| **Documentos** | Gerenciador de arquivos com pastas e subpastas (arrastar para mover), visão em lista ou grade, filtros por tipo, categoria e tag, recentes, favoritos e arquivados. O painel de detalhes mostra formato, tamanho, datas, SHA-256, situação, tags e relações. A importação é múltipla, com detecção de duplicatas, e o texto extraído entra na busca. Há também verificação de arquivos ausentes. Prévia interna de imagens, PDF, texto, DOCX e XLSX (texto); os demais abrem no programa padrão. |
| **Tesouro** | Finanças pessoais: painel com indicadores e gráficos, livro de movimentações (receitas, despesas, transferências, pagamentos de fatura, estornos, parcelas, recorrências, previstas × realizadas), contas, cartões com faturas calculadas pelo ciclo, orçamento por categoria, relatórios e importação de CSV/OFX/XLSX/PDF com revisão. A aba **Patrimônio** reúne caixinhas, patrimônio líquido, dízimo e esmola e assinaturas. O saldo nas contas e o patrimônio líquido podem ser vistos em reais ou em Bitcoin (só exibição), e tanto o saldo de cada conta (em R$ ou ₿) quanto o valor do Bitcoin podem ser editados; todo relatório exporta CSV. Os materiais salvos do Tesouro antigo ficam na aba **Acervo**. |

Recursos transversais:
- **Relações**: qualquer página, tarefa ou prazo pode ser relacionado a qualquer outro. Links internos (`[[` no editor) criam relações e backlinks automaticamente.
- **Busca global** (`Ctrl+K`): títulos, conteúdo, descrições, URLs, tags, tarefas, prazos e projetos. Ignora acentos e busca por prefixo.
- **Agenda integrada**: Hoje, Semana, Prazos e o Início consultam diretamente Estudos, Tesouro e Orações. Nada é copiado: concluir uma rotina de oração na agenda grava na própria área, e cada entrada abre a área de origem. Sessões de estudo que já geraram tarefa aparecem só como tarefa, para não duplicar.
- **Tarefas recorrentes**: todo dia, dias úteis, toda semana ou todo mês. Ao concluir, a próxima ocorrência é criada (depois de hoje: atraso não acumula); reabrir desfaz.
- **Conversão**: uma anotação vira documento (ou é movida para qualquer área) sem perder conteúdo, tags e relações.

### Atalhos

| Atalho | Ação |
|---|---|
| `?` | Mostra todos os atalhos (fora de campos de texto) |
| `Ctrl+K` | Busca global; comece com `>` para ações (nova tarefa, nova página num caderno, Pomodoro de uma matéria, registrar gasto, Rosário, ir para qualquer aba) |
| `Ctrl+Shift+Espaço` | Captura rápida, de qualquer lugar do Windows (mesmo com o app na bandeja) |
| `T` `N` `G` `K` `O` `D` | Na Triagem: tarefa, nota, gasto, pergunta, intenção, descartar (`J`/setas movem, `E` edita) |
| `Alt+←` / `Alt+→` | Na Semana, com um cartão focado: muda a tarefa de dia |
| `←` / `→` nas abas | Passa para a aba vizinha de uma área |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Aumenta, diminui ou restaura o tamanho do texto |
| `Ctrl+N` | Nova página de Conhecimento |
| `Ctrl+Shift+N` | Nova anotação (folha solta) |
| `Ctrl+Shift+F` | Anotações: alternar a escrita limpa (`Esc` volta às ferramentas) |
| `Ctrl+PageUp` / `Ctrl+PageDown` | Anotações: página anterior / seguinte do caderno |
| `Ctrl+T` | Ir para a folha do dia |
| `Ctrl+\` | Recolher/expandir a barra lateral |
| `[[` no editor | Inserir link para outra página |
| `Ctrl+clique` em link | Abrir link externo no navegador |

O editor também aceita os atalhos de Markdown (`# `, `- `, `1. `, `> `, ` ``` `) e converte Markdown colado.

## Requisitos (desenvolvimento)

- Windows 10/11 com WebView2 (já vem no Windows 11)
- Node.js 20+ (testado com 26.13)
- Rust estável (testado com 1.99) via `rustup`
- Visual Studio Build Tools com a carga "Desenvolvimento para desktop com C++"

## Executar em desenvolvimento

```bash
npm install
```

```bash
npm run app:dev
```

Testes e verificação de tipos:

```bash
npm test
```

```bash
npm run typecheck
```

```bash
cd src-tauri && cargo test --lib
```

## Gerar o instalador

```bash
npm run app:build
```

Os arquivos gerados ficam em:
- `src-tauri/target/release/psyche.exe` — executável
- `src-tauri/target/release/bundle/nsis/Psyche_0.1.0_x64-setup.exe` — instalador (recomendado)
- `src-tauri/target/release/bundle/msi/Psyche_0.1.0_x64_en-US.msi` — instalador MSI

O instalador NSIS está em português do Brasil, com gravuras de Doré na lateral e no cabeçalho (`src-tauri/installer/`). Ele instala só para o usuário atual, sem pedir administrador, na mesma pasta de antes; reinstalar por cima preserva os dados.

O instalador não é assinado digitalmente, então o Windows SmartScreen pode exibir um aviso na primeira execução ("Mais informações" → "Executar assim mesmo").

## Onde ficam os dados

Tudo fica no seu computador, em `%APPDATA%\com.psyche.desktop\`:

| Caminho | Conteúdo |
|---|---|
| `psyche.db` | Banco SQLite com todo o conteúdo estruturado |
| `files\` | Cópias dos arquivos importados em Documentos/Tesouro |
| `covers\` | Imagens de capa importadas |
| `backups\` | Backups automáticos (`auto-*`), manuais (`manual-*`) e de segurança (`pre-restore-*`) |

O caminho exato aparece em **Configurações → Dados**, com um botão para abrir a pasta.

## Backup e restauração

- **Automático**: ao abrir o app, no máximo uma vez por dia. Retenção 7/4/12: os 7 mais recentes, o mais novo de cada uma das últimas 4 semanas e de cada um dos últimos 12 meses.
- **Teste de restauração**: depois de cada backup, a cópia é aberta só para leitura, passa por `quick_check` e tem as contagens das tabelas principais comparadas com o banco vivo. O resultado aparece em Configurações; cada backup tem um botão para testá-lo.
- **Antes de atualizar o banco**: quando uma versão nova do app traz migrações, um backup `pre-migration-vX-to-vY-*.db` é feito antes. Se ele falhar, a migração não acontece. Esses backups não entram na rotação.
- **Arquivos**: cada backup também atualiza `backups/files-store/`, uma cópia incremental de `files/` e `covers/` (só entram os arquivos novos). Ao restaurar, os arquivos que faltarem voltam de lá.
- **Manual**: Configurações → "Fazer backup agora". Use o ícone de disquete para salvar uma cópia em outro lugar (pendrive, nuvem).
- **Restaurar**: Configurações → escolha um backup (ou "Restaurar de arquivo…"). O app reinicia, guarda o banco atual em `backups/pre-restore-*.db` e coloca o backup no lugar.
- **Criptografado (opcional)**: o cadeado ao lado de cada backup salva uma cópia `.psyche-enc` protegida por senha (chave por Argon2id, cifra XChaCha20-Poly1305, no Rust). A senha nunca é guardada: **sem ela não há recuperação**. “Restaurar criptografado…” pede a senha, decifra e restaura como um backup comum.
- **Cópia completa manual**: com o app fechado, copie a pasta `%APPDATA%\com.psyche.desktop\` inteira.

Os backups são feitos com `VACUUM INTO`, que gera uma cópia consistente mesmo com o app aberto.
Gravações de várias etapas (importação de extrato, desfazer importação, parcelas, migrações, reordenações) rodam numa **transação real** pelo comando Rust `db_tx`: ou tudo é gravado, ou nada.
Ao iniciar, o app roda `PRAGMA quick_check`. Se o banco estiver danificado, nada é gravado e uma tela de recuperação oferece os backups disponíveis.

## Exportação

- **Markdown**: Configurações → "Exportar páginas". Gera uma pasta por área com metadados YAML e links internos convertidos em links relativos, compatível com Obsidian e VS Code.
- **JSON**: todos os dados estruturados (itens, tarefas, prazos, tags, relações, configurações).
- Uma página isolada pode ser exportada pelo menu "…" da página.

## Arquitetura

```
src/
  types/        modelos de domínio (Item, Task, Deadline, Tag, Relation…)
  db/           cliente SQL, migrações versionadas e repositórios (um por entidade)
  services/     ponte para o Rust (arquivos), backup, exportação, lembretes
  state/        contextos React: preferências, feedback (toasts/diálogos), abertura de entidades
  hooks/        useQuery (dados reativos), useAutosave (salvamento com debounce)
  components/   UI reutilizável: layout, capa, editor, tags, relações, busca, tarefas
  features/     páginas: home, today, week, deadlines, library, item, settings
  styles/       tokens de design (tokens.css) + camadas de estilo
src-tauri/
  src/commands.rs   comandos nativos (importar/abrir/exportar arquivos, backups, restauração)
  capabilities/     permissões mínimas da janela
tests/              testes Vitest sobre SQLite real (node:sqlite) com as mesmas migrações
```

Decisões principais:
- **Uma entidade `Item` para todas as bibliotecas**, diferenciada por `kind`. Editor, tags, busca, relações e conversão entre áreas funcionam do mesmo jeito em todo o app.
- **Relações polimórficas** numa única tabela (`a_type/a_id ↔ b_type/b_id`), ligando páginas, tarefas e prazos.
- **Busca FTS5** mantida por gatilhos SQL, que também limpam tags e relações ao excluir. Com isso o índice nunca fica inconsistente com os dados.
- **Migrações em TypeScript** compartilhadas entre app e testes, todas idempotentes.
- **Segurança**: a interface não tem acesso ao sistema de arquivos. Toda escolha de arquivo acontece em diálogos nativos abertos pelo Rust, e os caminhos guardados são validados para não sair das pastas do app (testado contra `..`, caminhos absolutos, UNC, nome vazio e links simbólicos). A CSP não permite scripts embutidos e a interface não tem acesso à internet. A única conexão do app é a cotação do Bitcoin, buscada pelo Rust (`src-tauri/src/quote.rs`) só quando você clica, em endereços fixos e sem enviar dados. Como a interface tem acesso ao SQL, um XSS seria grave: o editor só aceita os nós do seu esquema (sem imagem, iframe ou HTML bruto) e links `http(s)`, `mailto` e internos, o que é verificado por testes com cargas hostis (`tests/xss.test.ts`); um arquivo só é exibido num quadro se a assinatura `%PDF-` confirmar que é PDF.
- **Instância única**: abrir o app de novo só foca a janela existente, porque duas instâncias gravando no mesmo SQLite poderiam corromper o banco.
- **Datas locais** (`YYYY-MM-DD`) para tarefas e prazos, o que evita que itens mudem de dia por causa do fuso horário.

## Captura em uma linha

| Escrito | Vira |
|---|---|
| `pagar luz sex` | tarefa para a próxima sexta (também `hoje`, `amanhã`, `depois de amanhã`, `20/11`) |
| `ligar pro João amanhã !` | tarefa com prioridade (`!`, `!!`, `!!!`) |
| `café 12,50 #alimentação` | gasto na conta escolhida em Configurações; `#tag` com o nome de uma categoria a aplica |
| `+ bolsa 300,00` | receita |
| `? o que é tautologia` | pergunta no Conhecimento |
| `intenção: …` · `nota: …` | intenção de oração · anotação |
| qualquer outra coisa | caixa de entrada (A Triagem) |

Um número solto (“ler capítulo 3”) nunca vira dinheiro: só `R$` ou centavos com vírgula. Na dúvida, a linha vai para a Triagem.

## Tesouro: como os números são calculados

- Valores guardados em **centavos inteiros**, sem erro de arredondamento.
- **Compra no cartão** é a despesa e conta no mês da **fatura**. O **pagamento da fatura** apenas move dinheiro da conta para o cartão: não é despesa, senão a compra contaria duas vezes.
- **Transferência** entre contas próprias não é receita nem despesa.
- **Estorno/reembolso** reduz a despesa da categoria; não é receita.
- **Saldos** são estimados: saldo inicial + movimentações realizadas até hoje. Previstas aparecem à parte.
- **Fatura**: compras a partir do dia de fechamento vão para a fatura seguinte; cada parcela cai numa fatura.
- **Importação**: o arquivo original é copiado para `files\`; nada é gravado antes da revisão; possíveis duplicatas (mesmo identificador OFX, ou mesmo valor com data próxima e descrição parecida) chegam desmarcadas; um lote inteiro pode ser desfeito em Relatórios → Importações.
- **Projeção** só aparece com 3 meses completos de dados e é identificada como estimativa (média simples).

## Estudos: como funciona

- **Cronômetro**: guarda os instantes de início e de pausa, não "ticks". O tempo é sempre calculado pelo relógio do sistema e continua correto com a janela em segundo plano, ao trocar de área, ao recarregar ou ao fechar e reabrir o app. No Pomodoro só os blocos de foco contam como estudo. Ao encerrar, você confirma os minutos, anota observações e pode marcar o tópico como concluído.
- **Sessão planejada → tarefa**: a tarefa fica em `tasks` (aparece em Hoje e Semana). A sessão guarda só a referência e uma relação com a matéria. Mover a sessão move a tarefa; realizar a sessão conclui a tarefa. Não existe cópia duplicada.
- **Revisão espaçada**: SM-2 simplificado. Cada cartão tem uma facilidade (começa em 2,5) e um intervalo. *Errei* volta amanhã e reduz a facilidade; *Difícil* cresce pouco; *Bom* segue 1 → 3 dias → intervalo × facilidade; *Fácil* dá um bônus. O intervalo máximo é de 365 dias. Isso organiza a retomada do conteúdo, mas não garante a memorização.
- **FSRS (opcional)**: em Configurações → Estudos, a revisão pode usar o FSRS (biblioteca `ts-fsrs`, sem aleatoriedade e em dias inteiros). Os estados dos dois algoritmos avançam juntos; trocar reprocessa todo o histórico de revisões numa transação e muda só as próximas datas.
- **Prazos acadêmicos**: são prazos comuns (área Prazos) relacionados a uma matéria, e aparecem também no planejador.

## Orações: fontes e limites

- **Calendário litúrgico**: calculado no próprio computador ([src/lib/liturgy.ts](src/lib/liturgy.ts)). O cálculo cobre:
  - a Páscoa (cômputo gregoriano), os tempos litúrgicos e as semanas;
  - as celebrações móveis e as solenidades, festas e memórias obrigatórias do Calendário Romano Geral;
  - a precedência simplificada das Normas Universais (por exemplo, memórias na Quaresma viram comemoração e solenidades impedidas são transferidas);
  - o ciclo dominical A/B/C, o ano ferial I/II e a semana do Saltério.

  Há a opção **Brasil**, com Epifania e Ascensão no domingo e N. Sra. Aparecida, e a opção **Romano Geral**. Memórias facultativas e calendários diocesanos não estão incluídos. As solenidades que no Brasil costumam ir para o domingo (São Pedro e São Paulo, Assunção, Todos os Santos) aparecem na data própria, com um aviso.
- **Leituras e Liturgia das Horas**: não são geradas nem baixadas. O app mostra as referências do dia (ano, ciclo, Saltério) e um campo para você registrar o texto a partir de uma fonte oficial.
- **Orações tradicionais**: 14 textos de domínio público, na forma usual no Brasil, cada um com a fonte indicada ([src/content/prayers.ts](src/content/prayers.ts)). Pequenas variações de redação existem entre devocionários; use "Cópia pessoal" para ajustar. Nada foi composto para o app.
- **Rosário**: mistérios com títulos tradicionais e referências bíblicas (o texto bíblico não é reproduzido). A distribuição semanal segue a Rosarium Virginis Mariae (n. 38), como sugestão.

## Documentos: como os arquivos são guardados

- Ao importar, o arquivo é **copiado** para `files\`. O original nunca é alterado. O Rust calcula o **SHA-256** da cópia; o mesmo conteúdo já catalogado, ou o mesmo nome com o mesmo tamanho, é apontado como possível duplicata, e esses arquivos chegam desmarcados. Arquivos deixados de fora têm a cópia apagada.
- **Pastas, renomear e mover** são operações do catálogo: o arquivo guardado mantém o mesmo caminho, então relações, links e backups continuam válidos. Excluir uma pasta não apaga documentos (eles vão para "Sem pasta").
- **Três níveis de suporte**:
  - *armazenado*: todos os formatos;
  - *visualizável no app*: imagens, PDF, texto, Markdown, CSV, e DOCX/XLSX como texto extraído;
  - *indexado na busca*: texto extraído localmente de PDF com texto, DOCX, XLSX, CSV, TXT e Markdown.

  PDFs digitalizados ficam sem texto, porque não há OCR. Nenhum formato é editado pelo app; o espaço de anotações de cada documento é a página dele.
- **Verificar arquivos** confere se cada cópia guardada ainda existe. As ausentes aparecem em "Ausentes"; restaure um backup ou importe de novo.

## Anotações: cadernos, numeração e histórico

- **Caderno = categoria de anotações.** As categorias que já existiam viraram cadernos sem conversão. Excluir um caderno não apaga as páginas: elas viram **folhas soltas**. Arquivar tira o caderno da estante sem mexer nas páginas.
- **Numeração derivada da ordem.** Cada página guarda só a posição no caderno; o número exibido é calculado a partir das páginas ativas. Assim, reordenar, arquivar ou mover uma página nunca deixa buracos (“p. 1, 2, 3…”). Página nova, de qualquer ponto do app, entra no fim do caderno; mudar de caderno também a leva para o fim do novo.
- **Histórico.** Antes de gravar uma edição, o app guarda o texto anterior como versão, no máximo uma vez a cada 10 minutos por página e só se o texto mudou. Páginas criadas há menos de 10 minutos não geram versões de rascunho. “Guardar versão agora” ignora o intervalo. Cada página mantém as 50 versões mais recentes. Restaurar guarda antes o texto atual, então a restauração também pode ser desfeita. A comparação é linha a linha (maior subsequência comum).

## Limitações conhecidas

- Orações: a precedência litúrgica cobre os casos comuns, mas não todas as coincidências raras entre solenidades. Na dúvida, siga o calendário da sua diocese.

- Estudos: o aviso de fim de fase do cronômetro é uma notificação do Windows enviada pelo app aberto. Com a janela em segundo plano ele pode atrasar alguns segundos, mas o tempo registrado não é afetado. Se o app ficar fechado além do fim de uma fase, o cronômetro para ali em vez de encadear fases.

- Tesouro: não há OCR. PDFs digitalizados (sem texto) exigem digitação na revisão. A leitura de PDF é heurística (data no início da linha, valor no fim) e pode errar em layouts incomuns, por isso a revisão é obrigatória. Não há conexão bancária automática (Open Finance), propositalmente.

- Lembretes (prazos, rotina de oração, cronômetro) precisam do app em execução. Com “fechar para a bandeja” (padrão) e, se quiser, “Iniciar com o Windows”, eles disparam com a janela fechada. Se o app for encerrado pelo menu “Sair”, os vencidos aparecem na próxima abertura.
- Orações: as transferências de São Pedro e São Paulo, Assunção e Todos os Santos para o domingo, no Brasil, aparecem como aviso e não são aplicadas automaticamente, até serem conferidas com o Diretório da Liturgia da CNBB.
- Não há sincronização entre dispositivos nem recursos de IA. São extensões futuras e opcionais.
- Histórico de versões existe só nas Anotações. As demais áreas contam com as datas de criação e modificação e com os backups diários.

## Créditos das capas

Gravuras em domínio público obtidas no Wikimedia Commons: Gustave Doré (ilustrações da *Divina Comédia*, de *Paraíso Perdido* e da Bíblia) e Giovanni Battista Piranesi (*Veduta dell'Arco di Tito*, das *Vedute di Roma*); a capa de Estudos é de Rembrandt (*Fausto no seu gabinete*). Foram convertidas para tons de cinza, e a de Piranesi para sépia.

## Licença

O código do Psyché está sob a [licença MIT](LICENSE). Bibliotecas, fontes e imagens de terceiros têm as próprias licenças, listadas em [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
