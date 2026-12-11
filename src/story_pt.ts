// European Portuguese text for the story chapters, by chapter id. Same figures and sources as story.ts.
export const STORY_PT: Record<string, { kicker: string; title: string; body: string }> = {
  open: {
    kicker: "Portugal · 27–28 de janeiro de 2026", title: "Kristin",
    body: "Numa só noite, uma tempestade atravessou o centro de Portugal com as rajadas mais fortes alguma vez registadas nas suas estações, e seguiram-se semanas de chuva. Esta é essa noite e as semanas seguintes, reconstituídas hora a hora a partir de dados abertos de satélite, meteorologia, rios e cartografia de emergência. Percorra para começar.",
  },
  act1: {
    kicker: "Ato 1 · 27–28 de janeiro", title: "O vento",
    body: "Ao fim da tarde, uma depressão cava-se explosivamente ao largo da costa e atravessa o centro de Portugal antes do amanhecer.",
  },
  train: {
    kicker: "20–27 de janeiro", title: "Um comboio de tempestades",
    body: "As tempestades Ingrid (20 jan) e Joseph (25 jan) já tinham encharcado o centro de Portugal. A 24 de janeiro, o plano de cheias do Tejo estava em amarelo. A chuva forte de 26 e 27 de janeiro deixou o solo sem espaço para mais água.",
  },
  warn: {
    kicker: "ter 27 jan · 10:19", title: "Avisos vermelhos, e um nome",
    body: "O IPMA emite avisos vermelhos de vento para Porto, Aveiro e Coimbra entre as 03:00 e as 06:00 da manhã seguinte, e avisos vermelhos de agitação marítima para dez distritos costeiros. À tarde, a nova depressão recebe o nome Kristin; as rajadas previstas sobem para 160–180 km/h. Às 16:00, a Proteção Civil passa ao nível máximo de prontidão.",
  },
  bomb: {
    kicker: "ter 27 jan 21:00 → qua 28 jan 03:00", title: "Ciclogénese explosiva ao largo",
    body: "A oeste da costa, a depressão cava-se de forma explosiva. Veja a cabeça de nuvens enrolar-se num gancho enquanto a pressão desce. O L marca a pressão mínima ao nível do mar do ERA5 em cada hora; a grelha de ~30 km do ERA5 suaviza o mínimo real (cerca de 975 hPa registados à entrada em terra).",
  },
  sting: {
    kicker: "qua 28 jan · 02:49", title: "É detetado um sting jet",
    body: "O IPMA deteta um sting jet, uma faixa estreita de ar descendente sob a cabeça de nuvens, e o ponto previsto de entrada em terra a norte do Cabo Mondego, e avisa as autoridades. O aviso para Leiria passa de laranja a vermelho por volta das 04:00 (esta hora só consta de um excerto de pesquisa, não confirmado).",
  },
  peak: {
    kicker: "qua 28 jan · 05:00–05:40", title: "176 km/h, e o sensor morre",
    body: "A Base Aérea de Monte Real regista uma rajada de 176 km/h às 05:00, a última leitura antes de o anemómetro ser destruído. Na rede do próprio IPMA, o máximo é no aeródromo de Leiria: 156 km/h às 05:20. Uma estação de um parque eólico em Degracias, Soure, regista 208,8 km/h às 05:40, mas não é uma estação do IPMA e o valor não está validado. O campo colorido de rajadas do ERA5 não passa dos 130 km/h: o modelo não consegue resolver o núcleo do jato.",
  },
  forest: {
    kicker: "qua 28 jan · 05:00–06:10", title: "As florestas caem",
    body: "Atrás da frente de rajadas, caem povoamentos de pinheiro e eucalipto entre a costa da Marinha Grande e Ferreira do Zêzere. O Copernicus cartografa depois 14 803 ha de floresta danificada pelo vento nesta zona, 4447 ha com danos graves, e considera estes números conservadores; na Mata Nacional de Leiria, o ICNF contabiliza cerca de 1200 ha de pinhal adulto destruído em mais de 90 %. O momento em que cada mancha aparece é modelado: é a hora em que a rajada mais forte do ERA5 passou por ela.",
  },
  dark: {
    kicker: "qua 28 jan · 06:00", title: "Um milhão de clientes às escuras",
    body: "A E-REDES contabiliza cerca de um milhão de clientes sem eletricidade no pico. Às 06:00, o consumo nacional de eletricidade está 13–20 % abaixo de uma quarta-feira normal. Às 13:00, mais de metade dos 529 000 clientes ainda sem luz estão no distrito de Leiria.",
  },
  count: {
    kicker: "qua 28 jan · durante o dia", title: "Contar os estragos",
    body: "A autoestrada A1 é cortada perto de Fátima às 07:53; a Linha do Norte para entre Fátima e Alfarelos. Às 22:00, a Proteção Civil soma 5463 ocorrências: 3375 quedas de árvores e 1138 estruturas colapsadas. Nesse dia confirmam-se cinco mortes; o presidente da câmara da Marinha Grande diz que a cidade está sem eletricidade, água e telefones.",
  },
  rivers: {
    kicker: "qui 29 – sex 30 jan", title: "Os rios respondem",
    body: "Um dia depois do vento, chega a água. O Ceira atinge o máximo na Ponte Conraria (7,05 m) às 20:30 de 29 de janeiro. A montante, no Mondego, a Ponte Penacova chega aos 9,13 m ao fim do dia 30 de janeiro, e o registo para ao meio-dia de 31 de janeiro.",
  },
  act2: {
    kicker: "Ato 2 · 31 de janeiro – 15 de fevereiro", title: "A água",
    body: "Tempestade atrás de tempestade cai sobre um solo já encharcado. As albufeiras abrem espaço, os rios sobem e um dique cede.",
  },
  dams: {
    kicker: "sáb 31 jan – dom 1 fev", title: "As barragens abrem espaço",
    body: "A Aguieira, a grande albufeira do Mondego, liberta 82 milhões de m³ num único dia, e Castelo de Bode, no Zêzere, cerca de 97 milhões de m³: espaço para a próxima tempestade. A Leonardo recebe nome a 2 de fevereiro; a Marta segue-se a 5 de fevereiro.",
  },
  rain: {
    kicker: "20 jan – 13 fev", title: "Tempestade atrás de tempestade",
    body: "O solo já estava molhado antes da Kristin: na semana anterior, os satélites estimam cerca de 85 mm de chuva na bacia do Mondego. Depois, as tempestades sucedem-se: a Kristin, a Leonardo a 2 de fevereiro, a Marta a 5 de fevereiro, e mais dois dias de chuva a 10 e 11 de fevereiro que trazem, só eles, cerca de 85 mm, mesmo antes de o dique dos Casais ceder. De 26 de janeiro a 13 de fevereiro, a bacia do Mondego recebe em média cerca de 460 mm, a do Lis cerca de 400 mm e a do Tejo, muito maior, cerca de 195 mm. São estimativas de satélite (NASA IMERG), não corrigidas com udómetros; o ERA5 dá valores semelhantes, 430 mm para o Mondego.",
  },
  tejo: {
    kicker: "sex 6 fev · 01:00", title: "O Tejo atinge o máximo",
    body: "Em Almourol, o Tejo chega aos 11,62 m, na mesma hora do caudal máximo noticiado de 9057 m³/s. Mais a jusante, o radar de satélite mostra a lezíria em redor de Salvaterra de Magos debaixo de água a 6, 7 e 8 de fevereiro.",
  },
  breach: {
    kicker: "qua 11 fev · 17:00", title: "O dique dos Casais rompe",
    body: "Em Coimbra, o Mondego na Ponte de Santa Clara atinge o máximo de 4,32 m às 17:00, a hora em que o dique da margem direita nos Casais cede, junto à A1. A autoestrada fecha por volta das 17:45; parte do tabuleiro do viaduto colapsa mais tarde. Cerca de 3500 pessoas são retiradas dos campos baixos. No mapa de satélite seguinte, a água nova junto à rotura cobre cerca de meio quilómetro quadrado: a maior parte dos campos em redor já estava inundada a 10 de fevereiro.",
  },
  valley: {
    kicker: "12–15 fev", title: "O Baixo Mondego debaixo de água",
    body: "Os satélites radar voltam a passar a 12 e 14 de fevereiro. Cada mapa de satélite mostra um só momento. Entre eles ninguém viu a água, por isso o mapa interpola ao longo do terreno de um mapa para o seguinte; o rebordo claro é água a avançar ou a recuar. Testado escondendo um mapa e prevendo-o a partir dos vizinhos, este método é melhor do que simplesmente manter o último mapa em 5 de 6 casos. A declaração de calamidade para 68 concelhos termina às 23:59 de 15 de fevereiro.",
  },
  act3: {
    kicker: "Ato 3 · 28 de janeiro – 30 de abril", title: "A floresta",
    body: "As árvores caíram numa só noite, mas as nuvens esconderam o solo durante semanas. Os satélites levam três meses a encontrá-las.",
  },
  seen: {
    kicker: "28 jan – 30 abr", title: "Os satélites encontram as árvores caídas",
    body: "As árvores caíram numa só noite, mas as nuvens esconderam o solo durante semanas. Cada célula verde é um alerta de perturbação a partir de imagens Landsat e Sentinel-2 (Global Forest Watch), mostrado no dia em que um satélite viu a mudança pela primeira vez: alguns no início de fevereiro, a maioria entre 21 de fevereiro e 7 de março, quando o céu limpou. O mapa de danos do Copernicus por baixo foi feito com imagens recolhidas entre 22 de fevereiro e 1 de abril.",
  },
  compare: {
    kicker: "Até 30 de abril", title: "Dois mapas que não coincidem",
    body: "No fim de abril, os alertas cobrem cerca de 13 700 ha nesta zona, mas só cerca de 2300 ha ficam dentro dos 14 803 ha cartografados pelo Copernicus. O Copernicus considera o seu mapa conservador (cerca de 59 % de exatidão global); os alertas também apanham cortes rasos, o abate de recuperação que se seguiu e outras mudanças. As estimativas locais são muito mais altas do que ambos: a Câmara de Leiria falou em mais de 10 000 ha de árvores caídas só no seu concelho.",
  },
  gaps: {
    kicker: "Sobre esta reconstituição", title: "O que os dados não mostram",
    body: "Não há arquivo aberto de radar meteorológico, por isso a chuva vem de satélites (NASA IMERG Late run, cerca de 10 km, sem correção com os udómetros deste mês); o histórico das estações do IPMA só existe em relatórios, o caudal em m³/s falta na maioria das estações hidrométricas, e a estação de Penacova deixa de transmitir a 31 de janeiro. O campo de vento é a reanálise ERA5, que subestima as rajadas máximas em cerca de 30 %. A água entre mapas de satélite é interpolada, não simulada, e antes do primeiro mapa é escalada a partir da estação hidrométrica. As faixas tracejadas na linha do tempo marcam estas lacunas.",
  },
  end: {
    kicker: "27 de janeiro – 30 de abril de 2026", title: "Depois da Kristin",
    body: "Uma noite de vento, três semanas de água e três meses de satélites à procura das árvores caídas. Todos os números desta história vêm de fontes públicas; cada acontecimento no modo Explorar tem a sua própria ligação.",
  },
};
