/**
 * Orações tradicionais embutidas (somente leitura). São textos de domínio público, na forma
 * usual no Brasil. Pequenas variações de redação existem entre devocionários e regiões; por isso
 * cada oração traz a fonte e o usuário pode fazer uma cópia pessoal para ajustar.
 *
 * Só entram aqui orações cuja redação é amplamente estabelecida. Nada foi composto para o app.
 */
export const PRAYER_CATEGORIES = [
  ["tradicionais", "Orações tradicionais"],
  ["manha", "Orações da manhã"],
  ["noite", "Orações da noite"],
  ["estudos", "Antes dos estudos"],
  ["agradecimento", "Agradecimento"],
  ["suplica", "Súplica"],
  ["penitenciais", "Penitenciais"],
  ["marianas", "Marianas"],
  ["santos", "Aos santos e anjos"],
  ["falecidos", "Pelos falecidos"],
  ["ocasioes", "Ocasiões específicas"],
  ["pessoais", "Minhas orações"],
] as const;

export type PrayerCategory = (typeof PRAYER_CATEGORIES)[number][0];

export const CATEGORY_LABEL = Object.fromEntries(PRAYER_CATEGORIES) as Record<PrayerCategory, string>;

export interface BuiltinPrayer {
  key: string;
  title: string;
  categories: PrayerCategory[];
  text: string;
  source: string;
}

const TRAD = "Oração tradicional da Igreja, na forma usual no Brasil.";

export const PRAYERS: BuiltinPrayer[] = [
  {
    key: "sinal-da-cruz",
    title: "Sinal da Cruz",
    categories: ["tradicionais", "manha", "noite"],
    text: "Pelo sinal da Santa Cruz, livrai-nos, Deus, Nosso Senhor, dos nossos inimigos.\nEm nome do Pai, e do Filho, e do Espírito Santo. Amém.",
    source: TRAD,
  },
  {
    key: "pai-nosso",
    title: "Pai-Nosso",
    categories: ["tradicionais"],
    text:
      "Pai nosso que estais nos céus, santificado seja o vosso nome; venha a nós o vosso reino; seja feita a vossa vontade, assim na terra como no céu.\n" +
      "O pão nosso de cada dia nos dai hoje; perdoai-nos as nossas ofensas, assim como nós perdoamos a quem nos tem ofendido; e não nos deixeis cair em tentação, mas livrai-nos do mal. Amém.",
    source: "Oração do Senhor (Mt 6,9-13; Lc 11,2-4), na forma usual no Brasil.",
  },
  {
    key: "ave-maria",
    title: "Ave-Maria",
    categories: ["tradicionais", "marianas"],
    text:
      "Ave, Maria, cheia de graça, o Senhor é convosco; bendita sois vós entre as mulheres, e bendito é o fruto do vosso ventre, Jesus.\n" +
      "Santa Maria, Mãe de Deus, rogai por nós, pecadores, agora e na hora de nossa morte. Amém.",
    source: "Primeira parte: Lc 1,28.42. Oração tradicional, na forma usual no Brasil.",
  },
  {
    key: "gloria",
    title: "Glória ao Pai",
    categories: ["tradicionais"],
    text: "Glória ao Pai, e ao Filho, e ao Espírito Santo. Como era no princípio, agora e sempre. Amém.",
    source: TRAD,
  },
  {
    key: "credo",
    title: "Creio (Símbolo dos Apóstolos)",
    categories: ["tradicionais"],
    text:
      "Creio em Deus Pai todo-poderoso, criador do céu e da terra. E em Jesus Cristo, seu único Filho, nosso Senhor, que foi concebido pelo poder do Espírito Santo; nasceu da Virgem Maria; padeceu sob Pôncio Pilatos, foi crucificado, morto e sepultado; desceu à mansão dos mortos; ressuscitou ao terceiro dia; subiu aos céus, está sentado à direita de Deus Pai todo-poderoso, donde há de vir a julgar os vivos e os mortos.\n" +
      "Creio no Espírito Santo, na santa Igreja Católica, na comunhão dos santos, na remissão dos pecados, na ressurreição da carne, na vida eterna. Amém.",
    source: "Símbolo dos Apóstolos, na forma usual no Brasil.",
  },
  {
    key: "o-meu-jesus",
    title: "Ó meu Jesus (Oração de Fátima)",
    categories: ["tradicionais", "suplica"],
    text: "Ó meu Jesus, perdoai-nos, livrai-nos do fogo do inferno; levai as almas todas para o céu e socorrei principalmente as que mais precisarem.",
    source: "Oração ensinada em Fátima (1917), rezada ao fim de cada dezena do Rosário.",
  },
  {
    key: "salve-rainha",
    title: "Salve-Rainha",
    categories: ["marianas", "tradicionais"],
    text:
      "Salve, Rainha, Mãe de misericórdia, vida, doçura e esperança nossa, salve! A vós bradamos, os degredados filhos de Eva; a vós suspiramos, gemendo e chorando neste vale de lágrimas. Eia, pois, advogada nossa, esses vossos olhos misericordiosos a nós volvei; e, depois deste desterro, mostrai-nos Jesus, bendito fruto do vosso ventre. Ó clemente, ó piedosa, ó doce sempre Virgem Maria.\n" +
      "Rogai por nós, santa Mãe de Deus, para que sejamos dignos das promessas de Cristo. Amém.",
    source: "Antífona mariana Salve Regina (séc. XI), na forma usual no Brasil.",
  },
  {
    key: "angelus",
    title: "Ângelus",
    categories: ["marianas", "manha", "ocasioes"],
    text:
      "O Anjo do Senhor anunciou a Maria.\n— E ela concebeu do Espírito Santo.\nAve, Maria…\n\n" +
      "Eis aqui a serva do Senhor.\n— Faça-se em mim segundo a vossa palavra.\nAve, Maria…\n\n" +
      "E o Verbo se fez carne.\n— E habitou entre nós.\nAve, Maria…\n\n" +
      "Rogai por nós, santa Mãe de Deus.\n— Para que sejamos dignos das promessas de Cristo.\n\n" +
      "Oremos: Infundi, Senhor, como vos pedimos, a vossa graça em nossas almas, para que nós, que pela anunciação do Anjo viemos ao conhecimento da encarnação de Jesus Cristo, vosso Filho, por sua paixão e morte de cruz sejamos conduzidos à glória da ressurreição. Pelo mesmo Cristo, Senhor nosso. Amém.",
    source: "Oração tradicional, rezada às 6h, 12h e 18h (no Tempo Pascal substitui-se pelo Regina Coeli).",
  },
  {
    key: "lembrai-vos",
    title: "Lembrai-vos (Memorare)",
    categories: ["marianas", "suplica"],
    text:
      "Lembrai-vos, ó piíssima Virgem Maria, que nunca se ouviu dizer que algum daqueles que têm recorrido à vossa proteção, implorado a vossa assistência e reclamado o vosso socorro, fosse por vós desamparado. Animado eu, pois, com igual confiança, a vós, ó Virgem entre todas singular, como a Mãe recorro, de vós me valho e, gemendo sob o peso dos meus pecados, me prostro a vossos pés. Não desprezeis as minhas súplicas, ó Mãe do Verbo de Deus humanado, mas dignai-vos de as ouvir propícia e de me alcançar o que vos rogo. Amém.",
    source: "Oração tradicional atribuída a São Bernardo de Claraval, na forma usual no Brasil.",
  },
  {
    key: "vinde-espirito-santo",
    title: "Vinde, Espírito Santo",
    categories: ["estudos", "tradicionais"],
    text:
      "Vinde, Espírito Santo, enchei os corações dos vossos fiéis e acendei neles o fogo do vosso amor.\n" +
      "— Enviai o vosso Espírito, e tudo será criado.\n— E renovareis a face da terra.\n\n" +
      "Oremos: Ó Deus, que instruístes os corações dos vossos fiéis com a luz do Espírito Santo, concedei-nos que no mesmo Espírito saibamos o que é reto e gozemos sempre de suas consolações. Por Cristo, Senhor nosso. Amém.",
    source: "Oração tradicional ao Espírito Santo, rezada também antes do estudo e do trabalho.",
  },
  {
    key: "santo-anjo",
    title: "Santo Anjo do Senhor",
    categories: ["santos", "manha", "noite"],
    text: "Santo Anjo do Senhor, meu zeloso guardador, se a ti me confiou a piedade divina, sempre me rege, me guarda, me governa e me ilumina. Amém.",
    source: TRAD,
  },
  {
    key: "sao-miguel",
    title: "Oração a São Miguel Arcanjo",
    categories: ["santos", "suplica"],
    text:
      "São Miguel Arcanjo, defendei-nos no combate; sede o nosso refúgio contra as maldades e ciladas do demônio. Ordene-lhe Deus, instantemente o pedimos; e vós, príncipe da milícia celeste, pela virtude divina, precipitai no inferno a Satanás e aos outros espíritos malignos que andam pelo mundo para perder as almas. Amém.",
    source: "Oração composta pelo Papa Leão XIII (1886), na forma usual no Brasil.",
  },
  {
    key: "ato-de-contricao",
    title: "Ato de contrição",
    categories: ["penitenciais", "noite"],
    text: "Meu Deus, eu me arrependo de todo o coração de vos ter ofendido, porque sois tão bom e amável. Prometo, com a vossa graça, esforçar-me para ser bom. Meu Jesus, misericórdia!",
    source: "Uma das formas breves do ato de contrição, comum na catequese no Brasil. Há outras redações igualmente válidas.",
  },
  {
    key: "eterno-descanso",
    title: "Eterno descanso",
    categories: ["falecidos"],
    text: "Dai-lhes, Senhor, o eterno descanso, entre os esplendores da luz perpétua. Descansem em paz. Amém.",
    source: "Oração tradicional pelos fiéis defuntos (Requiem aeternam), na forma usual no Brasil.",
  },
];

export const prayerByKey = (key: string) => PRAYERS.find((p) => p.key === key);

/** Sugestão do dia: rotação determinística pela data entre as orações da biblioteca embutida. */
export function prayerOfTheDay(date: string): BuiltinPrayer {
  const [y, m, d] = date.split("-").map(Number);
  const dayIndex = Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
  const pool = PRAYERS.filter((p) => !["sinal-da-cruz", "gloria", "o-meu-jesus"].includes(p.key));
  return pool[dayIndex % pool.length];
}
