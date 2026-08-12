// El wiki en español.
//
// Los cuerpos son HTML de confianza escrito a mano (con <b>/<table> a propósito) y se
// insertan en crudo. Todo lo demás de una página (texto de navegación, título,
// descripción, encabezado, entradilla) se renderiza como texto y se escapa, así que aquí
// va con un "&" a secas, no con "&amp;".
//
// Las cifras salen solo de `b`, para que una constante de balance retocada mueva todos los
// idiomas a la vez. numbers.test.ts detecta las cifras agrupadas escritas a mano.
//
// Los enlaces internos llevan el prefijo /es: los cuerpos son HTML en crudo, así que nadie
// los compone a partir de un idioma. i18n-routes.spec.ts comprueba que todos resuelven.
//
// Sin JSX: los tests de Playwright importan este módulo.
import { PLAY_PATH } from "../../site.js";
import type { Balance } from "../numbers.js";
import type { WikiPage } from "../../types.js";

const SUFFIX = " — Wiki de Swarm MMO";

export function wikiPages(b: Balance): WikiPage[] {
  return [
    {
      page: "getting-started",
      slug: "getting-started",
      nav: "Primeros pasos",
      title: "Primeros pasos" + SUFFIX,
      description:
        "Cómo se juega a Swarm MMO: empiezas con un sistema natal, tomas planetas sin dueño y trabajas para colapsar el agujero negro de una galaxia y ganar.",
      heading: "Primeros pasos",
      lead: "Un repaso corto del juego para quien acaba de llegar.",
      body: `
<p>Dale a <a href="${PLAY_PATH}?lang=es">Jugar</a> y apareces con un único planeta natal rodeado de planetas sin dueño. Cada planeta que tienes produce sondas con el tiempo, y las sondas son lo que usas para tomar más planetas.</p>
<h2>Tus primeros movimientos</h2>
<ol>
<li><b>Toma los planetas libres.</b> Arrastra desde tu planeta natal hasta uno sin dueño que tengas cerca y envía sondas. Cada planeta que tomas suma a tu producción, así que expándete pronto.</li>
<li><b>Vigila tus fronteras.</b> Otros jugadores aparecen cerca de ti. Que los planetas cambien de color a tu alrededor significa que alguien se está expandiendo hacia ti.</li>
<li><b>Mejora.</b> Los planetas de nivel alto producen más sondas. Ahorra y mejora los planetas que pienses mantener.</li>
</ol>
<h2>Misiones</h2>
<p>Hay tres misiones de una sola vez en la esquina inferior izquierda de la pantalla que cubren justo esos primeros movimientos. Cada una paga <b>${b.questReward} créditos</b> una vez, y el panel desaparece cuando has hecho las tres.</p>
<ol>
<li><b>Conquista un planeta.</b> Ten un segundo planeta además del natal.</li>
<li><b>Mejora un planeta.</b> Lleva cualquier planeta al nivel 2.</li>
<li><b>Conquista un sol.</b> Envía al menos ${b.superProbeCost} sondas a un sol; cada ${b.superProbeCost} se convierten en 1 supersonda al llegar (véase <a href="/es/wiki/suns">Soles</a>).</li>
</ol>
<p>El progreso se lleva en el servidor, así que sobrevive a una recarga y no depende de dónde esté la cámara. Los créditos que ganas así funcionan con una cuenta de invitado; gastarlos exige un correo verificado (véase <a href="/es/wiki/cosmetics">Créditos y skins</a>).</p>
<h2>Cómo se gana</h2>
<p>Cada galaxia tiene un <b>agujero negro</b> en su centro. En cuanto todos los soles de la galaxia sean tuyos o de tu clan, puedes tomar ese agujero negro, acumular <b>${b.collapseThreshold} megasondas</b> en él y <b>colapsarlo</b>. Un colapso destruye la galaxia entera, incluido lo que tengas tú, y sube de forma permanente la energía que produce cada sol que poseas (véase <a href="/es/wiki/prestige">Prestigio</a>). El camino completo está en <a href="/es/wiki/black-holes">Agujeros negros</a>.</p>`,
      related: ["planets", "attacking", "black-holes", "prestige", "cosmetics"],
    },
    {
      page: "planets",
      slug: "planets",
      nav: "Planetas",
      title: "Planetas, producción y mejoras" + SUFFIX,
      description:
        "Cómo funcionan los planetas en Swarm MMO: sondas por minuto, niveles de planeta, coste de las mejoras y por qué no hay límite de capacidad.",
      heading: "Planetas",
      body: `
<p>Cada planeta que tienes produce sondas cada minuto, y los niveles altos producen más: un planeta de <b>nivel 1</b> produce 1 por minuto y uno de <b>nivel 10</b>, diez. El único cuerpo que nunca produce es un <a href="/es/wiki/meteorites">meteorito</a>, que por lo mismo no se puede mejorar.</p>
<p>Un planeta lleva dos números en el color de su dueño: las sondas que tiene encima y, debajo y más pequeño, su nivel. Todos los planetas se dibujan del mismo tamaño, así que el nivel también queda marcado en el borde: ${b.maxPlanetLevel} muescas justo dentro del contorno, que se llenan en el sentido de las agujas del reloj desde arriba, una encendida en el color del dueño por nivel y el resto cortas y apagadas. Al alejarte desaparece primero el borde marcado y luego los dos números, cuando los planetas se convierten en cuadrados.</p>
<h2>Sin capacidad</h2>
<p>No hay <b>límite de capacidad</b>. El número de sondas crece sin tope y nada se pierde con el tiempo, así que un planeta puede quedarse indefinidamente sobre un montón grande.</p>
<h2>Mejorar</h2>
<p>Haz clic en uno de tus planetas para ver su información o mejorarlo. Una mejora cuesta <b>100 &times; nivel&sup2; sondas</b>: ${b.upgradeToLevel2} para el nivel 2, ${b.upgradeToLevel3} para el 3, ${b.upgradeToLevel4} para el 4 y así hasta un máximo de nivel ${b.maxPlanetLevel}. También puedes automatizar las mejoras para que un planeta suba de nivel en cuanto pueda pagarlo (véase <a href="/es/wiki/automation">Automatización</a>). Un <a href="/es/wiki/meteorites">meteorito</a> es el único planeta cuyo menú no ofrece ninguna de las dos.</p>`,
      related: ["getting-started", "attacking", "meteorites", "automation", "notifications"],
    },
    {
      page: "meteorites",
      slug: "meteorites",
      nav: "Meteoritos",
      title: "Meteoritos y créditos gratis" + SUFFIX,
      description:
        "Los meteoritos son planetas temporales en Swarm MMO. Mantén uno durante la hora que dura y paga 1 crédito, una de las cuatro formas de ganar créditos sin comprarlos.",
      heading: "Meteoritos",
      lead: "Planetas temporales que pagan un crédito a quien los tenga al final.",
      body: `
<p>En cada galaxia cae un meteorito sobre una casilla vacía cada <b>${b.meteoriteSpawnMinutes} minutos</b> y dura <b>1 hora</b>. Va marcado en ámbar en el mapa, con un anillo que se vacía mientras corre su hora y el tiempo restante escrito debajo. La marca sobrevive a todos los niveles de zoom menos al más lejano, que no dibuja más que un disco por galaxia.</p>
<h2>Tomar uno</h2>
<p>Por lo demás, un meteorito es un planeta corriente de <b>nivel 1</b>. Empieza sin dueño, se puede reforzar y atacar, y cambia de manos igual que cualquier otro planeta (véase <a href="/es/wiki/attacking">Ataque y captura</a>). No produce <b>ninguna sonda</b>: su guarnición solo cambia cuando llegan o salen enjambres, y lo que haya encima al acabar la hora desaparece con él.</p>
<p>Un meteorito <b>no se puede mejorar</b> y se queda en el nivel 1 durante su hora. No produce nada en ningún nivel, así que las sondas de una mejora no comprarían nada y luego desaparecerían con el cuerpo. El menú radial no dibuja Mejorar ni Auto para un meteorito, solo quedan Cerrar y Elegir, y las acciones de mejora del <a href="/es/wiki/command-center">Centro de mando</a> cuentan uno como sin efecto.</p>
<p>Una <a href="/es/wiki/automation">automatización de ataque</a> tampoco puede apuntar a un meteorito. Desaparece en menos de una hora, así que una automatización dirigida a uno se pasaría casi toda su vida apuntando a un planeta que ya no existe. El menú radial desactiva el botón Auto para un meteorito, y el Centro de mando rechaza una automatización dirigida a uno. Toma los meteoritos a mano.</p>
<p>Su guarnición depende de dónde caiga. Los meteoritos de la mitad exterior de una galaxia tienen <b>de 1 a 5 sondas</b> y se toman con un solo enjambre pequeño. Cerca del centro la guarnición sube, hasta <b>200 a 1.000 sondas</b> en el núcleo. Los meteoritos caen en cualquier punto del disco, así que la mayoría son de los baratos.</p>
<h2>El pago</h2>
<p>Cuando acaba la hora, quien tenga el meteorito cobra <b>${b.meteoriteReward} crédito</b> y el planeta desaparece. Un meteorito que nadie tomó, o que se volvió a quedar sin dueño, no paga nada. Los enjambres que sigan de camino hacia él se pierden con él, y nunca cuenta para tu total de planetas en la clasificación.</p>
<p>Los meteoritos son la forma constante de conseguir créditos sin comprarlos, y funcionan con una cuenta de invitado. Las otras tres fuentes gratuitas son más raras: las tres <a href="/es/wiki/getting-started">misiones</a> pagan ${b.questReward} créditos cada una una sola vez, un jugador invitado que alcance ${b.referralQualifyEnergy} de energía total paga ${b.referralReward}, y colapsar un <a href="/es/wiki/black-holes">agujero negro</a> paga ${b.collapseReward} (véase <a href="/es/wiki/cosmetics">Créditos y skins</a>). Gastar créditos sigue exigiendo un correo verificado, y los que ganas como invitado te acompañan a la cuenta con la que entres.</p>`,
      related: ["planets", "attacking", "cosmetics"],
    },
    {
      page: "attacking",
      slug: "attacking",
      nav: "Ataque y captura",
      title: "Ataque, captura y velocidad del enjambre" + SUFFIX,
      description:
        "El combate en Swarm MMO: lanza enjambres, toma planetas enemigos y sin dueño, y usa la posición de salida para controlar la velocidad del enjambre.",
      heading: "Ataque y captura",
      body: `
<p>Arrastra desde tu planeta hasta un objetivo y suelta para elegir cuántas sondas envías. Dentro de tu galaxia llega hasta la última sonda, así que <b>no hay pérdidas por el camino</b>, y cualquier objetivo está a tu alcance. Mientras arrastras, el cursor muestra el <b>tiempo de viaje</b>.</p>
<p>Apuntar a un cuerpo de <b>otra galaxia</b> es la excepción: al cruzar la frontera se destruye parte del enjambre. Cuánto depende de la galaxia <b>objetivo</b> y de nada más. El peaje baja a medida que esa galaxia se va tomando, desde todo el enjambre en una donde nadie posee un planeta hasta nada en una tomada por completo.</p>
<table>
<thead><tr><th>Planetas tomados en la galaxia objetivo</th><th>Enjambre perdido en la frontera</th></tr></thead>
<tbody>
${b.borderToll.map((row) => `<tr><td>${row.owned}%</td><td>${row.loss}%</td></tr>`).join("\n")}
</tbody>
</table>
<p>El peaje vale igual para sondas, supersondas y megasondas, y para las automatizaciones cada vez que disparan. Se mantiene al día según los planetas cambian de manos, y el disco de ataque te muestra la cifra actual antes de enviar.</p>
<p>Una galaxia donde nadie ha tomado un planeta es <b>inalcanzable</b>: cualquier envío hacia ella se rechaza, mandes lo que mandes. Son las galaxias donde aparecen los jugadores nuevos. Se llega a ellas apareciendo, no invadiendo.</p>
<p>La frontera se cobra antes de la conversión de llegada, así que las dos se suman y todos los mínimos suben con el peaje. Con el ${b.crossGalaxyAnchorLossPct}% que cobra una galaxia tomada a medias, una supersonda cuesta <b>${b.superProbeCostAtAnchor} sondas</b> y una megasonda <b>${b.megaProbeCostAtAnchor} supersondas</b>. Los envíos menores se rechazan en vez de aceptarse y perderse, y una automatización que convierte al llegar tampoco se puede fijar por debajo de esa misma cifra.</p>
<p>Por encima del mínimo, un envío se <b>recorta a lo que se convierte</b>. Las sondas que pasan de la última supersonda entera, o de la última que deja en pie el peaje, se cobrarían y se destruirían al llegar, así que se quedan en el origen: 543 sondas enviadas a un sol de tu galaxia salen como 500 y el planeta se queda con 43. Una <a href="/es/wiki/automation">automatización</a> se recorta igual, y lo que retiene cuenta para su siguiente disparo.</p>
<p>Un envío que se queda en su categoría también tiene mínimo. Una décima parte de nueve sondas se redondea a nada, así que enviar sondas a un planeta de otra galaxia, o supersondas al sol de otra galaxia, exige al menos <b>10</b>. Por debajo de eso el envío se rechaza.</p>
<h2>La velocidad depende de desde dónde lanzas</h2>
<p>La velocidad del enjambre depende de <b>desde dónde sale</b>, no de cuántas sondas lleva. Los enjambres lanzados cerca del borde de una galaxia van hasta <b>4&times;</b> la velocidad base, mientras que los que salen del centro van a tan solo <b>&frac14;&times;</b>, escalando con la distancia al centro de la galaxia. Un enjambre lento le da más tiempo de reacción al defensor.</p>
<h2>Captura</h2>
<p>Cuando tu enjambre llega a un planeta enemigo o sin dueño, sus sondas pelean con los defensores. Si al final te quedan más sondas, el planeta es tuyo. Las sondas enviadas a tus propios planetas, o a los de un aliado, los <b>refuerzan</b> en vez de atacarlos.</p>
<p>Una llegada se dibuja como una onda de choque en el color del atacante, a la escala del cuerpo donde aterrizó, así que un aterrizaje que no estabas mirando sigue viéndose en el mapa. Dura menos de un segundo y solo significa que llegó un enjambre; si el planeta cambió de manos lo dice el número que tiene encima.</p>`,
      related: ["planets", "meteorites", "suns", "strategy", "notifications"],
    },
    {
      page: "suns",
      slug: "suns",
      nav: "Soles",
      title: "Soles y supersondas" + SUFFIX,
      description:
        "Los soles son los objetivos que generan energía en Swarm MMO. Tómalos con supersondas, defiéndelos y reparte refuerzos entre ellos.",
      heading: "Soles",
      lead: "Los soles son objetivos especiales, dibujados como un disco relleno en el color de su dueño con un halo alrededor. El círculo tenue de detrás es su radio.",
      body: `
<h2>Tomar un sol</h2>
<p>Los soles se toman con <b>supersondas</b>. Arrastra desde uno de tus planetas hasta un sol y elige cuántas sondas envías. Al llegar, cada <b>${b.superProbeCost} sondas se convierten en 1 supersonda</b>, y un envío se recorta a un número entero de ellas antes de salir, así que un ataque necesita al menos ${b.superProbeCost} sondas, o ${b.superProbeCostAtAnchor} desde una galaxia tomada a medias (véase <a href="/es/wiki/attacking">Ataque y captura</a>, donde el peaje de frontera es una curva). Si lanzas desde dentro del radio de un sol aliado, la tecnología <a href="/es/wiki/energy-and-tech">Conversión</a> baja las dos cifras. Las supersondas pelean con los defensores del sol; acaba con más que el defensor y el sol es tuyo, junto con su renta de energía.</p>
<h2>Defender</h2>
<p>Las supersondas de un sol vienen <b>solo del combate</b>, porque los soles no producen ninguna por su cuenta. Refuerza un sol tuyo enviándole más supersondas. Cada ataque desgasta su guarnición, así que los soles en disputa cambian de manos tras varios ataques.</p>
<h2>Enjambres de sol</h2>
<p>También puedes pasar supersondas de un sol tuyo a otro. Se comportan como enjambres normales: la velocidad depende de dónde esté el sol de origen dentro de su galaxia, y pelean al llegar. Dentro de una galaxia llega hasta la última supersonda. Dirigido a un sol de otra galaxia, el reparto paga el mismo peaje de frontera que cualquier otro enjambre, así que espera a tener lo justo para aterrizar una: 10 supersondas contra una galaxia tomada a medias, más contra una más vacía (véase <a href="/es/wiki/attacking">Ataque y captura</a>). Arrastra de un sol tuyo a otro sol para lanzar.</p>`,
      related: ["energy-and-tech", "black-holes", "prestige", "attacking", "notifications"],
    },
    {
      page: "black-holes",
      slug: "black-holes",
      nav: "Agujeros negros",
      title: "Agujeros negros y prestigio" + SUFFIX,
      description:
        "El agujero negro del centro de una galaxia es el final de partida de Swarm MMO. Conquista todos sus soles, acumula megasondas y colápsalo a cambio de prestigio permanente.",
      heading: "Agujeros negros y prestigio",
      lead: "En el centro de cada galaxia hay un agujero negro. Colapsar uno es el final de partida, y destruye la galaxia que conquistaste para llegar hasta él.",
      body: `
<p>El agujero negro es un disco negro rodeado de arcos de materia que cae, con la rejilla oscurecida a su alrededor. Sigue viéndose aunque te alejes, tiene una guarnición de <b>megasondas</b> y empieza sin dueño. En el zoom más lejano es lo único que queda: la galaxia entera se dibuja como un disco del color de su dueño.</p>
<h2>Atacar</h2>
<p>Arrastra desde uno de tus <b>soles</b> hasta un agujero negro para enviar supersondas. Al llegar, cada <b>${b.megaProbeCost} supersondas se convierten en 1 megasonda</b>, y un envío se recorta a un número entero de ellas antes de salir, así que un ataque necesita al menos ${b.megaProbeCost} supersondas. Las megasondas pelean con la guarnición del agujero negro igual que en una pelea por un sol. Acaba con más que el defensor y el agujero negro es tuyo. Puedes atacar el agujero negro de cualquier galaxia, incluso desde otra, donde el peaje de frontera sube el mínimo: <b>${b.megaProbeCostAtAnchor} supersondas</b> contra una galaxia tomada a medias, y más contra una más vacía.</p>
<p>Si tienes el agujero negro, tanto un ataque contra él como su desenlace aparecen en tu <b>registro</b>, en un grupo que puedes silenciar aparte de los ataques a planetas y soles (ver <a href="/es/wiki/notifications">Registro y notificaciones</a>).</p>
<h2>Colapsar</h2>
<p>Hacen falta dos condiciones antes de poder colapsar un agujero negro tuyo:</p>
<ul>
<li><b>Todos los soles de la galaxia</b> tienen que ser tuyos o de un aliado de clan. Los soles de otros jugadores cuentan en tu contra, y los que no tienen dueño también.</li>
<li>Tiene que haber <b>${b.collapseThreshold} megasondas</b> de guarnición en el agujero negro. Refuérzalo enviando más supersondas; cada ataque enemigo desgasta la guarnición.</li>
</ul>
<p>Cuando se cumplen las dos, haz clic en el agujero negro y elige <b>Colapsar</b>.</p>
<h2>Prestigio</h2>
<p>Colapsar no paga energía. En su lugar da un nivel de <b>prestigio</b> permanente: cada sol tuyo, en cualquier punto del universo, produce para siempre <b>una energía más por minuto</b>. También paga <b>${b.collapseReward} créditos</b>. Las dos cosas se las lleva solo el jugador que colapsa el agujero negro. Lo que vale un nivel y lo que te cuesta el colapso está en <a href="/es/wiki/prestige">Prestigio</a>.</p>
<p>Un colapso borra la galaxia entera, incluidos todos los planetas y soles que tengas <em>tú</em> allí. Como hacía falta conquistar la galaxia para poder llegar, la mayor parte de lo destruido es tuyo, y tu renta baja hasta que reconstruyas.</p>
<p>Las galaxias no se reinician por temporizador: aparecen nuevas a medida que las existentes se llenan, y una colapsada libera su sitio.</p>`,
      related: ["prestige", "suns", "energy-and-tech", "clans", "notifications"],
    },
    {
      page: "prestige",
      slug: "prestige",
      nav: "Prestigio",
      title: "Prestigio" + SUFFIX,
      description:
        `El prestigio es el progreso permanente de Swarm MMO. Cada galaxia que colapsas suma 1 energía por minuto a cada sol que tengas, en cualquier punto del universo, y paga ${b.collapseReward} créditos.`,
      heading: "Prestigio",
      lead: "El prestigio es la mitad duradera de lo que paga un colapso de galaxia. Sube la energía que produce cada sol tuyo, de forma permanente y en todas partes.",
      body: `
<p>Ganas un nivel de prestigio cada vez que colapsas un <a href="/es/wiki/black-holes">agujero negro</a>. Un sol pasa entonces a producirte <b>1 + tu nivel de prestigio</b> de energía por minuto: 1 antes del primer colapso, 2 después, 3 tras el segundo. No hay tope de niveles, y el bono se aplica a todos los soles que tengas, no solo a los de la galaxia que colapsaste.</p>
<p>Ese mismo colapso paga además <b>${b.collapseReward} créditos</b>. Los créditos compran cosmética y el Centro de mando, nunca sondas ni producción, y sobreviven al colapso como todo lo demás de tu cuenta. Véase <a href="/es/wiki/cosmetics">Créditos y skins</a>.</p>
<h2>Conseguir un nivel</h2>
<p>Un colapso exige que el agujero negro sea tuyo con <b>${b.collapseThreshold} megasondas</b> de guarnición, y que todos los soles de la galaxia sean tuyos o de un aliado de clan. El camino completo está en <a href="/es/wiki/black-holes">Agujeros negros</a>; las supersondas que hacen falta, en <a href="/es/wiki/suns">Soles</a>.</p>
<h2>Lo que vale un nivel</h2>
<table>
<thead><tr><th>Prestigio</th><th>Energía por sol y minuto</th><th>Renta con 20 soles</th></tr></thead>
<tbody>
<tr><td>0</td><td>1</td><td>20 / min</td></tr>
<tr><td>1</td><td>2</td><td>40 / min</td></tr>
<tr><td>2</td><td>3</td><td>60 / min</td></tr>
<tr><td>5</td><td>6</td><td>120 / min</td></tr>
<tr><td>10</td><td>11</td><td>220 / min</td></tr>
</tbody>
</table>
<p>Cada nivel suma la misma energía por sol, así que los primeros son los que más pesan: el primer colapso duplica tu ritmo, el segundo añade un 50% sobre eso y el décimo, un 10%. Lo que mantiene interesantes los niveles altos es el árbol tecnológico, donde subir una sola tecnología hasta el nivel ${b.maxTechLevel} cuesta ${b.techRunTotal} de energía (véase <a href="/es/wiki/energy-and-tech">Energía y tecnología</a>).</p>
<h2>Lo que cuesta un colapso</h2>
<p>El colapso borra la galaxia: todos sus planetas y soles, los tuyos incluidos, junto con sus automatizaciones. Lo que tengas en otras galaxias queda intacto, y nadie sale del juego. Si el colapso te deja sin nada, puedes reconstruir desde lo que tengas en otra parte o usar <b>Empezar de nuevo</b> en el panel de cuenta para un sistema natal nuevo. El prestigio, tu saldo de energía, los niveles de tecnología, los créditos y las skins van con tu cuenta y sobreviven de todos modos.</p>
<p>Que un colapso te cueste renta depende de cuántos de tus soles estaban en esa galaxia. Con prestigio 0 el ritmo pasa de 1 a 2, así que puedes perder hasta <b>la mitad</b> de tus soles y seguir ganando más que antes. Con prestigio 1 el punto de equilibrio es un tercio de tus soles, con prestigio 2 un cuarto, y se va estrechando. La producción de sondas se lleva el golpe peor: los planetas ya no están, y solo volver a expandirse los recupera.</p>
<h2>Prestigio en un clan</h2>
<p>Los soles aliados cuentan para el requisito, así que un <a href="/es/wiki/clans">clan</a> puede conquistar una galaxia entre todos, pero el nivel de prestigio va al único jugador que colapsa el agujero negro. Los clanes suelen turnarse quién tiene el agujero negro entre un colapso y el siguiente.</p>
<h2>Dónde se ve</h2>
<p>Tu nivel y el ritmo que sale de él están en el panel de <b>Tecnología</b>, al lado de tu saldo de energía. La ficha de otro jugador muestra <b>Galaxias colapsadas</b> en cuanto tiene una. La confirmación del colapso te dice el ritmo antes y después antes de que te comprometas.</p>`,
      related: ["black-holes", "energy-and-tech", "clans", "suns"],
    },
    {
      page: "energy-and-tech",
      slug: "energy-and-tech",
      nav: "Energía y tecnología",
      title: "Energía y mejoras tecnológicas" + SUFFIX,
      description:
        "La energía es la moneda de investigación de Swarm MMO y sale de los soles. Gástala en cinco mejoras que refuerzan planetas y enjambres cerca de soles aliados.",
      heading: "Energía y mejoras tecnológicas",
      body: `
<h2>Energía</h2>
<p>La energía es tu moneda de investigación personal, y los soles son su única fuente: cada sol tuyo suma <b>1 de energía por minuto</b> a tu saldo, que se ve en el panel de <b>Tecnología</b>. Colapsar el <a href="/es/wiki/black-holes">agujero negro</a> de una galaxia no paga energía directamente; lo que hace es subir ese ritmo de forma permanente en uno por sol (véase <a href="/es/wiki/prestige">Prestigio</a>). Un jugador que haya colapsado dos galaxias gana, por tanto, 3 de energía por minuto por cada sol que tenga. La energía nunca se comparte dentro de un clan: cada uno gasta la suya.</p>
<h2>Mejoras tecnológicas</h2>
<p>Gasta energía en el panel de <b>Tecnología</b> en cinco mejoras. Cada una llega hasta el <b>nivel ${b.maxTechLevel}</b>, pero el precio sube deprisa, así que los últimos niveles son un objetivo a largo plazo para quien ya ha colapsado galaxias, no algo que se termine. Las mejoras solo ayudan a planetas y enjambres dentro del radio de un sol tuyo o de un aliado de clan; fuera del radio de un sol aliado no hay bono.</p>
<ul>
<li><b>Velocidad (+1%/nivel):</b> los enjambres que salen de planetas reforzados van más rápido.</li>
<li><b>Construcción (+0,5%/nivel):</b> los planetas reforzados producen sondas más deprisa.</li>
<li><b>Defensa (+1%/nivel):</b> cuando atacan a un planeta reforzado, su guarnición cuenta más.</li>
<li><b>Resistencia (0,5%/nivel):</b> cuando un planeta reforzado aguanta un ataque, esa parte de las sondas que habría perdido sobrevive.</li>
<li><b>Conversión (0,5%/nivel):</b> convertir supersondas cuesta esa proporción menos cuando el enjambre salió cerca de un sol aliado, así que en el nivel ${b.maxTechLevel} una cuesta 50 sondas en vez de ${b.superProbeCost}. El mínimo que tiene que reunir un ataque a un sol baja con ella. Una automatización mantiene el mínimo sin descuento de ${b.superProbeCost}: dispara mientras esté puesta, y perder el sol que da el descuento la dejaría quemando toda la producción del planeta a intervalos.</li>
</ul>
<p>Un nivel de tecnología cuesta <b>100 &times; el cuadrado del nivel que compras</b>, en energía: ${b.techCostLevel1} para el nivel 1, ${b.techCostLevel2} para el 2, ${b.techCostLevel3} para el 3, ${b.techCostLevel5} para el 5 y ${b.techCostMaxLevel} para el ${b.maxTechLevel}. Llegar al nivel ${b.maxTechLevel} en una tecnología cuesta ${b.techRunTotal} de energía en total, así que lo que paga la mitad alta del árbol es un flujo constante de soles con prestigio. (No lo confundas con el coste de mejora de un <a href="/es/wiki/planets">planeta</a>, que se paga en sondas y se cuenta desde el nivel que dejas.)</p>`,
      related: ["suns", "prestige", "black-holes", "cosmetics"],
    },
    {
      page: "clans",
      slug: "clans",
      nav: "Clanes",
      title: "Clanes y alianzas" + SUFFIX,
      description:
        "Crea un clan en Swarm MMO o únete a uno. Los miembros son aliados cuyos planetas refuerzas en vez de atacar, y sus soles cuentan para colapsar una galaxia.",
      heading: "Clanes",
      body: `
<p>Crea un clan desde el panel de clan, o acepta la invitación de otro jugador. Los miembros del clan cuentan como <b>aliados</b>, así que los enjambres enviados a sus planetas los refuerzan en vez de atacarlos. El líder del clan lleva las invitaciones y puede expulsar a miembros.</p>
<p>Colapsar el <a href="/es/wiki/black-holes">agujero negro</a> de una galaxia exige tener <b>todos sus soles</b>, y los soles de tus compañeros de clan cuentan para eso. Un clan toma una galaxia mucho más deprisa que alguien en solitario, y una galaxia disputada es difícil de tomar de otro modo.</p>
<p>El nivel de <a href="/es/wiki/prestige">prestigio</a> que da un colapso va solo al miembro que colapsa el agujero negro, no al clan entero. Los clanes suelen turnarse: quien tiene el agujero negro se apunta el nivel, y otra persona toma la galaxia siguiente.</p>`,
      related: ["black-holes", "prestige", "strategy", "energy-and-tech", "notifications"],
    },
    {
      page: "strategy",
      slug: "strategy",
      nav: "Estrategia y mapas",
      title: "Selección múltiple y mapas estratégicos" + SUFFIX,
      description:
        "Maneja muchos planetas a la vez con la selección múltiple, y lee los mapas estratégico y logístico para ver amenazas y huecos en Swarm MMO.",
      heading: "Estrategia y mapas",
      body: `
<h2>Selección múltiple</h2>
<p>Puedes dar órdenes a varios de tus planetas a la vez.</p>
<p><b>Formar una selección:</b> haz clic en uno de tus planetas y elige la acción <b>Seleccionar</b> para añadirlo, y repite en más planetas para seguir sumando. También puedes dibujar un marco: activa <b>Marco</b> en la esquina inferior derecha (o pulsa <b>B</b>) y arrastra sobre el vacío, lo que también funciona con pantalla táctil. Un marco sustituye la selección; con Mayús pulsada se suma a ella. El botón Marco tiene un tercer estado para eso, ya que Mayús no se puede mantener en una pantalla táctil: tocarlo recorre apagado, sustituir, sumar, y en <b>sumar</b> cada marco se añade a lo ya seleccionado. <b>Ctrl y arrastrar</b> (o Cmd y arrastrar) dibuja el mismo marco sin activar el modo, y siempre suma.</p>
<p>El indicador de arriba en el centro dice cuántos hay seleccionados, y <b>Limpiar</b> debajo vacía la selección; hacer clic en el vacío o pulsar <b>Escape</b> hace lo mismo. Mientras hay una selección activa, poner el cursor sobre un cuerpo dibuja una línea hacia él desde cada origen seleccionado, con lo que llegaría y cuánto tardaría.</p>
<p><b>Actuar sobre la selección:</b> haz clic en un planeta enemigo o sin dueño, o en un sol, para atacarlo desde <b>todos</b> los planetas seleccionados a la vez. El porcentaje que elijas se envía desde cada uno, y mantener ESPACIO en su lugar fija la <b>automatización de ataque</b> para todo el grupo. Los demás botones del indicador actúan sobre cada planeta seleccionado: <b>Mejorar</b> sube el nivel de todos los que puedan pagarlo, <b>Auto</b> alterna la automejora y <b>SinAuto</b> borra sus automatizaciones de ataque. Los soles funcionan igual con su propia selección, y planetas y soles no se pueden seleccionar a la vez.</p>
<h2>Niveles de zoom</h2>
<p>Alejarse quita detalle en tres pasos. Primero, planetas y soles se vuelven cuadrados y aparecen los botones de mapa. Más lejos, los planetas dejan de dibujarse y solo quedan soles, agujeros negros y meteoritos, cada uno a unos pocos píxeles, de modo que una galaxia se lee como un grupo de puntos. En el extremo, una galaxia es un solo disco relleno del color de quien tenga su agujero negro, gris si sigue sin dueño, y no se dibuja nada más. Una galaxia colapsada deja un trozo de rejilla vacío.</p>
<h2>Mapas</h2>
<p><b>Mapa táctico:</b> con el zoom alejado, recolorea los objetos según la relación (azul tú, verde aliados, rojo enemigos), dibuja líneas de ataque y hace parpadear cualquier planeta o sol que esté siendo atacado. Los discos de galaxia toman esos mismos tres colores.</p>
<p><b>Mapa logístico:</b> con el zoom alejado, dibuja tus líneas de suministro y hace parpadear tus planetas sin automatización.</p>
<p>Cambia entre los mapas Normal, Táctico y Logístico con los botones de la esquina inferior derecha mientras estás alejado. Los tres son gratuitos.</p>`,
      related: ["controls", "automation", "attacking"],
    },
    {
      page: "automation",
      slug: "automation",
      nav: "Automatización",
      title: "Automatización" + SUFFIX,
      description:
        "Automatiza ataques, refuerzos a soles y mejoras en Swarm MMO para que tu imperio siga creciendo y reforzándose mientras no estás.",
      heading: "Automatización",
      body: `
<p><b>Automatización de ataque:</b> uno de tus planetas manda lo que tiene contra un objetivo cada vez que llega a un umbral que tú eliges. Una automatización se recorta a lo que se convierte, igual que un envío hecho a mano, así que lo que queda por encima de la última conversión entera se queda en el origen y cuenta para el siguiente disparo. El rango va de <b>${b.thresholdMin} a ${b.thresholdMax} sondas</b>, tanto para objetivos planeta como sol, porque las sondas enviadas a un sol se convierten en supersondas al llegar. Un reparto que cruza una frontera de galaxia paga el peaje cada vez que dispara, así que allí el mínimo sube con él, a <b>${b.thresholdMinAtAnchor}</b> contra una galaxia tomada a medias. Se monta manteniendo ESPACIO mientras arrastras, o desde el menú radial: activa <b>Auto</b>, arrastra el disco para elegir el umbral y suelta. Un <a href="/es/wiki/meteorites">meteorito</a> no puede ser objetivo de una automatización: caduca en menos de una hora, así que el botón Auto sale desactivado para uno.</p>
<p><b>Automatización de ataque de sol:</b> lo mismo para soles. Un sol de origen pasa sus supersondas a otro sol en cuanto tiene alguna, lo que va bien para llevar refuerzos hacia el frente. Apuntado a un sol de otra galaxia espera a tener la carga más pequeña que sobrevive a la frontera, que son <b>10</b> contra una galaxia tomada a medias. Apuntado a un agujero negro dispara al llegar a un umbral que eliges (${b.thresholdMin} a ${b.thresholdMax} supersondas, o ${b.thresholdMinAtAnchor} a ${b.thresholdMax} si el agujero negro está en una galaxia tomada a medias), que se convierten en megasondas al llegar. Contra una galaxia donde nadie ha tomado un planeta no se puede fijar ninguno de los dos.</p>
<p><b>Automatización de mejora:</b> un planeta se mejora solo en cuanto tiene sondas de sobra, así que tu imperio sigue creciendo mientras no estás. No se puede poner en un <a href="/es/wiki/meteorites">meteorito</a>, que nunca se puede mejorar.</p>
<p><b>Las ráfagas de acciones están limitadas.</b> El servidor limita cuántas acciones puede lanzar una cuenta en poco tiempo. Seleccionar un grupo y actuar sobre él cuenta como una acción, no una por cuerpo, así que un recuadro sobre cien planetas cuesta lo mismo que un solo clic. Jugando normal nunca se llega al límite; el tráfico automatizado sí. Al saltar, las acciones se rechazan unos segundos, y cada vez que vuelve a saltar la espera es más larga. La cuenta atrás sale abajo en el mapa. Las automatizaciones de arriba no se ven afectadas: corren en el servidor y no te cuestan nada.</p>`,
      related: ["planets", "strategy", "controls", "meteorites"],
    },
    {
      page: "controls",
      slug: "controls",
      nav: "Controles",
      title: "Controles y atajos de teclado" + SUFFIX,
      description:
        "Lista completa de controles de Swarm MMO: gestos de ratón, teclas de envío rápido, selección por marco, atajos de automatización, gestos táctiles y movimiento de cámara y zoom.",
      heading: "Controles y atajos",
      body: `
<table>
<thead><tr><th>Entrada</th><th>Acción</th></tr></thead>
<tbody>
<tr><td>Arrastrar planeta</td><td>Lanzar enjambre</td></tr>
<tr><td>Arrastrar planeta &rarr; sol</td><td>Atacar sol (${b.superProbeCost} sondas = 1 supersonda)</td></tr>
<tr><td>Mantener 1-9 + arrastrar</td><td>Envío rápido del 10%-90%</td></tr>
<tr><td>Mantener 0 + arrastrar</td><td>Envío rápido del 100%</td></tr>
<tr><td>Mantener ESPACIO + arrastrar</td><td>Fijar automatización de ataque</td></tr>
<tr><td>Clic en planeta propio</td><td>Menú de planeta (mejorar / auto / seleccionar)</td></tr>
<tr><td>Seleccionar en el menú</td><td>Añadir planeta o sol a la selección</td></tr>
<tr><td>Botón Marco, o B</td><td>Modo marco: arrastra sobre el vacío para seleccionar. B lo enciende y lo apaga; el botón recorre apagado, sustituir, sumar</td></tr>
<tr><td>Mayús + arrastrar marco</td><td>Sumar el marco a la selección en vez de sustituirla</td></tr>
<tr><td>Ctrl / Cmd + arrastrar</td><td>Marco sin activar el modo</td></tr>
<tr><td>Arrastrar sol</td><td>Lanzar enjambre de sol</td></tr>
<tr><td>Arrastrar sol &rarr; agujero negro</td><td>Atacar agujero negro (${b.megaProbeCost} supersondas = 1 megasonda)</td></tr>
<tr><td>Clic en sol propio</td><td>Menú de sol (seleccionar)</td></tr>
<tr><td>Clic en agujero negro propio</td><td>Menú de agujero negro (colapsar con ${b.collapseThreshold} megasondas y todos los soles de la galaxia en tus manos o las de un aliado)</td></tr>
<tr><td>Escape</td><td>Cerrar el menú abierto; otra vez, vaciar la selección</td></tr>
<tr><td>WASD / flechas</td><td>Mover la cámara</td></tr>
<tr><td>Rueda / + / -</td><td>Acercar / alejar</td></tr>
<tr><td>Arrastrar el vacío</td><td>Mover la cámara</td></tr>
<tr><td>Borde de la pantalla</td><td>Mover la cámara mientras arrastras un enjambre</td></tr>
</tbody>
</table>

<h2>Táctil</h2>
<p>Todas las acciones se alcanzan con el dedo. Las teclas modificadoras no, así que en el móvil
el dial de envío hace lo que en un ordenador hace una tecla: arrastra de tu planeta al objetivo
y suelta sin modificador, y el dial abre con el arco de porcentaje, una marca
<b>lo conquista</b> justo en el envío que toma el objetivo, y un botón <b>Auto</b> que convierte
el arrastre en una automatización.</p>
<table>
<thead><tr><th>Gesto</th><th>Acción</th></tr></thead>
<tbody>
<tr><td>Tocar un cuerpo</td><td>Su menú, o el objetivo de un envío en grupo si tienes una selección</td></tr>
<tr><td>Arrastrar desde tu planeta</td><td>Lanzar enjambre; suelta en el objetivo para abrir el dial</td></tr>
<tr><td>Arrastrar el vacío</td><td>Mover la cámara</td></tr>
<tr><td>Pinza con dos dedos</td><td>Zoom, anclado entre los dedos</td></tr>
<tr><td>Marca <b>lo conquista</b></td><td>Enviar justo lo necesario para tomar el objetivo (lo que hace mantener C)</td></tr>
<tr><td>Botón <b>Auto</b></td><td>Fijar automatización de ataque y arrastrar el dial para el umbral (lo que hace mantener ESPACIO)</td></tr>
<tr><td>Botón Marco</td><td>Tócalo para recorrer apagado, sustituir, sumar. <b>Sumar</b> es el trabajo de Mayús en un teclado: cada marco se suma a la selección en vez de sustituirla</td></tr>
<tr><td>Botón Más</td><td>Ayuda, clasificación, clan, tecnología y aspectos, que salen de la barra en una pantalla estrecha</td></tr>
</tbody>
</table>`,
      related: ["strategy", "automation", "getting-started", "notifications"],
    },
    {
      page: "notifications",
      slug: "notifications",
      nav: "Registro y notificaciones",
      title: "Registro y notificaciones" + SUFFIX,
      description:
        "El registro de Swarm MMO anota lo que ha pasado en tus planetas, soles y agujeros negros. Agrupa las suscripciones, silencia lo que no quieras y activa las notificaciones push.",
      heading: "Registro y notificaciones",
      lead: "El registro anota lo que ha pasado en los cuerpos que tienes, y de qué se te avisa.",
      body: `
<p>El icono de la campana en la barra superior abre el <b>registro</b>. Lista los sucesos en los cuerpos que tienes, del más reciente al más antiguo, y lleva un punto mientras haya algo sin leer. El servidor guarda tus últimas <b>${b.logsKept}</b> entradas y borra las más viejas a partir de ahí.</p>
<p>Al pulsar una entrada la cámara se mueve al cuerpo del que habla. Las entradas de clan y los resúmenes del Centro de Mando no llevan posición, así que pulsarlas no hace nada.</p>
<h2>Suscripciones</h2>
<p>La sección <b>Suscripciones</b>, arriba en el panel, elige qué sucesos se anotan. Tiene cinco grupos:</p>
<ul>
<li><b>Planetas:</b> atacado, conquistado, perdido, reforzado y un ataque en camino hacia uno de los tuyos.</li>
<li><b>Soles:</b> los mismos cinco para los <a href="/es/wiki/suns">soles</a>.</li>
<li><b>Agujeros negros:</b> los mismos cinco para los <a href="/es/wiki/black-holes">agujeros negros</a>, aparte de planetas y soles porque perder uno te cuesta la galaxia.</li>
<li><b>Clan:</b> invitaciones, entrar y ser expulsado (ver <a href="/es/wiki/clans">Clanes</a>).</li>
<li><b>Otros:</b> un <a href="/es/wiki/meteorites">meteorito</a> que paga, una invitación que paga y una línea por cada tirada del <a href="/es/wiki/command-center">Centro de Mando</a>.</li>
</ul>
<p>Cada grupo tiene un interruptor que silencia o devuelve todo lo suyo de una vez, y una cuenta de cuántas de sus entradas están activas. Abre un grupo para ajustar sus entradas una por una.</p>
<p>Silenciar impide que el servidor anote el suceso: no llega al panel y no manda notificación. Las entradas ya guardadas quedan ocultas mientras el tipo está silenciado y vuelven cuando lo reactivas. Lo que pasó entretanto no está.</p>
<h2>Notificaciones push</h2>
<p>Debajo de las suscripciones hay un interruptor de <b>notificaciones push</b>, en los navegadores que las admiten. Con él activo, cada suceso anotado llega además como notificación en ese dispositivo, con el mismo título y texto que muestra el panel. Es por dispositivo: activarlo en el móvil deja el ordenador como estaba. Un tipo silenciado no manda nada, así que la lista de suscripciones es también la de notificaciones.</p>`,
      related: ["controls", "attacking", "black-holes", "clans"],
    },
    {
      page: "cosmetics",
      slug: "cosmetics",
      nav: "Créditos y skins",
      title: "Créditos y skins" + SUFFIX,
      description:
        "Los créditos son la moneda premium opcional de Swarm MMO para skins y colores. Cómpralos, gánalos con meteoritos, misiones y colapsos, o consíguelos invitando a otros jugadores.",
      heading: "Créditos y skins",
      body: `
<p>Los <b>créditos</b> se compran en el panel Personalizar (el icono de la paleta), se ganan manteniendo un <a href="/es/wiki/meteorites">meteorito</a> durante su hora, se ganan una vez con cada una de las tres <a href="/es/wiki/getting-started">misiones</a> a ${b.questReward} créditos cada una, se ganan invitando a otros jugadores (más abajo), o se ganan colapsando un <a href="/es/wiki/black-holes">agujero negro</a>, que paga ${b.collapseReward}. Los créditos compran cosmética y herramientas para llevar un imperio que ya tienes. Nunca dan sondas, producción ni fuerza de combate. Gástalos en:</p>
<ul>
<li><b>Skins:</b> aspectos animados para tus planetas, soles y enjambres que ve todo el mundo. Míralos en vivo antes de comprar y luego equípalos.</li>
<li><b>Color:</b> recolorea tu imperio (50 créditos por cambio).</li>
<li><b>Reiniciar mejoras:</b> desde el panel de Tecnología, recupera toda la energía gastada en tecnología y vuelve al nivel 0 (500 créditos).</li>
<li><b><a href="/es/wiki/command-center">Centro de mando:</a></b> selecciona planetas, soles y agujeros negros por condición y aplica una acción a todos (${b.commandCentreCredits} créditos por ${b.commandCentreDays} días).</li>
</ul>
<h2>Enlaces de invitación</h2>
<p>El panel Personalizar también tiene tu enlace de invitación, <code>swarm-mmo.com/?ref=CODE</code>. Cuando alguien abre una cuenta nueva por tu enlace y alcanza <b>${b.referralQualifyEnergy} de energía total</b>, te llevas <b>${b.referralReward} créditos</b>. No hay límite de invitaciones por las que te pueden pagar.</p>
<p>La energía sale de los soles a 1 por sol y minuto, así que ${b.referralQualifyEnergy} de energía total son unas 17 horas manteniendo uno. La recompensa llega bastante después de que la persona se registre, y solo si se queda. En ese mismo panel ves a cuánta gente has invitado y cuántas invitaciones han pagado.</p>
<p>El enlace funciona sin cuenta verificada, y la recompensa también: los créditos entran en tu saldo igualmente. Gastarlos exige un correo verificado, como con los créditos de cualquier origen.</p>`,
      related: ["meteorites", "energy-and-tech", "getting-started", "command-center"],
    },
    {
      page: "command-center",
      slug: "command-center",
      nav: "Centro de mando",
      title: "Centro de mando" + SUFFIX,
      description:
        "El Centro de mando es un panel de alquiler de Swarm MMO que selecciona planetas, soles y agujeros negros por condición y aplica una acción a todos los que coincidan.",
      heading: "Centro de mando",
      lead:
        "Un constructor de consultas para un imperio demasiado grande para ir haciendo clic. Eliges un tipo, apilas filtros, eliges una acción y la aplicas a todo lo que coincida.",
      body: `
<p>El Centro de mando cuesta <b>${b.commandCentreCredits} créditos por ${b.commandCentreDays} días</b> y exige una cuenta verificada. Se abre desde el icono de los deslizadores de la barra superior. Renovarlo antes de que se acabe suma ${b.commandCentreDays} días a lo que quede en vez de reiniciar el periodo. Las automatizaciones que hayas montado con él siguen funcionando cuando caduca la suscripción; lo único que se cierra es el panel.</p>
<p>El panel se abre sin alquilarlo. Los tipos, los filtros, las acciones y los recuentos funcionan todos, así que puedes montar una consulta y leer lo que haría antes de pagar nada. Aplicar es la parte que activa el alquiler.</p>

<h2>Selección</h2>
<p>Un tipo cada vez: <b>planetas</b>, <b>soles</b> o <b>agujeros negros</b>. Planetas y soles cubren los tuyos. Los agujeros negros cubren todos los del mundo, incluidos los sin dueño y los hostiles, así que el panel sirve además para encontrarlos. Cambiar de tipo descarta cualquier filtro o acción que no valga para el nuevo.</p>

<h2>Filtro</h2>
<p>Los filtros se combinan con Y. Todos ellos:</p>
<ul>
<li><b>Todos los tipos:</b> sondas por encima o por debajo de un número; en una galaxia dada; a cierta distancia de un punto.</li>
<li><b>Planetas:</b> nivel por encima, por debajo o exactamente un número; en el nivel máximo (${b.maxPlanetLevel}); por debajo del máximo; puede pagar su mejora (100 &times; nivel&sup2; sondas, y nunca un <a href="/es/wiki/meteorites">meteorito</a>); tiene o no tiene automejora; tiene o no tiene automatización de sondas; inactivo, o sea ninguna de las dos; dentro o fuera del radio de un sol aliado (${b.sunRadius} unidades de rejilla); bajo ataque.</li>
<li><b>Planetas y soles:</b> la automatización apunta al mismo escalón o al de arriba; su umbral está por encima o por debajo de un número. Estos tres necesitan al lado el filtro de "tiene automatización".</li>
<li><b>Soles:</b> tiene o no tiene automatización de supersondas; más de N planetas tuyos dentro del radio del sol.</li>
<li><b>Agujeros negros:</b> tuyos, sin dueño o en manos ajenas; listos para colapsar; tu control de soles igual o por encima de un porcentaje.</li>
</ul>
<p>Los filtros de galaxia y distancia nombran un sitio en vez de un número, así que los rellena un botón y no el teclado. <b>Selección del mapa</b> lee el único planeta o sol seleccionado en el mapa. El segundo botón lee la vista: <b>Centro de la vista</b> pone el centro del filtro de distancia en mitad de la pantalla, y <b>Galaxia a la vista</b> toma la galaxia cuyo centro esté más cerca. Al añadir cualquiera de los dos filtros se rellena desde la selección si la hay y desde la vista si no. La distancia va en unidades de rejilla, la misma unidad en la que se mide el radio de ${b.sunRadius} de un sol.</p>
<p>El panel rechaza combinaciones que ningún cuerpo podría cumplir, como "tiene automejora" junto con "no tiene automejora", o un rango como "sondas &gt; 900" con "sondas &lt; 400".</p>

<h2>Acción</h2>
<p>Una acción por pasada.</p>
<ul>
<li><b>Planetas:</b> activar o quitar la automejora; subir un nivel; subir hasta donde alcance; quitar la automatización de sondas; automatizar hacia el sol aliado más cercano con un umbral de ${b.thresholdMin} a ${b.thresholdMax}; automatizar hacia un objetivo elegido en el mapa; enviar un porcentaje de sondas al sol aliado más cercano; enviar un porcentaje a un objetivo elegido; enviar un porcentaje al planeta sin dueño más cercano; enviar un porcentaje al sol sin dueño más cercano.</li>
<li><b>Soles:</b> automatizar hacia el agujero negro de la galaxia con un umbral de ${b.thresholdMin} a ${b.thresholdMax}; automatizar hacia un sol elegido; quitar la automatización de supersondas; enviar un porcentaje de la guarnición al agujero negro de la galaxia; enviar un porcentaje a un sol elegido; enviar un porcentaje al sol sin dueño más cercano.</li>
<li><b>Todos los tipos:</b> seleccionar en el mapa lo que coincida, lo que se lo pasa a la barra de selección de siempre.</li>
</ul>
<p>Los agujeros negros no tienen acción en bloque. Colapsar una galaxia sigue siendo un único clic deliberado sobre esa galaxia.</p>
<p>Las dos acciones sobre "objetivo elegido" toman el único planeta o sol que esté seleccionado en el mapa. Las acciones por cuerpo resuelven un objetivo distinto para cada uno: cada planeta busca su propio sol aliado más cercano o su propio vecino sin dueño más cercano, y cada sol alimenta el agujero negro de su propia galaxia.</p>
<p>Las tres acciones sobre objetivos sin dueño son las que expanden. Cada cuerpo busca el planeta o el sol sin dueño más cercano de su propia galaxia y dispara contra él. Cuestan más CPU que cualquier otra cosa del panel.</p>

<h2>CPU</h2>
<p>Aplicar un comando gasta CPU. La reserva llega a <b>${b.cpuMax}</b> y se rellena a <b>${b.cpuRegenPerMin} por minuto</b>, así que una reserva vacía vuelve a estar llena en ${b.cpuFullMinutes} minutos. La barra encima de Aplicar muestra lo que queda y lo que costaría el comando que tienes delante.</p>
<p>El precio es por cuerpo que la acción cambia de verdad, y cada acción tiene su propia tarifa:</p>
<ul>
<li><b>${b.cpuCostFlag} CPU:</b> poner o quitar la automejora, quitar una automatización, subir un nivel.</li>
<li><b>${b.cpuCostRelay} CPU:</b> subir hasta donde alcance, y montar cualquier automatización.</li>
<li><b>${b.cpuCostSend} CPU:</b> enviar sondas o supersondas a un sol aliado, a un objetivo elegido o a un agujero negro.</li>
<li><b>${b.cpuCostNeutralPlanet} CPU:</b> enviar al planeta sin dueño más cercano. Una reserva llena da para ${b.cpuNeutralPlanetsPerPool}.</li>
<li><b>${b.cpuCostNeutralSun} CPU:</b> enviar al sol sin dueño más cercano, desde un planeta o desde un sol.</li>
</ul>
<p>Los cuerpos que la acción deja en paz no cuestan nada, así que pasar "poner la automejora" por un imperio una segunda vez sale gratis. Aplicar se rechaza cuando el comando entero no cabe en la reserva: se ejecuta todo o nada, y el panel dice cuánto falta y cuánto hay que esperar. Un comando más grande que una reserva llena hay que acotarlo con un filtro.</p>

<h2>Cifras antes de aplicar</h2>
<p>El pie dice <b>coinciden</b>, <b>cambiarán</b> y <b>omitidos</b>. Coinciden es cuántos cuerpos pasan los filtros. Cambiarán deja fuera aquellos a los que la acción no les haría nada, como poner la automejora en un planeta que ya la tiene, o cualquier acción de mejora sobre un meteorito. Omitidos cuenta los envíos cuya carga quedaría por debajo del mínimo de conversión: las sondas se convierten ${b.superProbeCost}:1 en supersondas en un sol y las supersondas ${b.megaProbeCost}:1 en megasondas en un agujero negro, así que todo lo que no llegue a una unidad entera llega como nada. Un objetivo elegido en otra galaxia sube todos esos mínimos según el peaje de esa galaxia, y los cuerpos que no alcancen la cifra mayor también se omiten. Si eliges un objetivo en una galaxia donde nadie ha tomado un planeta, se omiten todos los cuerpos, porque esa frontera no la cruza nada. El mínimo se calcula por planeta, así que uno que salga desde dentro del radio de un sol aliado se lleva el mismo descuento de <a href="/es/wiki/energy-and-tech">Conversión</a> que tendría en un envío a mano. Aplicar se desactiva cuando no cambiaría nada.</p>

<h2>Imperios grandes</h2>
<p>Una orden se ejecuta en tandas de hasta 200 cambios y sigue sola hasta llegar al final de tus cuerpos. Los filtros se vuelven a comprobar en cada tanda contra el número de sondas del momento, así que un planeta que gaste sus sondas por el camino se trata tal como esté en ese instante. Cuando la pasada termina, cae una línea en tu registro.</p>
<p>Pulsar Aplicar cuenta como una acción contra el límite de ráfagas que describe la página de <a href="/es/wiki/automation">automatización</a>, por muchos cuerpos que la orden acabe tocando, y una pasada ya en marcha nunca se corta por ello.</p>`,
      related: ["automation", "planets", "suns", "cosmetics"],
    },
  ];
}
