// Das deutsche Wiki.
//
// Die Fliesstexte sind vertrauenswürdiges, von Hand geschriebenes HTML (absichtliche
// <b>/<table>) und werden roh eingesetzt. Alles andere auf einer Seite - Navigationstext,
// Titel, Beschreibung, Überschrift, Vorspann - wird als Text gerendert und escaped, steht
// hier also mit einem einfachen "&", nicht mit "&amp;".
//
// Zahlen kommen ausschliesslich aus `b`, damit eine geänderte Balance-Konstante alle
// Sprachen zugleich bewegt. Von Hand getippte gruppierte Zahlen fängt numbers.test.ts ab.
//
// Interne Links tragen das /de-Präfix: die Fliesstexte sind rohes HTML, also baut sie
// niemand aus einer Locale zusammen. i18n-routes.spec.ts prüft, dass jeder davon auflöst.
//
// Ohne JSX: die Playwright-Specs importieren dieses Modul.
import { PLAY_PATH } from "../../site.js";
import type { Balance } from "../numbers.js";
import type { WikiPage } from "../../types.js";

const SUFFIX = " — Swarm MMO Wiki";

export function wikiPages(b: Balance): WikiPage[] {
  return [
    {
      page: "getting-started",
      slug: "getting-started",
      nav: "Einstieg",
      title: "Einstieg" + SUFFIX,
      description:
        "So spielst du Swarm MMO: mit einem Heimatsystem starten, herrenlose Planeten nehmen und darauf hinarbeiten, das Schwarze Loch einer Galaxie kollabieren zu lassen.",
      heading: "Einstieg",
      lead: "Ein kurzer Überblick über das Spiel für neue Spieler.",
      body: `
<p>Drück auf <a href="${PLAY_PATH}?lang=de">Spielen</a>, und du startest mit einem einzelnen Heimatplaneten, umgeben von herrenlosen Planeten. Jeder Planet, der dir gehört, produziert mit der Zeit Sonden, und mit Sonden nimmst du weitere Planeten ein.</p>
<h2>Deine ersten Züge</h2>
<ol>
<li><b>Nimm die Herrenlosen.</b> Zieh von deinem Heimatplaneten auf einen herrenlosen in der Nähe und schick Sonden. Jeder Planet, den du nimmst, erhöht deine Produktion, also expandiere früh.</li>
<li><b>Achte auf deine Grenzen.</b> Andere Spieler starten in deiner Nähe. Planeten, die um dich herum die Farbe wechseln, heissen, dass jemand in deine Richtung expandiert.</li>
<li><b>Werte auf.</b> Planeten höherer Stufe produzieren mehr Sonden. Spar an und werte die Planeten auf, die du halten willst.</li>
</ol>
<h2>Quests</h2>
<p>Drei einmalige Quests stehen unten links am Bildschirmrand und decken genau diese ersten Züge ab. Jede zahlt einmalig <b>${b.questReward} Credits</b>, und das Panel verschwindet, sobald alle drei erledigt sind.</p>
<ol>
<li><b>Erobere einen Planeten.</b> Besitze einen zweiten Planeten neben deinem Heimatplaneten.</li>
<li><b>Werte einen Planeten auf.</b> Bring irgendeinen Planeten auf Stufe 2.</li>
<li><b>Erobere eine Sonne.</b> Schick mindestens ${b.superProbeCost} Sonden auf eine Sonne; je ${b.superProbeCost} werden bei der Ankunft zu 1 Supersonde (siehe <a href="/de/wiki/suns">Sonnen</a>).</li>
</ol>
<p>Der Fortschritt wird auf dem Server geführt, übersteht also ein Neuladen und hängt nicht davon ab, wo die Kamera steht. So verdiente Credits funktionieren auf einem Gastkonto; um sie auszugeben, braucht es eine bestätigte E-Mail (siehe <a href="/de/wiki/cosmetics">Credits &amp; Skins</a>).</p>
<h2>Wie du gewinnst</h2>
<p>Jede Galaxie hat ein <b>Schwarzes Loch</b> in ihrem Kern. Sobald jede Sonne der Galaxie dir oder deinem Clan gehört, kannst du dieses Schwarze Loch einnehmen, dort <b>${b.collapseThreshold} Megasonden</b> anhäufen und es <b>kollabieren</b> lassen. Ein Kollaps zerstört die ganze Galaxie, deinen eigenen Besitz eingeschlossen, und erhöht dauerhaft die Energie, die jede Sonne in deinem Besitz produziert (siehe <a href="/de/wiki/prestige">Prestige</a>). Den ganzen Weg beschreibt <a href="/de/wiki/black-holes">Schwarze Löcher</a>.</p>`,
      related: ["planets", "attacking", "black-holes", "prestige", "cosmetics"],
    },
    {
      page: "planets",
      slug: "planets",
      nav: "Planeten",
      title: "Planeten, Produktion & Upgrades" + SUFFIX,
      description:
        "Wie Planeten in Swarm MMO funktionieren: Sondenproduktion pro Minute, Planetenstufen, Upgrade-Kosten, und warum es keine Kapazitätsgrenze gibt.",
      heading: "Planeten",
      body: `
<p>Jeder Planet in deinem Besitz produziert jede Minute Sonden, höhere Stufen mehr: ein Planet auf <b>Stufe 1</b> produziert 1 pro Minute, einer auf <b>Stufe 10</b> zehn. Der einzige Körper, der nie produziert, ist ein <a href="/de/wiki/meteorites">Meteorit</a>, der sich aus demselben Grund nicht aufwerten lässt.</p>
<p>Ein Planet trägt zwei Zahlen in der Farbe seines Besitzers: die Sonden, die auf ihm stehen, und darunter kleiner seine Stufe. Alle Planeten werden gleich gross gezeichnet, die Stufe steht deshalb auch am Rand: ${b.maxPlanetLevel} Kerben knapp innerhalb der Umrandung, von oben im Uhrzeigersinn gefüllt, je Stufe eine in der Farbe des Besitzers, die übrigen kurz und blass. Beim Hinauszoomen verschwindet zuerst die Anzeige am Rand, dann beide Zahlen, sobald Planeten zu Quadraten werden.</p>
<h2>Keine Kapazität</h2>
<p>Es gibt <b>keine Kapazitätsgrenze</b>. Sondenzahlen wachsen unbegrenzt und nichts verfällt, ein Planet kann also beliebig lange auf einem grossen Vorrat sitzen.</p>
<h2>Aufwerten</h2>
<p>Klick einen deiner Planeten an, um seine Infos zu sehen oder ihn aufzuwerten. Ein Upgrade kostet <b>100 &times; Stufe&sup2; Sonden</b>: ${b.upgradeToLevel2} für Stufe 2, ${b.upgradeToLevel3} für Stufe 3, ${b.upgradeToLevel4} für Stufe 4 und so weiter, bis höchstens Stufe ${b.maxPlanetLevel}. Du kannst Upgrades auch automatisieren, sodass sich ein Planet selbst aufwertet, sobald er es sich leisten kann (siehe <a href="/de/wiki/automation">Automatisierung</a>). Ein <a href="/de/wiki/meteorites">Meteorit</a> ist der einzige Planet, dessen Menü beides nicht anbietet.</p>`,
      related: ["getting-started", "attacking", "meteorites", "automation", "notifications"],
    },
    {
      page: "meteorites",
      slug: "meteorites",
      nav: "Meteoriten",
      title: "Meteoriten & Gratis-Credits" + SUFFIX,
      description:
        "Meteoriten sind zeitlich begrenzte Planeten in Swarm MMO. Halte einen die Stunde lang, die er besteht, und er zahlt 1 Credit, eine von vier Arten, Credits ohne Kauf zu verdienen.",
      heading: "Meteoriten",
      lead: "Zeitlich begrenzte Planeten, die dem einen Credit zahlen, der sie am Ende hält.",
      body: `
<p>In jeder Galaxie landet alle <b>${b.meteoriteSpawnMinutes} Minuten</b> ein Meteorit auf einem leeren Feld und bleibt <b>1 Stunde</b>. Er ist auf der Karte bernsteinfarben markiert, mit einem Ring, der sich leert, während seine Stunde abläuft, und der Restzeit darunter. Die Markierung überlebt jede Zoomstufe ausser der weitesten, die nichts als eine Scheibe pro Galaxie zeichnet.</p>
<h2>Einen einnehmen</h2>
<p>Ein Meteorit ist sonst weitgehend ein gewöhnlicher Planet auf <b>Stufe 1</b>. Er startet herrenlos, lässt sich verstärken und angreifen und wechselt den Besitzer wie jeder andere Planet (siehe <a href="/de/wiki/attacking">Angriff &amp; Einnahme</a>). Er produziert keine <b>Sonden</b>: seine Garnison ändert sich nur, wenn Schwärme ankommen oder abfliegen, und was am Ende der Stunde auf ihm steht, verschwindet mit ihm.</p>
<p>Ein Meteorit <b>lässt sich nicht aufwerten</b> und bleibt seine Stunde lang auf Stufe 1. Er produziert auf keiner Stufe etwas, die Sonden eines Upgrades würden also nichts einbringen und dann mit dem Körper verschwinden. Das Radialmenü zeichnet für einen Meteoriten weder Aufwerten noch Auto, es bleiben Schliessen und Wählen, und die Upgrade-Aktionen der <a href="/de/wiki/command-center">Kommandozentrale</a> zählen einen als wirkungslos.</p>
<p>Auch eine <a href="/de/wiki/automation">Angriffsautomatik</a> kann keinen Meteoriten anvisieren. Er ist innerhalb der Stunde weg, eine Automatik auf ihn würde also den grössten Teil ihres Lebens auf einen Planeten zielen, den es nicht mehr gibt. Das Radialmenü blendet seinen Auto-Knopf für einen Meteoriten aus, und die Kommandozentrale lehnt eine Automatik auf einen ab. Nimm einen Meteoriten von Hand.</p>
<p>Seine Garnison hängt davon ab, wo er landet. Meteoriten in der äusseren Hälfte einer Galaxie halten <b>1 bis 5 Sonden</b> und lassen sich mit einem einzigen kleinen Schwarm nehmen. Näher am Kern steigt die Garnison, bis auf <b>200 bis 1.000 Sonden</b> im Zentrum. Meteoriten landen überall in der Scheibe, die meisten sind also von der billigen Sorte.</p>
<h2>Die Auszahlung</h2>
<p>Ist die Stunde um, wird der Besitzer des Meteoriten mit <b>${b.meteoriteReward} Credit</b> bezahlt, und der Planet verschwindet. Ein Meteorit, den niemand genommen hat, oder einer, der wieder herrenlos wurde, zahlt nichts. Schwärme, die noch zu ihm unterwegs sind, gehen mit ihm verloren, und er zählt nie zu deiner Planetenzahl auf der Rangliste.</p>
<p>Meteoriten sind der stetige Weg zu Credits ohne Kauf, und sie funktionieren auf einem Gastkonto. Die anderen drei Gratisquellen sind seltener: die drei <a href="/de/wiki/getting-started">Quests</a> zahlen je einmalig ${b.questReward} Credits, ein eingeladener Spieler, der ${b.referralQualifyEnergy} Energie insgesamt erreicht, zahlt ${b.referralReward}, und ein kollabiertes <a href="/de/wiki/black-holes">Schwarzes Loch</a> zahlt ${b.collapseReward} (siehe <a href="/de/wiki/cosmetics">Credits &amp; Skins</a>). Zum Ausgeben braucht es weiterhin eine bestätigte E-Mail, und als Gast verdiente Credits wandern mit in das Konto, in das du dich einloggst.</p>`,
      related: ["planets", "attacking", "cosmetics"],
    },
    {
      page: "attacking",
      slug: "attacking",
      nav: "Angriff & Einnahme",
      title: "Angriff, Einnahme & Schwarmgeschwindigkeit" + SUFFIX,
      description:
        "Kampf in Swarm MMO: Schwärme starten, feindliche und herrenlose Planeten einnehmen und die Startposition nutzen, um die Schwarmgeschwindigkeit zu steuern.",
      heading: "Angriff & Einnahme",
      body: `
<p>Zieh von deinem Planeten auf ein Ziel und lass los, um zu wählen, wie viele Sonden mitfliegen. Innerhalb deiner Galaxie kommt jede Sonde an, es gibt also <b>keinen Verlust unterwegs</b>, und jedes Ziel ist erreichbar. Während du ziehst, zeigt der Cursor die <b>Flugzeit</b>.</p>
<p>Ein Ziel in einer <b>anderen Galaxie</b> ist die Ausnahme: ein Teil des Schwarms wird beim Grenzübertritt zerstört. Wie viel, hängt an der <b>Zielgalaxie</b> und an sonst nichts. Der Zoll sinkt, je mehr diese Galaxie eingenommen ist, von allem bei einer, in der niemand einen Planeten besitzt, bis auf nichts bei einer vollständig eingenommenen.</p>
<table>
<thead><tr><th>Eingenommene Planeten in der Zielgalaxie</th><th>An der Grenze verlorener Schwarm</th></tr></thead>
<tbody>
${b.borderToll.map((row) => `<tr><td>${row.owned}%</td><td>${row.loss}%</td></tr>`).join("\n")}
</tbody>
</table>
<p>Der Zoll gilt für Sonden, Supersonden und Megasonden gleichermassen, und für Automatiken bei jedem Feuern. Er wird nachgeführt, während Planeten den Besitzer wechseln, und das Angriffsrad zeigt dir den aktuellen Wert, bevor du schickst.</p>
<p>Eine Galaxie, in der niemand einen Planeten eingenommen hat, ist <b>unerreichbar</b>: jeder Start dorthin wird abgelehnt, egal was du schickst. In solche Galaxien starten neue Spieler. Man kommt dorthin durch Starten, nicht durch Einmarschieren.</p>
<p>Die Grenze wird vor der Umwandlung bei der Ankunft abgezogen, beides kommt also zusammen und jede Untergrenze steigt mit dem Zoll. Bei den ${b.crossGalaxyAnchorLossPct}%, die eine halb eingenommene Galaxie verlangt, kostet eine Supersonde <b>${b.superProbeCostAtAnchor} Sonden</b> und eine Megasonde <b>${b.megaProbeCostAtAnchor} Supersonden</b>. Kleinere Starts werden abgelehnt statt angenommen und verloren, und eine Automatik, die bei der Ankunft umwandelt, lässt sich ebenfalls nicht unter denselben Wert setzen.</p>
<p>Oberhalb der Untergrenze wird ein Versand auf das <b>gekürzt, was umgewandelt wird</b>. Sonden über die letzte volle Supersonde hinaus, oder über die letzte, die der Zoll stehen lässt, würden abgebucht und bei der Ankunft vernichtet, sie bleiben also an der Quelle: 543 Sonden auf eine Sonne in deiner Galaxie starten als 500, und der Planet behält 43. Eine <a href="/de/wiki/automation">Automatik</a> wird genauso gekürzt, und was sie zurückbehält, zählt zum nächsten Feuern.</p>
<p>Auch ein Start, der in seiner Stufe bleibt, hat eine Untergrenze. Ein Zehntel von neun Sonden rundet auf nichts, Sonden auf einen Planeten in einer anderen Galaxie oder Supersonden auf die Sonne einer anderen Galaxie brauchen also mindestens <b>10</b>. Darunter wird der Start abgelehnt.</p>
<h2>Die Geschwindigkeit hängt vom Startort ab</h2>
<p>Die Schwarmgeschwindigkeit hängt davon ab, <b>wo der Schwarm startet</b>, nicht davon, wie viele Sonden er trägt. Schwärme vom Rand einer Galaxie fliegen mit bis zu <b>4&times;</b> der Grundgeschwindigkeit, Schwärme aus dem tiefen Kern mit nur <b>&frac14;&times;</b>, abgestuft nach Abstand zum Galaxienzentrum. Ein langsamer Schwarm gibt dem Verteidiger mehr Zeit zu reagieren.</p>
<h2>Einnahme</h2>
<p>Erreicht dein Schwarm einen feindlichen oder herrenlosen Planeten, kämpfen seine Sonden gegen die Verteidiger. Bleiben dir am Ende mehr Sonden, gehört der Planet dir. Gleichstand geht an den Verteidiger, für eine Einnahme braucht es also die Garnison plus eins. Sonden auf eigene Planeten oder die eines Verbündeten <b>verstärken</b> diese stattdessen.</p>
<p>Zu schlagen ist die Garnison bei der <b>Ankunft</b>, nicht die, die beim Start auf dem Planeten steht. Ein Verteidiger auf Stufe 10 macht die ganze Flugzeit über 10 Sonden pro Minute. <a href="/de/wiki/energy-and-tech">Verteidigung</a> hebt die Schwelle weiter: im Radius einer Sonne, die ihr Besitzer hält, zählt die Garnison eines Planeten <b>1% mehr pro Stufe</b>, auf Stufe 100 also doppelt.</p>
<p>Das Senderad markiert diese Zahl. Ziehst du von einem einzelnen Planeten, zeigt das Rad eine helle Marke mit der Aufschrift <b>nimmt es ein</b> bei genau der Menge, die das Ziel erobert, Garnisonswachstum und Verteidigung eingerechnet; lass auf der Marke los, und genau so viele Sonden fliegen, keine mehr. Die Marke gilt nur für eine einzelne Quelle. Mehrere Schwärme kommen als getrennte Gefechte an, und <a href="/de/wiki/energy-and-tech">Zähigkeit</a> gibt dem Verteidiger nach jedem einen Teil seiner Verluste zurück, ein Gruppenangriff hat also keine einzelne Zahl zum Markieren.</p>
<p>Hältst du beim Ziehen <b>C</b>, fliegt dieselbe Menge, ohne dass sich das Rad öffnet, genauso wie eine gehaltene Ziffer diesen Prozentsatz schickt. Solange du die Taste hältst, zeigt der Cursor die Zahl an. Gegen eine Garnison, die du nicht überbieten kannst, zeigt er stattdessen, was du bräuchtest, und beim Loslassen fliegt nichts.</p>
<p>Eine Ankunft wird als Druckwelle in der Farbe des Angreifers gezeichnet, skaliert auf den getroffenen Körper, sodass auch eine Landung sichtbar ist, auf die du nicht geachtet hast. Sie dauert weniger als eine Sekunde und heisst nur, dass ein Schwarm angekommen ist; ob der Planet den Besitzer gewechselt hat, sagt die Zahl auf ihm.</p>`,
      related: ["planets", "meteorites", "suns", "strategy", "notifications"],
    },
    {
      page: "suns",
      slug: "suns",
      nav: "Sonnen",
      title: "Sonnen & Supersonden" + SUFFIX,
      description:
        "Sonnen sind die energieerzeugenden Ziele in Swarm MMO. Nimm sie mit Supersonden ein, verteidige sie und leite Verstärkung zwischen ihnen weiter.",
      heading: "Sonnen",
      lead: "Sonnen sind besondere Ziele, gezeichnet als gefüllte Scheibe in der Farbe ihres Besitzers mit einem Hof darum. Der schwach getönte Kreis dahinter ist ihr Radius.",
      body: `
<h2>Eine Sonne nehmen</h2>
<p>Sonnen werden mit <b>Supersonden</b> eingenommen. Zieh von einem deiner Planeten auf eine Sonne und wähle, wie viele Sonden mitfliegen. Bei der Ankunft werden je <b>${b.superProbeCost} Sonden zu 1 Supersonde</b>, und ein Versand wird vor dem Start auf eine ganze Zahl davon gekürzt, ein Angriff braucht also mindestens ${b.superProbeCost} Sonden, oder ${b.superProbeCostAtAnchor} aus einer halb eingenommenen Galaxie (siehe <a href="/de/wiki/attacking">Angriff &amp; Einnahme</a>, wo der Grenzzoll eine Kurve ist). Beim Start aus dem Radius einer befreundeten Sonne senkt die Technologie <a href="/de/wiki/energy-and-tech">Umwandlung</a> beide Zahlen. Die Supersonden kämpfen gegen die Verteidiger der Sonne; bleib am Ende über dem Verteidiger, und die Sonne gehört dir, samt ihren Energieeinkünften.</p>
<h2>Verteidigen</h2>
<p>Die Supersonden einer Sonne kommen <b>nur aus dem Kampf</b>, denn Sonnen produzieren selbst keine. Verstärke eine Sonne in deinem Besitz, indem du ihr weitere Supersonden schickst. Jeder Angriff zehrt an ihrer Garnison, umkämpfte Sonnen wechseln also nach wiederholten Angriffen den Besitzer.</p>
<h2>Sonnenschwärme</h2>
<p>Du kannst Supersonden auch von einer Sonne in deinem Besitz zu einer anderen weiterleiten. Sie verhalten sich wie normale Schwärme: die Geschwindigkeit hängt davon ab, wo die Quellsonne in ihrer Galaxie liegt, und sie kämpfen bei der Ankunft. Innerhalb einer Galaxie kommt jede Supersonde an. Auf eine Sonne in einer anderen Galaxie gerichtet zahlt die Weiterleitung denselben Grenzzoll wie jeder andere Schwarm, sie wartet also, bis sie genug für eine gelandete hat: 10 Supersonden gegen eine halb eingenommene Galaxie, mehr gegen eine leerere (siehe <a href="/de/wiki/attacking">Angriff &amp; Einnahme</a>). Zieh von einer Sonne in deinem Besitz auf eine andere Sonne, um zu starten.</p>`,
      related: ["energy-and-tech", "black-holes", "prestige", "attacking", "notifications"],
    },
    {
      page: "black-holes",
      slug: "black-holes",
      nav: "Schwarze Löcher",
      title: "Schwarze Löcher & Prestige" + SUFFIX,
      description:
        "Das Schwarze Loch im Kern einer Galaxie ist das Endgame von Swarm MMO. Erobere jede Sonne der Galaxie, häufe Megasonden an und lass es für dauerhafte Prestige kollabieren.",
      heading: "Schwarze Löcher & Prestige",
      lead: "Im Zentrum jeder Galaxie sitzt ein Schwarzes Loch. Eines kollabieren zu lassen ist das Endgame, und es zerstört die Galaxie, die du dafür erobert hast.",
      body: `
<p>Das Schwarze Loch ist eine schwarze Scheibe, umringt von Bögen einfallender Materie, mit einem verdunkelten Raster darum. Es bleibt auch herausgezoomt sichtbar, hält eine Garnison aus <b>Megasonden</b> und startet herrenlos. Auf der weitesten Zoomstufe ist es das Einzige, was bleibt: die ganze Galaxie wird als eine Scheibe in der Farbe ihres Besitzers gezeichnet.</p>
<h2>Angreifen</h2>
<p>Zieh von einer deiner <b>Sonnen</b> auf ein Schwarzes Loch, um Supersonden zu schicken. Bei der Ankunft werden je <b>${b.megaProbeCost} Supersonden zu 1 Megasonde</b>, und ein Versand wird vor dem Start auf eine ganze Zahl davon gekürzt, ein Angriff braucht also mindestens ${b.megaProbeCost} Supersonden. Die Megasonden kämpfen gegen die Garnison des Schwarzen Lochs wie bei einem Sonnenkampf. Bleib am Ende über dem Verteidiger, und das Schwarze Loch gehört dir. Du kannst ein Schwarzes Loch in jeder Galaxie angreifen, auch aus einer anderen heraus, wo der Grenzzoll das Minimum hebt: <b>${b.megaProbeCostAtAnchor} Supersonden</b> gegen eine halb eingenommene Galaxie, und mehr gegen eine leerere.</p>
<p>Hältst du das Schwarze Loch, tauchen ein Start dagegen und sein Ausgang beide in deinen <b>Ereignissen</b> auf, in einer Gruppe, die du getrennt von Planeten- und Sonnenangriffen stummschalten kannst (siehe <a href="/de/wiki/notifications">Ereignisse &amp; Benachrichtigungen</a>).</p>
<h2>Kollabieren lassen</h2>
<p>Zwei Bedingungen müssen erfüllt sein, bevor du ein Schwarzes Loch in deinem Besitz kollabieren lassen kannst:</p>
<ul>
<li><b>Jede Sonne der Galaxie</b> muss dir oder einem Clan-Verbündeten gehören. Sonnen anderer Spieler zählen gegen dich, herrenlose ebenso.</li>
<li><b>${b.collapseThreshold} Megasonden</b> müssen am Schwarzen Loch stationiert sein. Verstärke es, indem du weitere Supersonden schickst; jeder feindliche Angriff zehrt an der Garnison.</li>
</ul>
<p>Sobald beides gilt, klick das Schwarze Loch an und wähle <b>Kollabieren</b>.</p>
<h2>Prestige</h2>
<p>Ein Kollaps zahlt keine Energie. Stattdessen bringt er eine dauerhafte <b>Prestige</b>-Stufe: jede Sonne in deinem Besitz, überall im Universum, produziert dauerhaft <b>eine Energie mehr pro Minute</b>. Dazu zahlt er <b>${b.collapseReward} Credits</b>. Beides bekommt nur der Spieler, der das Schwarze Loch kollabieren lässt. Was eine Stufe wert ist und was der Kollaps dich kostet, steht unter <a href="/de/wiki/prestige">Prestige</a>.</p>
<p>Ein Kollaps löscht die ganze Galaxie, samt jedem Planeten und jeder Sonne, die <em>du</em> dort hältst. Da du die Galaxie erobern musstest, um überhaupt so weit zu kommen, ist das meiste davon dein eigenes, und dein Einkommen sinkt, bis du wieder aufgebaut hast.</p>
<p>Galaxien setzen sich nicht nach einem Timer zurück: neue entstehen, sobald die bestehenden sich füllen, und eine kollabierte gibt ihren Platz frei.</p>`,
      related: ["prestige", "suns", "energy-and-tech", "clans", "notifications"],
    },
    {
      page: "prestige",
      slug: "prestige",
      nav: "Prestige",
      title: "Prestige" + SUFFIX,
      description:
        `Prestige ist der dauerhafte Fortschritt in Swarm MMO. Jede Galaxie, die du kollabieren lässt, bringt jeder Sonne in deinem Besitz 1 Energie pro Minute mehr, überall im Universum, und zahlt ${b.collapseReward} Credits.`,
      heading: "Prestige",
      lead: "Prestige ist die dauerhafte Hälfte dessen, was ein Galaxienkollaps zahlt. Es erhöht die Energie, die jede Sonne in deinem Besitz produziert, dauerhaft und überall.",
      body: `
<p>Du bekommst eine Prestige-Stufe, jedes Mal wenn du ein <a href="/de/wiki/black-holes">Schwarzes Loch</a> kollabieren lässt. Eine Sonne produziert dann <b>1 + deine Prestige-Stufe</b> Energie pro Minute für dich: 1 vor deinem ersten Kollaps, 2 danach, 3 nach dem zweiten. Die Zahl der Stufen ist nicht gedeckelt, und der Bonus gilt für jede Sonne, die du hältst, nicht nur für Sonnen in der kollabierten Galaxie.</p>
<p>Derselbe Kollaps zahlt ausserdem <b>${b.collapseReward} Credits</b>. Credits kaufen Kosmetik und die Kommandozentrale, nie Sonden oder Produktion, und sie überstehen den Kollaps wie alles andere auf deinem Konto. Siehe <a href="/de/wiki/cosmetics">Credits &amp; Skins</a>.</p>
<h2>Eine Stufe verdienen</h2>
<p>Ein Kollaps verlangt, dass dir das Schwarze Loch mit <b>${b.collapseThreshold} Megasonden</b> Garnison gehört und jede Sonne der Galaxie dir oder einem Clan-Verbündeten. Den ganzen Weg beschreibt <a href="/de/wiki/black-holes">Schwarze Löcher</a>; die nötigen Supersonden behandelt <a href="/de/wiki/suns">Sonnen</a>.</p>
<h2>Was eine Stufe wert ist</h2>
<table>
<thead><tr><th>Prestige</th><th>Energie pro Sonne und Minute</th><th>Einkommen aus 20 Sonnen</th></tr></thead>
<tbody>
<tr><td>0</td><td>1</td><td>20 / Min.</td></tr>
<tr><td>1</td><td>2</td><td>40 / Min.</td></tr>
<tr><td>2</td><td>3</td><td>60 / Min.</td></tr>
<tr><td>5</td><td>6</td><td>120 / Min.</td></tr>
<tr><td>10</td><td>11</td><td>220 / Min.</td></tr>
</tbody>
</table>
<p>Jede Stufe bringt dieselbe eine Energie pro Sonne, die frühen zählen also am meisten: der erste Kollaps verdoppelt deine Rate, der zweite legt 50% darauf, der zehnte 10%. Was spätere Stufen trotzdem lohnend macht, ist der Technologiebaum, wo ein einzelner Ausbau auf Stufe ${b.maxTechLevel} ${b.techRunTotal} Energie kostet (siehe <a href="/de/wiki/energy-and-tech">Energie &amp; Technologie</a>).</p>
<h2>Was ein Kollaps kostet</h2>
<p>Der Kollaps löscht die Galaxie: jeden Planeten und jede Sonne darin, deine eingeschlossen, samt ihren Automatiken. Besitz in anderen Galaxien bleibt unberührt, und niemand fliegt aus dem Spiel. Bleibt dir nach dem Kollaps gar nichts, kannst du von dem wieder aufbauen, was du anderswo hältst, oder im Kontopanel <b>Neustart</b> für ein frisches Heimatsystem wählen. Prestige, dein Energieguthaben, Technologiestufen, Credits und Skins hängen am Konto und überleben so oder so.</p>
<p>Ob ein Kollaps dich Einkommen kostet, hängt davon ab, wie viele deiner Sonnen in dieser Galaxie standen. Bei Prestige 0 steigt die Rate von 1 auf 2, du kannst also bis zur <b>Hälfte</b> deiner Sonnen verlieren und verdienst immer noch mehr als vorher. Bei Prestige 1 liegt die Schwelle bei einem Drittel, bei Prestige 2 bei einem Viertel, und sie wird enger. Die Sondenproduktion trifft es härter: die Planeten sind weg, und nur neue Expansion bringt sie zurück.</p>
<h2>Prestige im Clan</h2>
<p>Verbündete Sonnen zählen zur Sonnenbedingung, ein <a href="/de/wiki/clans">Clan</a> kann eine Galaxie also gemeinsam erobern, aber die Prestige-Stufe geht an den einen Spieler, der das Schwarze Loch kollabieren lässt. Clans wechseln sich meist ab, wer über die Kollapse hinweg das Schwarze Loch hält.</p>
<h2>Wo du es siehst</h2>
<p>Deine eigene Stufe und die daraus folgende Rate stehen im <b>Technik</b>-Panel neben deinem Energieguthaben. Die Karte eines anderen Spielers zeigt <b>Kollabierte Galaxien</b>, sobald er eine hat. Die Kollaps-Bestätigung nennt die Rate vor und nach dem Schritt, bevor du dich festlegst.</p>`,
      related: ["black-holes", "energy-and-tech", "clans", "suns"],
    },
    {
      page: "energy-and-tech",
      slug: "energy-and-tech",
      nav: "Energie & Technologie",
      title: "Energie & Technologie-Upgrades" + SUFFIX,
      description:
        "Energie ist die Forschungswährung von Swarm MMO und kommt aus Sonnen. Gib sie für fünf Technologie-Upgrades aus, die Planeten und Schwärme nahe befreundeten Sonnen stärken.",
      heading: "Energie & Technologie-Upgrades",
      body: `
<h2>Energie</h2>
<p>Energie ist deine persönliche Forschungswährung, und Sonnen sind ihre einzige Quelle: jede Sonne in deinem Besitz bringt <b>1 Energie pro Minute</b> auf dein Guthaben, zu sehen im <b>Technik</b>-Panel. Das <a href="/de/wiki/black-holes">Schwarze Loch</a> einer Galaxie kollabieren zu lassen zahlt keine Energie direkt; es erhöht stattdessen diese Rate dauerhaft um eins pro Sonne (siehe <a href="/de/wiki/prestige">Prestige</a>). Ein Spieler, der zwei Galaxien kollabieren liess, verdient also 3 Energie pro Minute an jeder Sonne, die er hält. Energie wird im Clan nie geteilt, jeder gibt seine eigene aus.</p>
<h2>Technologie-Upgrades</h2>
<p>Gib Energie im <b>Technik</b>-Panel für fünf Upgrades aus. Jedes läuft bis <b>Stufe ${b.maxTechLevel}</b>, aber der Preis steigt steil, die letzten Stufen sind also ein Langzeitziel für Spieler mit kollabierten Galaxien und nichts, was man abschliesst. Upgrades helfen nur Planeten und Schwärmen im Radius einer Sonne, die dir oder einem Clan-Verbündeten gehört; ausserhalb eines befreundeten Sonnenradius gibt es keinen Bonus.</p>
<ul>
<li><b>Geschwindigkeit (+1%/Stufe):</b> Schwärme von verstärkten Planeten fliegen schneller.</li>
<li><b>Konstruktion (+0,5%/Stufe):</b> verstärkte Planeten produzieren Sonden schneller.</li>
<li><b>Verteidigung (+1%/Stufe):</b> wird ein verstärkter Planet angegriffen, zählt seine Garnison mehr. Das <a href="/de/wiki/attacking">Senderad</a> eines Angreifers liest deine Stufe und markiert die höhere Schwelle, das hier kauft dir also Sonden und keine Überraschung.</li>
<li><b>Zähigkeit (0,5%/Stufe):</b> wehrt ein verstärkter Planet einen Angriff ab, überlebt dieser Anteil der Sonden, die er sonst verloren hätte. Gegen eine Welle einzelner Schwärme summiert sich das: jeder, der nicht durchbricht, lässt der Garnison einen Teil dessen, was er genommen hat.</li>
<li><b>Umwandlung (0,5%/Stufe):</b> Supersonden kosten entsprechend weniger in der Umwandlung, wenn der Schwarm nahe einer befreundeten Sonne gestartet ist, auf Stufe ${b.maxTechLevel} kostet eine also 50 statt ${b.superProbeCost} Sonden. Das Minimum eines Sonnenangriffs sinkt mit. Eine Automatik behält die ungerabattierte Untergrenze von ${b.superProbeCost}: sie feuert, solange sie gesetzt ist, und ginge die Sonne verloren, die den Rabatt gibt, würde sie die ganze Produktion des Planeten im Takt verbrennen.</li>
</ul>
<p>Eine Technologiestufe kostet <b>100 &times; das Quadrat der Stufe, die du kaufst</b>, in Energie: ${b.techCostLevel1} für Stufe 1, ${b.techCostLevel2} für Stufe 2, ${b.techCostLevel3} für Stufe 3, ${b.techCostLevel5} für Stufe 5 und ${b.techCostMaxLevel} für Stufe ${b.maxTechLevel}. Stufe ${b.maxTechLevel} in einer Technologie zu erreichen kostet insgesamt ${b.techRunTotal} Energie, ein steter Strom prestige-verstärkter Sonnen ist es also, der die obere Hälfte des Baums bezahlt. (Nicht zu verwechseln mit den separaten Upgrade-Kosten eines <a href="/de/wiki/planets">Planeten</a>, die in Sonden bezahlt und von der Stufe aus gezählt werden, die du verlässt.)</p>`,
      related: ["suns", "prestige", "black-holes", "cosmetics"],
    },
    {
      page: "clans",
      slug: "clans",
      nav: "Clans",
      title: "Clans & Bündnisse" + SUFFIX,
      description:
        "Gründe einen Clan in Swarm MMO oder tritt einem bei. Clanmitglieder sind Verbündete, deren Planeten du verstärkst statt angreifst, und ihre Sonnen zählen für einen Galaxienkollaps.",
      heading: "Clans",
      body: `
<p>Gründe einen Clan im Clan-Panel, oder nimm die Einladung eines anderen Spielers an. Clanmitglieder gelten als <b>Verbündete</b>, Schwärme auf ihre Planeten verstärken diese also, statt sie anzugreifen. Der Clan-Anführer verwaltet die Einladungen und kann Mitglieder entfernen.</p>
<p>Das <a href="/de/wiki/black-holes">Schwarze Loch</a> einer Galaxie kollabieren zu lassen verlangt, <b>jede Sonne</b> darin zu halten, und Sonnen deiner Clankameraden zählen dafür mit. Ein Clan nimmt eine Galaxie viel schneller als ein Einzelspieler, und eine umkämpfte Galaxie ist anders kaum zu nehmen.</p>
<p>Die <a href="/de/wiki/prestige">Prestige</a>-Stufe aus einem Kollaps geht nur an das Mitglied, das das Schwarze Loch kollabieren lässt, nicht an den ganzen Clan. Clans wechseln sich meist ab: wer das Schwarze Loch hält, verbucht die Stufe, und jemand anderes nimmt die nächste Galaxie.</p>`,
      related: ["black-holes", "prestige", "strategy", "energy-and-tech", "notifications"],
    },
    {
      page: "strategy",
      slug: "strategy",
      nav: "Strategie & Karten",
      title: "Mehrfachauswahl & Strategiekarten" + SUFFIX,
      description:
        "Steuere viele Planeten auf einmal mit der Mehrfachauswahl, und lies die Strategie- und Logistikkarte, um Bedrohungen und Lücken in Swarm MMO zu erkennen.",
      heading: "Strategie & Karten",
      body: `
<h2>Mehrfachauswahl</h2>
<p>Du kannst mehrere deiner Planeten auf einmal befehligen.</p>
<p><b>Eine Auswahl aufbauen:</b> klick einen deiner Planeten an und wähle die Aktion <b>Wählen</b>, um ihn aufzunehmen, dann dasselbe auf weiteren Planeten. Du kannst auch einen Rahmen ziehen: schalte unten rechts <b>Rahmen</b> ein (oder drück <b>B</b>) und zieh über leeren Raum, was auch auf dem Touchscreen funktioniert. Ein Rahmen ersetzt die Auswahl; mit gehaltener Shift-Taste kommt er dazu. Der Rahmen-Knopf hat dafür einen dritten Zustand, denn Shift lässt sich auf einem Touchscreen nicht halten: Antippen schaltet weiter durch aus, ersetzen, hinzufügen, und bei <b>hinzufügen</b> erweitert jeder Rahmen das bereits Gewählte. <b>Strg-Ziehen</b> (oder Cmd-Ziehen) zeichnet denselben Rahmen, ohne den Modus einzuschalten, und fügt immer hinzu.</p>
<p>Die Anzeige oben in der Mitte zeigt, wie viele gewählt sind, und <b>Leeren</b> darunter hebt die Auswahl auf; ein Klick auf leeren Raum oder <b>Escape</b> tut dasselbe. Solange eine Auswahl aktiv ist, zieht ein Körper unter dem Zeiger eine Linie von jeder gewählten Quelle, mit dem, was ankäme, und der Dauer.</p>
<p><b>Auf der Auswahl handeln:</b> klick einen feindlichen oder herrenlosen Planeten oder eine Sonne an, um sie von <b>allen</b> gewählten Planeten aus gleichzeitig anzugreifen. Der gewählte Prozentsatz wird von jedem einzelnen geschickt, und mit gehaltener LEERTASTE setzt du stattdessen die <b>Angriffsautomatik</b> für die ganze Gruppe. Die anderen Knöpfe der Anzeige wirken auf jeden gewählten Planeten: <b>Aufwerten</b> erhöht die Stufe jedes Planeten, der es sich leisten kann, <b>Auto</b> schaltet die Upgrade-Automatik um, und <b>AutoAus</b> entfernt ihre Angriffsautomatiken. Sonnen funktionieren mit ihrer eigenen Auswahl genauso, und Planeten und Sonnen lassen sich nicht gleichzeitig wählen. Die <a href="/de/wiki/attacking">Eroberungsmarke</a> des Rads wird für eine Gruppe nicht gezeichnet: die Schwärme kommen einzeln an und jeder ist sein eigenes Gefecht, es gibt also keine einzelne Menge, die das Ziel einnimmt.</p>
<h2>Zoomstufen</h2>
<p>Hinauszoomen nimmt in drei Schritten Details weg. Zuerst werden Planeten und Sonnen zu Quadraten, und die Kartenknöpfe erscheinen. Weiter draussen werden Planeten gar nicht mehr gezeichnet, und nur Sonnen, Schwarze Löcher und Meteoriten bleiben, jeweils auf ein paar Pixel gehalten, sodass eine Galaxie als Punktwolke lesbar bleibt. Ganz aussen ist eine Galaxie eine einzelne gefüllte Scheibe in der Farbe dessen, der ihr Schwarzes Loch hält, grau, solange es herrenlos ist, und sonst wird nichts gezeichnet. Eine kollabierte Galaxie hinterlässt ein leeres Stück Raster.</p>
<h2>Karten</h2>
<p><b>Strategiekarte:</b> herausgezoomt färbt sie Objekte nach Beziehung um (blau für dich, grün für Verbündete, rot für Feinde), zeichnet Angriffslinien und lässt jeden angegriffenen Planeten und jede angegriffene Sonne blinken. Galaxienscheiben nehmen dieselben drei Farben.</p>
<p><b>Logistikkarte:</b> herausgezoomt zeichnet sie deine Versorgungslinien und lässt deine Planeten ohne Automatik blinken.</p>
<p>Wechsle zwischen Standard-, Strategie- und Logistikkarte mit den Knöpfen unten rechts, solange du herausgezoomt bist. Alle drei sind kostenlos.</p>`,
      related: ["controls", "automation", "attacking"],
    },
    {
      page: "automation",
      slug: "automation",
      nav: "Automatisierung",
      title: "Automatisierung" + SUFFIX,
      description:
        "Automatisiere Angriffe, Sonnenverstärkung und Upgrades in Swarm MMO, damit dein Reich weiter expandiert und sich verstärkt, während du weg bist.",
      heading: "Automatisierung",
      body: `
<p><b>Angriffsautomatik:</b> einer deiner Planeten schickt seinen Vorrat an ein Ziel, sobald er eine Schwelle deiner Wahl erreicht. Eine Automatik wird auf das Umwandelbare gekürzt wie ein Versand von Hand, was über der letzten vollen Umwandlung liegt, bleibt also an der Quelle und zählt zum nächsten Feuern. Der Bereich ist <b>${b.thresholdMin} bis ${b.thresholdMax} Sonden</b>, für Planeten- wie für Sonnenziele, denn Sonden auf eine Sonne werden bei der Ankunft zu Supersonden. Eine Weiterleitung über eine Galaxiengrenze zahlt den Zoll bei jedem Feuern, dort steigt die Untergrenze also mit ihm, auf <b>${b.thresholdMinAtAnchor}</b> gegen eine halb eingenommene Galaxie. Richte sie ein, indem du beim Ziehen die LEERTASTE hältst, oder über das Radialmenü: <b>Auto</b> umschalten, dann am Rad die Schwelle wählen und loslassen. Ein <a href="/de/wiki/meteorites">Meteorit</a> kann kein Automatikziel sein: er verfällt innerhalb der Stunde, der Auto-Knopf ist für einen also ausgegraut.</p>
<p><b>Sonnen-Angriffsautomatik:</b> dasselbe für Sonnen. Eine Quellsonne leitet ihre Supersonden an eine andere Sonne weiter, sobald sie welche hat, was sich zum Nachschub an die Front eignet. Auf eine Sonne in einer anderen Galaxie gerichtet wartet sie auf die kleinste Ladung, die die Grenze übersteht, gegen eine halb eingenommene Galaxie also auf <b>10</b>. Auf ein Schwarzes Loch gerichtet feuert sie, sobald sie eine Schwelle deiner Wahl erreicht (${b.thresholdMin} bis ${b.thresholdMax} Supersonden, oder ${b.thresholdMinAtAnchor} bis ${b.thresholdMax}, wenn das Schwarze Loch in einer halb eingenommenen Galaxie liegt). Gegen eine Galaxie, in der niemand einen Planeten eingenommen hat, lässt sich beides gar nicht setzen.</p>
<p><b>Upgrade-Automatik:</b> ein Planet wertet sich selbst auf, sobald er genug Sonden hat, dein Reich wächst also weiter, während du weg bist. Auf einem <a href="/de/wiki/meteorites">Meteoriten</a> lässt sie sich nicht setzen, der überhaupt nie aufgewertet werden kann.</p>
<p><b>Aktionsschübe werden gebremst.</b> Der Server begrenzt, wie viele Aktionen ein Konto kurz hintereinander abfeuern darf. Eine Gruppe auszuwählen und darauf zu handeln zählt als eine Aktion, nicht als eine pro Körper, ein Rahmen um hundert Planeten kostet also so viel wie ein einzelner Klick. Normales Spielen erreicht die Grenze nie, gescriptete Zugriffe schon. Wer sie auslöst, dessen Aktionen werden ein paar Sekunden abgewiesen, und bei mehrfachem Auslösen jeweils länger. Der Countdown erscheint unten auf der Karte. Die Automatiken oben sind davon unberührt: sie laufen auf dem Server und kosten dich nichts.</p>`,
      related: ["planets", "strategy", "controls", "meteorites"],
    },
    {
      page: "controls",
      slug: "controls",
      nav: "Steuerung",
      title: "Steuerung & Tastenkürzel" + SUFFIX,
      description:
        "Die vollständige Steuerung von Swarm MMO: Mausgesten, Schnellsende-Tasten, Rahmenauswahl, Automatik-Kürzel, Touch-Gesten sowie Kameraschwenk und Zoom.",
      heading: "Steuerung & Kürzel",
      body: `
<table>
<thead><tr><th>Eingabe</th><th>Aktion</th></tr></thead>
<tbody>
<tr><td>Planet ziehen</td><td>Schwarm starten</td></tr>
<tr><td>Senderad</td><td>Rastet bei 25%, 50%, 75%, 100% ein, von einem einzelnen Planeten auch bei der Menge, die <a href="/de/wiki/attacking">das Ziel einnimmt</a></td></tr>
<tr><td>Planet &rarr; Sonne ziehen</td><td>Sonne angreifen (${b.superProbeCost} Sonden = 1 Supersonde)</td></tr>
<tr><td>1-9 halten + ziehen</td><td>Schnellsenden 10%-90%</td></tr>
<tr><td>0 halten + ziehen</td><td>Schnellsenden 100%</td></tr>
<tr><td>C halten + ziehen</td><td>Genau so viel schicken, wie <a href="/de/wiki/attacking">das Ziel einnimmt</a>, ohne das Rad zu öffnen</td></tr>
<tr><td>LEERTASTE halten + ziehen</td><td>Angriffsautomatik setzen</td></tr>
<tr><td>Eigenen Planeten anklicken</td><td>Planetenmenü (Aufwerten / Auto / Wählen)</td></tr>
<tr><td>Wählen im Menü</td><td>Planet oder Sonne zur Auswahl hinzufügen</td></tr>
<tr><td>Rahmen-Knopf, oder B</td><td>Rahmenauswahl: über leeren Raum ziehen. B schaltet den Modus ein und aus; der Knopf schaltet weiter: aus, ersetzen, hinzufügen</td></tr>
<tr><td>Shift + Rahmen ziehen</td><td>Rahmen zur Auswahl hinzufügen statt sie zu ersetzen</td></tr>
<tr><td>Strg / Cmd + ziehen</td><td>Rahmenauswahl, ohne den Modus einzuschalten</td></tr>
<tr><td>Sonne ziehen</td><td>Sonnenschwarm starten</td></tr>
<tr><td>Sonne &rarr; Schwarzes Loch ziehen</td><td>Schwarzes Loch angreifen (${b.megaProbeCost} Supersonden = 1 Megasonde)</td></tr>
<tr><td>Eigene Sonne anklicken</td><td>Sonnenmenü (Wählen)</td></tr>
<tr><td>Eigenes Schwarzes Loch anklicken</td><td>Menü des Schwarzen Lochs (Kollaps bei ${b.collapseThreshold} Megasonden, mit jeder Sonne der Galaxie in deiner oder eines Verbündeten Hand)</td></tr>
<tr><td>Escape</td><td>Offenes Menü schliessen; nochmals hebt die Auswahl auf</td></tr>
<tr><td>WASD / Pfeiltasten</td><td>Kamera schwenken</td></tr>
<tr><td>Scrollen / + / -</td><td>Hinein- / Hinauszoomen</td></tr>
<tr><td>Leeren Raum ziehen</td><td>Kamera schwenken</td></tr>
<tr><td>Bildschirmrand</td><td>Schwenken, während ein Schwarm gezogen wird</td></tr>
</tbody>
</table>

<h2>Touch</h2>
<p>Jede Aktion ist mit dem Finger erreichbar. Die Modifikatortasten nicht, also übernimmt auf
dem Handy das Senderad, was am Desktop eine Taste tut: von deinem Planeten auf das Ziel ziehen
und ohne Modifikator loslassen, dann öffnet sich das Rad mit dem Prozentbogen, einer Marke
<b>Nimmt es ein</b> genau bei der Sendung, die das Ziel erobert, und einem Knopf <b>Auto</b>,
der aus dem Zug eine Automatik macht.</p>
<table>
<thead><tr><th>Geste</th><th>Aktion</th></tr></thead>
<tbody>
<tr><td>Körper antippen</td><td>Dessen Menü, oder das Ziel einer Gruppensendung, wenn eine Auswahl aktiv ist</td></tr>
<tr><td>Von eigenem Planeten ziehen</td><td>Schwarm starten; auf dem Ziel loslassen öffnet das Rad</td></tr>
<tr><td>Leeren Raum ziehen</td><td>Kamera schwenken</td></tr>
<tr><td>Zwei Finger spreizen</td><td>Zoomen, verankert zwischen den Fingern</td></tr>
<tr><td>Marke <b>Nimmt es ein</b></td><td>Genau so viel senden, wie das Ziel erobert (was C halten tut)</td></tr>
<tr><td>Knopf <b>Auto</b></td><td>Angriffsautomatik setzen, dann am Rad die Schwelle ziehen (was LEERTASTE halten tut)</td></tr>
<tr><td>Rahmen-Knopf</td><td>Antippen schaltet weiter: aus, ersetzen, hinzufügen. <b>Hinzufügen</b> ist am Keyboard Shifts Aufgabe: jeder Rahmen erweitert die Auswahl statt sie zu ersetzen</td></tr>
<tr><td>Mehr-Knopf</td><td>Hilfe, Ränge, Clan, Technik und Skins, die auf schmalen Bildschirmen aus der Leiste wandern</td></tr>
</tbody>
</table>`,
      related: ["strategy", "automation", "getting-started", "notifications"],
    },
    {
      page: "notifications",
      slug: "notifications",
      nav: "Ereignisse & Benachrichtigungen",
      title: "Ereignisse & Benachrichtigungen" + SUFFIX,
      description:
        "Die Ereignisliste von Swarm MMO hält fest, was mit deinen Planeten, Sonnen und Schwarzen Löchern passiert ist. Abonnements gruppieren, Unerwünschtes stummschalten, Push-Benachrichtigungen einschalten.",
      heading: "Ereignisse & Benachrichtigungen",
      lead: "Die Ereignisliste hält fest, was mit deinen Körpern passiert ist, und wovon du erfährst.",
      body: `
<p>Das Glockensymbol in der oberen Leiste öffnet die <b>Ereignisse</b>. Sie listen Vorfälle an den Körpern in deinem Besitz, das Neueste zuerst, und tragen einen Punkt, solange darin etwas Ungelesenes steht. Der Server behält deine letzten <b>${b.logsKept}</b> Einträge und löscht die ältesten darüber hinaus.</p>
<p>Ein Klick auf einen Eintrag schwenkt die Kamera zu dem Körper, um den es geht. Clan-Einträge und Zusammenfassungen der Kommandozentrale tragen keine Position, ein Klick darauf tut also nichts.</p>
<h2>Abonnements</h2>
<p>Der Abschnitt <b>Abonnements</b> oben in der Liste wählt, welche Vorfälle festgehalten werden. Er enthält fünf Gruppen:</p>
<ul>
<li><b>Planeten:</b> angegriffen, erobert, verloren, unterstützt und ein Start, der auf einen deiner Planeten zielt.</li>
<li><b>Sonnen:</b> dieselben fünf für <a href="/de/wiki/suns">Sonnen</a>.</li>
<li><b>Schwarze Löcher:</b> dieselben fünf für <a href="/de/wiki/black-holes">Schwarze Löcher</a>, getrennt von Planeten und Sonnen, weil dich der Verlust eines Schwarzen Lochs die Galaxie kostet.</li>
<li><b>Clan:</b> Einladungen, Beitritt und Ausschluss (siehe <a href="/de/wiki/clans">Clans</a>).</li>
<li><b>Sonstiges:</b> ein <a href="/de/wiki/meteorites">Meteorit</a>, der auszahlt, eine Einladung, die auszahlt, und eine Zeile pro Durchlauf der <a href="/de/wiki/command-center">Kommandozentrale</a>.</li>
</ul>
<p>Jede Gruppe hat einen Schalter, der alles darin auf einmal stummschaltet oder zurückholt, und eine Zahl, wie viele ihrer Einträge an sind. Öffne eine Gruppe, um ihre Einträge einzeln zu setzen.</p>
<p>Stummschalten hält den Server davon ab, den Vorfall überhaupt festzuhalten: er erreicht die Liste nie und schickt nie eine Benachrichtigung. Bereits gespeicherte Einträge sind versteckt, solange die Art stummgeschaltet ist, und kommen zurück, wenn du sie wieder einschaltest. Was dazwischen passiert ist, ist weg.</p>
<h2>Push-Benachrichtigungen</h2>
<p>Unter den Abonnements sitzt ein Schalter für <b>Push-Benachrichtigungen</b>, in Browsern, die sie unterstützen. Ist er an, kommt jeder festgehaltene Vorfall auch als Benachrichtigung auf diesem Gerät an, mit demselben Titel und Text, den die Liste zeigt. Das gilt pro Gerät: auf dem Handy einschalten lässt den Desktop, wie er war. Eine stummgeschaltete Art schickt nichts, die Abonnementliste ist also auch die Benachrichtigungsliste.</p>`,
      related: ["controls", "attacking", "black-holes", "clans"],
    },
    {
      page: "cosmetics",
      slug: "cosmetics",
      nav: "Credits & Skins",
      title: "Credits & Skins" + SUFFIX,
      description:
        "Credits sind die optionale Premiumwährung von Swarm MMO für Skins und Farben. Kauf sie, gewinn sie aus Meteoriten, Quests und Kollapsen, oder verdien sie mit Einladungen.",
      heading: "Credits & Skins",
      body: `
<p><b>Credits</b> kaufst du im Anpassen-Panel (das Palettensymbol), verdienst sie, indem du einen <a href="/de/wiki/meteorites">Meteoriten</a> seine Stunde lang hältst, einmalig aus den drei <a href="/de/wiki/getting-started">Quests</a> zu je ${b.questReward} Credits, indem du andere Spieler einlädst (siehe unten), oder indem du ein <a href="/de/wiki/black-holes">Schwarzes Loch</a> kollabieren lässt, was ${b.collapseReward} zahlt. Credits kaufen Kosmetik und Werkzeuge, um ein Reich zu verwalten, das du schon hast. Sie bringen nie Sonden, Produktion oder Kampfkraft. Gib sie aus für:</p>
<ul>
<li><b>Skins:</b> animierte Looks für deine Planeten, Sonnen und Schwärme, die alle sehen. Vor dem Kauf live ansehen, dann anlegen.</li>
<li><b>Farbe:</b> färb dein Reich um (50 Credits pro Änderung).</li>
<li><b>Upgrades zurücksetzen:</b> im Technik-Panel alle in Technologie investierte Energie erstatten und auf Stufe 0 zurücksetzen (500 Credits).</li>
<li><b><a href="/de/wiki/command-center">Kommandozentrale:</a></b> Planeten, Sonnen und Schwarze Löcher nach Bedingung auswählen und eine Aktion auf alle anwenden (${b.commandCentreCredits} Credits für ${b.commandCentreDays} Tage).</li>
</ul>
<h2>Einladungslinks</h2>
<p>Im Anpassen-Panel steht auch dein Einladungslink, <code>swarm-mmo.com/?ref=CODE</code>. Startet jemand über deinen Link ein neues Konto und erreicht <b>${b.referralQualifyEnergy} Energie insgesamt</b>, bekommst du <b>${b.referralReward} Credits</b>. Für wie viele Einladungen du bezahlt wirst, ist nicht begrenzt.</p>
<p>Energie kommt aus Sonnen im Besitz, 1 pro Sonne und Minute, ${b.referralQualifyEnergy} Energie insgesamt sind also rund 17 Stunden mit einer Sonne. Die Belohnung kommt lange nach der Anmeldung, und nur wenn der Spieler bleibt. Wie viele du eingeladen hast und wie viele ausgezahlt haben, siehst du im selben Panel.</p>
<p>Der Link funktioniert ohne bestätigtes Konto, und die Belohnung auch: die Credits landen so oder so auf deinem Guthaben. Zum Ausgeben braucht es eine bestätigte E-Mail, wie bei Credits aus jeder Quelle.</p>`,
      related: ["meteorites", "energy-and-tech", "getting-started", "command-center"],
    },
    {
      page: "command-center",
      slug: "command-center",
      nav: "Kommandozentrale",
      title: "Kommandozentrale" + SUFFIX,
      description:
        "Die Kommandozentrale ist ein mietbares Panel in Swarm MMO, das Planeten, Sonnen und Schwarze Löcher nach Bedingung auswählt und eine Aktion auf jeden Treffer anwendet.",
      heading: "Kommandozentrale",
      lead:
        "Ein Abfragewerkzeug für ein Reich, das zu gross zum Durchklicken ist. Auswahl treffen, Filter stapeln, eine Aktion wählen, auf jeden Treffer anwenden.",
      body: `
<p>Die Kommandozentrale kostet <b>${b.commandCentreCredits} Credits für ${b.commandCentreDays} Tage</b> und braucht ein bestätigtes Konto. Öffne sie über das Schieberegler-Symbol in der oberen Leiste. Eine Verlängerung vor Ablauf legt ${b.commandCentreDays} Tage auf die Restlaufzeit, statt sie neu zu starten. Automatiken, die du damit eingerichtet hast, laufen nach Ablauf weiter; nur das Panel schliesst sich.</p>
<p>Das Panel öffnet sich auch ohne Miete. Arten, Filter, Aktionen und die Trefferzahlen funktionieren alle, du kannst also eine Abfrage bauen und lesen, was sie täte, bevor du etwas bezahlst. Anwenden ist der Teil, den die Miete freischaltet.</p>

<h2>Auswahl</h2>
<p>Eine Art auf einmal: <b>Planeten</b>, <b>Sonnen</b> oder <b>Schwarze Löcher</b>. Planeten und Sonnen umfassen die eigenen. Schwarze Löcher umfassen alle der Welt, auch herrenlose und feindliche, das Panel dient also nebenbei dazu, sie zu finden. Ein Wechsel der Art verwirft jeden Filter und jede Aktion, die auf die neue nicht passt.</p>

<h2>Filter</h2>
<p>Filter werden mit UND verknüpft. Alle davon:</p>
<ul>
<li><b>Alle Arten:</b> Sonden über oder unter einer Zahl; in einer bestimmten Galaxie; innerhalb eines Abstands zu einem Punkt.</li>
<li><b>Planeten:</b> Stufe über, unter oder genau einer Zahl; auf Höchststufe (${b.maxPlanetLevel}); unter der Höchststufe; kann sein Upgrade bezahlen (100 &times; Stufe&sup2; Sonden, und nie ein <a href="/de/wiki/meteorites">Meteorit</a>); hat oder hat kein Auto-Upgrade; hat oder hat keine Sonden-Automatik; untätig, also weder noch; innerhalb oder ausserhalb des Radius einer befreundeten Sonne (${b.sunRadius} Rastereinheiten); unter Angriff.</li>
<li><b>Planeten und Sonnen:</b> die Automatik zielt auf dieselbe oder die nächsthöhere Stufe; ihre Schwelle liegt über oder unter einer Zahl. Diese drei brauchen den Filter "hat Automatik" daneben.</li>
<li><b>Sonnen:</b> hat oder hat keine Supersonden-Automatik; mehr als N eigene Planeten im Radius der Sonne.</li>
<li><b>Schwarze Löcher:</b> eigene, herrenlose oder in fremder Hand; bereit zum Kollaps; eigene Sonnenkontrolle bei oder über einem Prozentsatz.</li>
</ul>
<p>Der Galaxien- und der Abstandsfilter benennen einen Ort statt einer Zahl, ein Knopf füllt sie also statt der Tastatur. <b>Kartenauswahl</b> liest den einzelnen auf der Karte gewählten Planeten oder die gewählte Sonne. Der zweite Knopf liest das Bild: <b>Bildmitte</b> setzt das Zentrum des Abstandsfilters in die Bildschirmmitte, und <b>Galaxie im Bild</b> nimmt die Galaxie, deren Zentrum ihr am nächsten liegt. Wird einer der beiden Filter hinzugefügt, füllt er sich aus der Auswahl, wenn es eine gibt, und sonst aus dem Bild. Der Abstand zählt in Rastereinheiten, derselben Einheit, in der ein Sonnenradius von ${b.sunRadius} gemessen wird.</p>
<p>Das Panel lehnt Kombinationen ab, die kein Körper erfüllen kann, etwa "hat Auto-Upgrade" zusammen mit "hat kein Auto-Upgrade", oder einen Bereich wie "Sonden &gt; 900" mit "Sonden &lt; 400".</p>

<h2>Aktion</h2>
<p>Eine Aktion pro Durchlauf.</p>
<ul>
<li><b>Planeten:</b> Auto-Upgrade setzen oder entfernen; eine Stufe aufwerten; so weit aufwerten wie bezahlbar; Sonden-Automatik entfernen; Automatik zur nächsten befreundeten Sonne mit einer Schwelle von ${b.thresholdMin} bis ${b.thresholdMax}; Automatik auf ein auf der Karte gewähltes Ziel; einen Prozentsatz der Sonden zur nächsten befreundeten Sonne schicken; einen Prozentsatz auf ein gewähltes Ziel schicken; einen Prozentsatz auf den nächsten herrenlosen Planeten schicken; einen Prozentsatz auf die nächste herrenlose Sonne schicken.</li>
<li><b>Sonnen:</b> Automatik zum Schwarzen Loch der Galaxie mit einer Schwelle von ${b.thresholdMin} bis ${b.thresholdMax}; Automatik auf eine gewählte Sonne; Supersonden-Automatik entfernen; einen Prozentsatz der Garnison zum Schwarzen Loch der Galaxie schicken; einen Prozentsatz auf eine gewählte Sonne schicken; einen Prozentsatz auf die nächste herrenlose Sonne schicken.</li>
<li><b>Alle Arten:</b> die Treffer auf der Karte auswählen, was sie an die gewöhnliche Auswahlleiste übergibt.</li>
</ul>
<p>Für Schwarze Löcher gibt es keine Sammelaktion. Eine Galaxie kollabieren zu lassen bleibt ein einzelner bewusster Klick auf diese Galaxie.</p>
<p>Die beiden Aktionen auf ein "gewähltes Ziel" nehmen den einen Planeten oder die eine Sonne, die auf der Karte gewählt ist. Die Aktionen pro Körper lösen für jeden Körper ein eigenes Ziel auf: jeder Planet findet seine eigene nächste befreundete Sonne oder seinen eigenen nächsten herrenlosen Nachbarn, und jede Sonne speist das Schwarze Loch ihrer eigenen Galaxie.</p>
<p>Die drei Aktionen auf herrenlose Ziele sind die, mit denen man expandiert. Jeder Körper sucht den nächsten Planeten oder die nächste Sonne ohne Besitzer in seiner eigenen Galaxie und feuert darauf. Sie kosten mehr CPU als alles andere im Panel.</p>

<h2>CPU</h2>
<p>Einen Befehl anzuwenden kostet CPU. Der Vorrat fasst <b>${b.cpuMax}</b> und füllt sich mit <b>${b.cpuRegenPerMin} pro Minute</b>, ein leerer Vorrat ist also nach ${b.cpuFullMinutes} Minuten wieder voll. Der Balken über Anwenden zeigt, was übrig ist und was der Befehl vor dir kosten würde.</p>
<p>Bezahlt wird pro Körper, den die Aktion tatsächlich ändert, und jede Aktion hat ihren eigenen Satz:</p>
<ul>
<li><b>${b.cpuCostFlag} CPU:</b> Auto-Upgrade setzen oder entfernen, eine Automatik entfernen, eine Stufe aufwerten.</li>
<li><b>${b.cpuCostRelay} CPU:</b> so weit aufwerten wie bezahlbar, und jede Automatik setzen.</li>
<li><b>${b.cpuCostSend} CPU:</b> Sonden oder Supersonden auf eine befreundete Sonne, ein gewähltes Ziel oder ein Schwarzes Loch schicken.</li>
<li><b>${b.cpuCostNeutralPlanet} CPU:</b> auf den nächsten herrenlosen Planeten schicken. Ein voller Vorrat nimmt ${b.cpuNeutralPlanetsPerPool} davon.</li>
<li><b>${b.cpuCostNeutralSun} CPU:</b> auf die nächste herrenlose Sonne schicken, von einem Planeten oder von einer Sonne aus.</li>
</ul>
<p>Körper, die die Aktion in Ruhe lässt, kosten nichts, ein zweiter Durchlauf von "Auto-Upgrade setzen" über dasselbe Reich ist also gratis. Anwenden wird verweigert, wenn der ganze Befehl nicht in den Vorrat passt: er läuft ganz oder gar nicht, und das Panel nennt den Fehlbetrag und die Wartezeit. Ein Befehl, der grösser ist als ein voller Vorrat, muss stattdessen per Filter eingeschränkt werden.</p>

<h2>Zahlen vor dem Anwenden</h2>
<p>Die Fusszeile nennt <b>passend</b>, <b>ändert sich</b> und <b>übersprungen</b>. Passend ist, wie viele Körper die Filter bestehen. Ändert sich lässt die weg, bei denen die Aktion nichts täte, etwa Auto-Upgrade auf einem Planeten, der es schon hat, oder jede Upgrade-Aktion auf einem Meteoriten. Übersprungen zählt Sendungen, deren Ladung unter der Umwandlungsgrenze landen würde: Sonden werden an einer Sonne im Verhältnis ${b.superProbeCost}:1 zu Supersonden und Supersonden an einem Schwarzen Loch im Verhältnis ${b.megaProbeCost}:1 zu Megasonden, alles unter einer vollen Einheit kommt also als nichts an. Ein Ziel in einer anderen Galaxie hebt jede dieser Grenzen um den Grenzzoll dieser Galaxie, und Körper unter der höheren Zahl werden ebenfalls übersprungen. Wählst du ein Ziel in einer Galaxie, in der niemand einen Planeten eingenommen hat, wird jeder Körper übersprungen, denn diese Grenze überquert nichts. Die Grenze wird pro Planet gerechnet, einer aus dem Radius einer befreundeten Sonne bekommt also denselben <a href="/de/wiki/energy-and-tech">Umwandlungs</a>-Rabatt wie bei einem Start von Hand. Anwenden ist abgeschaltet, wenn sich nichts ändern würde.</p>

<h2>Grosse Reiche</h2>
<p>Ein Befehl läuft in Scheiben von bis zu 200 Änderungen und setzt automatisch fort, bis er das Ende deiner Körper erreicht. Die Filter werden bei jeder Scheibe neu gegen die aktuellen Sondenzahlen geprüft, ein Planet, der unterwegs seine Sonden ausgibt, wird also so behandelt, wie er in diesem Moment ist. Ist der Durchlauf fertig, landet eine Zeile in deinen Ereignissen.</p>
<p>Auf Anwenden zu drücken zählt als eine Aktion gegen die Schubbremse, die auf der Seite <a href="/de/wiki/automation">Automatisierung</a> beschrieben ist, egal wie viele Körper der Befehl danach anfasst, und ein schon laufender Durchlauf wird davon nie abgebrochen.</p>`,
      related: ["automation", "planets", "suns", "cosmetics"],
    },
  ];
}
