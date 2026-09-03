// The patch notes: one entry per player-visible change, timestamped, in all six locales.
//
// Deliberately not a content/<locale>/ file. numbers.test.ts globs content/<locale>/*.ts and
// flags hand-typed figures that look like balance constants — correctly so for the wiki, since
// a wiki page must track a retuned constant. A patch note must do the opposite: it records the
// number as it was on the day the change shipped, so it must never call balance() and must
// never be "corrected" when a constant changes later. Sitting outside content/<locale>/ is what
// keeps that test from ever flagging this file, and the reason has to stay documented here or
// the next edit will "fix" a historical figure to match the present.
//
// Entries are immutable history: prepend new ones, never rewrite an old one. See the "Keeping
// the patch notes up to date" section in CLAUDE.md.
import { bcp47, type Locale } from "../i18n/locales.js";

export interface PatchNote {
  /**
   * When the change reached players, ISO UTC. Full timestamps rather than days, because
   * "which notes has this player not seen" is answered by comparing against the moment they
   * last played: a note written at 12:00 must show to a player who logged off at 10:00 the
   * same day. The exact minute never reaches a player; the page shows only the day.
   */
  at: string;
  /** One sentence per change, plain text (escaped when rendered), in every locale. */
  text: Record<Locale, string>;
}

// Newest first: prepend a new entry at the top, with `at` set to the current UTC time.
export const PATCH_NOTES: PatchNote[] = [
  {
    at: "2026-09-03T15:12:17.000Z",
    text: { en: "Fixed a bug where suns and black holes stopped being clickable once zoomed out far enough to become squares. Clicking one with a selection active cleared the selection instead of sending it there; they are now clickable at every zoom, the same as zoomed in.", de: "Ein Fehler behoben, bei dem sich Sonnen und Schwarze Löcher nicht mehr anklicken liessen, sobald sie beim Hinauszoomen zu Quadraten wurden. Ein Klick darauf hob bei aktiver Auswahl die Auswahl auf, statt sie dorthin zu schicken; jetzt lassen sie sich bei jeder Zoomstufe anklicken, genau wie beim Hineinzoomen.", es: "Se corrigió un error por el que los soles y los agujeros negros dejaban de poder pulsarse al alejarse lo suficiente para volverse cuadrados. Pulsar uno con una selección activa vaciaba la selección en vez de enviarla allí; ahora se pueden pulsar en cualquier nivel de zoom, igual que al acercar.", fr: "Correction d'un bug où les soleils et les trous noirs cessaient d'être cliquables une fois assez dézoomé pour devenir des carrés. Cliquer dessus avec une sélection active vidait la sélection au lieu de l'y envoyer ; ils sont désormais cliquables à tout niveau de zoom, comme en zoomant.", tr: "Yeterince uzaklaştırılıp kareye dönüştüklerinde güneşlerin ve kara deliklerin artık tıklanamamasına yol açan bir hata giderildi. Bir seçim açıkken birine tıklamak, oraya göndermek yerine seçimi temizliyordu; artık her yakınlaştırma seviyesinde tıklanabiliyorlar, tıpkı yakınlaştırıldığında olduğu gibi.", zh: "修复了一个错误：缩小到恒星和黑洞变成方块后，就无法再点击它们。选区未清空时点击其中之一，会清空选区而不是派遣过去；现在无论缩放到什么程度都可以点击，和放大时一样。" },
  },
  {
    at: "2026-09-03T10:30:00Z",
    text: { en: "Giving a planet, sun or black hole to a clanmate is temporarily disabled. The Give control is gone from the planet, sun and black hole menus and from the selection toolbar.", de: "Das Verschenken eines Planeten, einer Sonne oder eines Schwarzen Lochs an ein Klanmitglied ist vorübergehend deaktiviert. Die Schaltfläche Geben ist aus den Menüs für Planeten, Sonnen und Schwarze Löcher sowie aus der Auswahlleiste verschwunden.", es: "Regalar un planeta, un sol o un agujero negro a un compañero de clan está desactivado temporalmente. El botón Dar ha desaparecido de los menús de planetas, soles y agujeros negros, y de la barra de selección.", fr: "Donner une planète, un soleil ou un trou noir à un membre du clan est temporairement désactivé. Le bouton Donner a disparu des menus des planètes, des soleils et des trous noirs, ainsi que de la barre de sélection.", tr: "Bir gezegeni, güneşi ya da kara deliği bir klan üyesine vermek geçici olarak devre dışı. Ver düğmesi gezegen, güneş ve kara delik menülerinden ve seçim araç çubuğundan kaldırıldı.", zh: "将行星、恒星或黑洞赠送给部落成员的功能暂时停用。赠送按钮已从行星、恒星和黑洞菜单以及选择工具栏中移除。" },
  },
  {
    at: "2026-09-03T09:52:29Z",
    text: { en: "Assault and Salvage now apply when a swarm takes a neutral planet, not only when it takes one another player owns. The send dial already assumed this, so a swarm sent at its exact-capture mark could fall short against a neutral planet and bounce instead of taking it.", de: "Angriff und Bergung wirken jetzt auch, wenn ein Schwarm einen neutralen Planeten einnimmt, nicht nur einen, der einem anderen Spieler gehört. Das Senderad ist bisher schon davon ausgegangen: Ein Schwarm, der bei der exakten Eroberungsmarke losgeschickt wurde, konnte bei einem neutralen Planeten zu kurz kommen und abprallen, statt ihn einzunehmen.", es: "Asalto y Rescate ahora se aplican cuando un enjambre toma un planeta sin dueño, no solo cuando toma uno de otro jugador. El dial de envío ya lo daba por hecho: un enjambre enviado con la marca exacta de captura podía quedarse corto contra un planeta sin dueño y rebotar en vez de tomarlo.", fr: "Assaut et Récupération s'appliquent désormais quand un essaim prend une planète neutre, pas seulement quand il en prend une appartenant à un autre joueur. Le cadran d'envoi le supposait déjà : un essaim envoyé à sa marque de capture exacte pouvait tomber court face à une planète neutre et rebondir au lieu de la prendre.", tr: "Saldırı ve Kurtarma artık bir sürü sahipsiz bir gezegeni aldığında da uygulanıyor, yalnızca başka bir oyuncuya ait olanı aldığında değil. Yollama kadranı bunu zaten varsayıyordu: tam ele geçirme işaretiyle gönderilen bir sürü, sahipsiz bir gezegene karşı yetersiz kalıp onu almak yerine geri sekebiliyordu.", zh: "突击和回收现在在蜂群占领无主行星时也会生效，而不仅是占领其他玩家的行星时。派遣转盘一直是这样计算的：按精确占领标记派出的蜂群，面对无主行星可能会因数量不足而被弹回，无法占领。" },
  },
  {
    at: "2026-09-03T09:23:52Z",
    text: { en: "The game now says so when it loses its connection. After two seconds without one, a notice at the bottom of the screen says whether the browser has no network or the game is reconnecting, that what is on screen is from before the drop, and that nothing you do is being sent. It clears the moment the connection is back. Nothing pauses while you are disconnected: your planets go on producing and swarms go on arriving. Pressing and holding a target with a selection live now shows which of your bodies would fire and how much would arrive, before you let go. The map controls gained zoom-in and zoom-out buttons; tap one for a step, hold it to keep zooming. The top bar now fades at whichever edge has more buttons than fit, and opens scrolled to the account end instead of the help end.", de: "Das Spiel sagt jetzt Bescheid, wenn es die Verbindung verliert. Nach zwei Sekunden ohne Verbindung zeigt eine Meldung am unteren Bildschirmrand, ob der Browser keine Netzwerkverbindung hat oder das Spiel gerade neu verbindet, dass das Angezeigte vom Stand vor dem Abbruch stammt und dass nichts, was du tust, gesendet wird. Sie verschwindet, sobald die Verbindung wieder da ist. Während du getrennt bist, pausiert nichts: Deine Planeten produzieren weiter, und Schwärme kommen weiter an. Wenn du bei einer aktiven Auswahl ein Ziel gedrückt hältst, zeigt das Spiel jetzt schon vor dem Loslassen, welche deiner Körper feuern würden und wie viel ankäme. Die Kartensteuerung hat Zoom-Buttons zum Rein- und Rauszoomen bekommen; ein Tipp zoomt einen Schritt, gedrückt halten zoomt weiter. Die obere Leiste verblasst jetzt an dem Rand, an dem mehr Schaltflächen liegen, als Platz ist, und startet am Konto-Ende statt am Hilfe-Ende.", es: "El juego ahora avisa cuando pierde la conexión. Tras dos segundos sin ella, un aviso en la parte inferior de la pantalla indica si el navegador no tiene conexión de red o si el juego se está reconectando, que lo que se ve es de antes de la caída, y que nada de lo que haces se está enviando. Desaparece en cuanto vuelve la conexión. Nada se detiene mientras estás desconectado: tus planetas siguen produciendo y los enjambres siguen llegando. Mantener pulsado un objetivo con una selección activa ahora muestra, antes de soltar, qué cuerpos dispararían y cuánto llegaría. Los controles del mapa ganaron botones de acercar y alejar; toca uno para un paso, mantenlo pulsado para seguir haciendo zoom. La barra superior ahora se difumina en el borde que tiene más botones de los que caben, y se abre desplazada hasta el extremo de la cuenta en vez del de ayuda.", fr: "Le jeu signale désormais qu'il a perdu sa connexion. Après deux secondes sans connexion, un avis au bas de l'écran indique si le navigateur n'a aucun réseau ou si le jeu se reconnecte, que ce qui est affiché date d'avant la coupure, et que rien de ce que vous faites n'est envoyé. Il disparaît dès que la connexion revient. Rien ne s'arrête pendant que vous êtes déconnecté : vos planètes continuent de produire et les essaims continuent d'arriver. Maintenir appuyé sur une cible avec une sélection active montre désormais, avant de relâcher, lesquels de vos corps tireraient et combien arriverait. Les contrôles de la carte ont gagné des boutons de zoom avant et arrière ; appuyez pour un cran, maintenez pour continuer à zoomer. La barre du haut s'estompe maintenant du côté qui a le plus de boutons non affichés, et s'ouvre défilée jusqu'au bout côté compte plutôt que côté aide.", tr: "Oyun artık bağlantısını kaybettiğinde bunu söylüyor. Bağlantısız iki saniyenin ardından ekranın altında bir bildirim, tarayıcının ağı olmadığını mı yoksa oyunun yeniden bağlandığını mı, gördüğünün bağlantı kopmadan önceki hal olduğunu ve yaptığın hiçbir şeyin gönderilmediğini belirtiyor. Bağlantı geri gelir gelmez kayboluyor. Bağlantın kesikken hiçbir şey durmuyor: gezegenlerin üretmeye, sürüler ulaşmaya devam ediyor. Bir seçim açıkken bir hedefi basılı tutmak, artık bırakmadan önce hangi gövdelerinin ateşleyeceğini ve ne kadarının ulaşacağını gösteriyor. Harita kontrollerine yakınlaştırma ve uzaklaştırma düğmeleri eklendi; bir dokunuş bir adım yakınlaştırır, basılı tutmak yakınlaştırmaya devam eder. Üst çubuk artık sığmayan düğmelerin olduğu kenarda soluyor ve yardım ucu yerine hesap ucuna kaydırılmış olarak açılıyor.", zh: "游戏现在会在断线时提示你。断线两秒后，屏幕底部会出现一条提示，说明浏览器是完全没有网络，还是游戏正在重新连接；提示还会说明当前画面是断线前的状态，你的操作都没有被发送出去。连接恢复的瞬间提示就会消失。断线期间游戏中的一切照常运行：你的行星继续生产，蜂群继续抵达。选择未清空时按住一个目标，现在会在松手前显示哪些己方天体会发射、能到达多少。地图控制区新增了放大和缩小按钮：点一下缩放一档，按住则持续缩放。顶部栏现在会在按钮溢出的一侧显示渐隐效果，并且默认滚动到账户一端，而不是帮助一端。" },
  },
  {
    at: "2026-09-02T10:18:46Z",
    text: { en: "A tab left in the background now drops the map view after 15 seconds and reloads it when you come back. The connection itself still goes after five minutes, as before, and nothing in the game pauses while a tab is in the background. Pages and the game are now sent pre-compressed, which makes the game's main file about 15 percent smaller on a first load.", de: "Ein Tab im Hintergrund gibt jetzt nach 15 Sekunden die Kartenansicht frei und lädt sie neu, wenn du zurückkommst. Die Verbindung selbst wird weiterhin erst nach fünf Minuten getrennt, und im Spiel pausiert währenddessen nichts. Seiten und Spiel werden jetzt vorkomprimiert ausgeliefert, wodurch die Hauptdatei des Spiels beim ersten Laden rund 15 Prozent kleiner ist.", es: "Una pestaña en segundo plano ahora libera la vista del mapa tras 15 segundos y la recarga cuando vuelves. La conexión en sí se sigue cortando a los cinco minutos, como antes, y nada del juego se detiene mientras la pestaña está en segundo plano. Las páginas y el juego se envían ahora precomprimidos, con lo que el archivo principal del juego es un 15 por ciento más pequeño en la primera carga.", fr: "Un onglet en arrière-plan libère maintenant la vue de la carte au bout de 15 secondes et la recharge à votre retour. La connexion elle-même n'est toujours coupée qu'après cinq minutes, comme avant, et rien ne s'arrête dans le jeu pendant ce temps. Les pages et le jeu sont désormais envoyés précompressés, ce qui rend le fichier principal du jeu environ 15 pour cent plus petit au premier chargement.", tr: "Arka planda kalan bir sekme artık 15 saniye sonra harita görünümünü bırakıyor ve geri döndüğünde yeniden yüklüyor. Bağlantının kendisi eskisi gibi ancak beş dakika sonra kesiliyor ve sekme arka plandayken oyunda hiçbir şey durmuyor. Sayfalar ve oyun artık ön sıkıştırmalı gönderiliyor; bu da oyunun ana dosyasını ilk yüklemede yaklaşık yüzde 15 küçültüyor.", zh: "在后台的标签页现在会在 15 秒后释放地图视图，等你回来时重新加载。连接本身仍然像以前一样在五分钟后断开，标签页在后台期间游戏中的一切照常运行。页面和游戏现在以预压缩方式发送，游戏的主文件在首次加载时约小 15%。" },
  },
  {
    at: "2026-08-27T07:13:01Z",
    text: { en: "Restart now puts you on a fresh home system straight away, without leaving the game. It used to drop you on the start screen with a PLAY button, which read as being logged out. Everything you held is still released; username, colour, credits, tech and prestige are kept as before.", de: "Neustart setzt dich jetzt sofort auf ein neues Heimatsystem, ohne das Spiel zu verlassen. Bisher landete man auf dem Startbildschirm mit einer PLAY-Schaltfläche, was wie ein Logout wirkte. Alles, was du gehalten hast, wird weiterhin freigegeben; Benutzername, Farbe, Credits, Technologie und Prestige bleiben wie bisher erhalten.", es: "Reiniciar te coloca ahora en un sistema natal nuevo de inmediato, sin salir del juego. Antes te dejaba en la pantalla de inicio con un botón PLAY, lo que parecía un cierre de sesión. Todo lo que tenías se libera igual que antes; el nombre, el color, los créditos, la tecnología y el prestigio se conservan.", fr: "Redémarrer vous place désormais immédiatement sur un nouveau système natal, sans quitter le jeu. Auparavant, vous vous retrouviez sur l'écran d'accueil avec un bouton PLAY, ce qui ressemblait à une déconnexion. Tout ce que vous déteniez est toujours libéré ; le nom, la couleur, les crédits, la technologie et le prestige sont conservés comme avant.", tr: "Yeniden başlatmak artık oyundan çıkmadan seni hemen yeni bir ana sisteme koyuyor. Önceden seni PLAY düğmesiyle başlangıç ekranına atıyordu, bu da çıkış yapmış gibi görünüyordu. Elindeki her şey yine serbest bırakılıyor; kullanıcı adı, renk, kredi, teknoloji ve prestij eskisi gibi korunuyor.", zh: "重新开始现在会立刻把你放到一个新的母星系，不再离开游戏。以前会把你送回带有 PLAY 按钮的起始界面，看起来像是被登出了。你持有的一切仍会被释放；用户名、颜色、点数、科技和声望照旧保留。" },
  },
  {
    at: "2026-08-27T07:05:49Z",
    text: { en: "Only guest accounts are fingerprinted, for the one guest per device limit. A verified account is not: nothing is recorded when it enters, and the fingerprint a guest held is dropped when it links an email or logs into an account. A verified account that loses its stored login is given a fresh guest on that device; logging in from the account panel with the same email discards that guest and restores the account.", de: "Nur Gastkonten werden per Fingerabdruck erfasst, für die Grenze von einem Gast pro Gerät. Ein bestätigtes Konto nicht: Beim Betreten wird nichts gespeichert, und der Fingerabdruck eines Gasts wird gelöscht, sobald er eine E-Mail verknüpft oder sich in ein Konto einloggt. Ein bestätigtes Konto, dessen gespeicherte Anmeldung verloren geht, erhält auf diesem Gerät einen neuen Gast; das Einloggen im Kontobereich mit derselben E-Mail verwirft diesen Gast und stellt das Konto wieder her.", es: "Solo las cuentas de invitado se registran por huella digital, para el límite de un invitado por dispositivo. Una cuenta verificada no: no se guarda nada al entrar, y la huella que tenía un invitado se elimina cuando vincula un correo o inicia sesión en una cuenta. Una cuenta verificada que pierde su acceso guardado recibe un invitado nuevo en ese dispositivo; iniciar sesión desde el panel de cuenta con el mismo correo descarta ese invitado y restaura la cuenta.", fr: "Seuls les comptes invités sont identifiés par empreinte, pour la limite d'un invité par appareil. Un compte vérifié ne l'est pas : rien n'est enregistré à l'entrée, et l'empreinte d'un invité est supprimée lorsqu'il lie une adresse ou se connecte à un compte. Un compte vérifié qui perd sa connexion enregistrée reçoit un nouvel invité sur cet appareil ; se connecter depuis le panneau du compte avec la même adresse supprime cet invité et rétablit le compte.", tr: "Cihaz başına bir misafir sınırı için yalnızca misafir hesaplar parmak iziyle kaydediliyor. Doğrulanmış bir hesap kaydedilmiyor: girişte hiçbir şey saklanmıyor ve bir misafirin parmak izi, e-posta bağladığında ya da bir hesaba giriş yaptığında siliniyor. Kayıtlı girişini kaybeden doğrulanmış bir hesaba o cihazda yeni bir misafir veriliyor; hesap panelinden aynı e-postayla giriş yapmak o misafiri atıp hesabı geri getiriyor.", zh: "只有访客账户会被记录设备指纹，用于每台设备一个访客的限制。已验证账户不会：进入时不记录任何内容，访客持有的指纹在绑定邮箱或登录账户时会被删除。已验证账户若丢失保存的登录信息，会在该设备上获得一个新访客；在账户面板用同一邮箱登录即可丢弃该访客并恢复账户。" },
  },
  {
    at: "2026-08-27T06:56:31Z",
    text: { en: "Logging in no longer goes quiet after a code is accepted. The entry screen now shows each step (connecting, browser check, entering the galaxy) and reports an error instead of leaving the form on screen. Returning to an account you already have no longer waits on the browser check, and a check or a server call that never answers now times out with a message rather than hanging. A code request is limited to 5 per account and 12 per network address every 15 minutes; it used to be 5 per address.", de: "Das Anmelden bleibt nach einem angenommenen Code nicht mehr stumm. Der Startbildschirm zeigt jetzt jeden Schritt (Verbinden, Browser-Prüfung, Betreten der Galaxie) und meldet einen Fehler, statt das Formular stehen zu lassen. Die Rückkehr in ein bestehendes Konto wartet nicht mehr auf die Browser-Prüfung, und eine Prüfung oder ein Serveraufruf ohne Antwort läuft jetzt mit einer Meldung ab, statt zu hängen. Codes sind auf 5 pro Konto und 12 pro Netzwerkadresse alle 15 Minuten begrenzt; bisher waren es 5 pro Adresse.", es: "Iniciar sesión ya no se queda en silencio tras aceptar un código. La pantalla de entrada muestra ahora cada paso (conectando, comprobación del navegador, entrando en la galaxia) e informa de un error en vez de dejar el formulario en pantalla. Volver a una cuenta que ya tienes ya no espera a la comprobación del navegador, y una comprobación o una llamada al servidor sin respuesta ahora caduca con un mensaje en lugar de colgarse. Las solicitudes de código se limitan a 5 por cuenta y 12 por dirección de red cada 15 minutos; antes eran 5 por dirección.", fr: "La connexion ne reste plus silencieuse après l'acceptation d'un code. L'écran d'entrée affiche maintenant chaque étape (connexion, vérification du navigateur, entrée dans la galaxie) et signale une erreur au lieu de laisser le formulaire à l'écran. Revenir sur un compte existant n'attend plus la vérification du navigateur, et une vérification ou un appel au serveur sans réponse expire maintenant avec un message au lieu de rester bloqué. Les demandes de code sont limitées à 5 par compte et 12 par adresse réseau toutes les 15 minutes ; c'était 5 par adresse.", tr: "Giriş yapmak, bir kod kabul edildikten sonra artık sessiz kalmıyor. Giriş ekranı artık her adımı gösteriyor (bağlanma, tarayıcı denetimi, galaksiye giriş) ve formu ekranda bırakmak yerine hata bildiriyor. Zaten sahip olduğun bir hesaba dönmek artık tarayıcı denetimini beklemiyor; yanıt vermeyen bir denetim ya da sunucu çağrısı takılı kalmak yerine bir mesajla zaman aşımına uğruyor. Kod istekleri her 15 dakikada hesap başına 5 ve ağ adresi başına 12 ile sınırlı; önceden adres başına 5'ti.", zh: "输入验证码后，登录不再毫无反应。进入界面现在会显示每一步（连接中、浏览器检查、进入星系），出错时给出提示，而不是把表单留在屏幕上。回到已有账户不再等待浏览器检查；没有响应的检查或服务器调用现在会超时并提示，而不是一直卡住。验证码请求限制为每 15 分钟每账户 5 次、每网络地址 12 次；之前是每地址 5 次。" },
  },
  {
    at: "2026-08-27T06:04:34Z",
    text: { en: "Holding C while dragging onto a planet you or an ally already own now sends exactly the probes it still needs for its next level, instead of doing nothing. The send dial marks the same amount, labelled \"levels up\". It funds one level, priced against the garrison the planet will have when the swarm lands, and with Auto on the upgrade happens on arrival. A planet at max level, one that can already afford its next level, and a meteorite all open the dial as before.", de: "C halten und auf einen Planeten ziehen, der dir oder einem Verbündeten gehört, schickt jetzt genau die Sonden, die ihm für die nächste Stufe noch fehlen, statt nichts zu tun. Das Senderad markiert dieselbe Menge, beschriftet mit «stuft es auf». Es zahlt eine Stufe, gerechnet auf die Garnison, die der Planet beim Eintreffen des Schwarms hat; mit Auto erfolgt der Ausbau bei der Ankunft. Ein Planet auf der Höchststufe, einer, der sich die nächste Stufe schon leisten kann, und ein Meteorit öffnen wie bisher das Rad.", es: "Mantener C al arrastrar sobre un planeta tuyo o de un aliado envía ahora justo las sondas que le faltan para su siguiente nivel, en vez de no hacer nada. El dial de envío marca la misma cantidad, con la etiqueta «lo mejora». Paga un nivel, calculado sobre la guarnición que el planeta tendrá cuando llegue el enjambre, y con Auto activado la mejora se produce al llegar. Un planeta al nivel máximo, uno que ya puede pagar su siguiente nivel y un meteorito abren el dial como antes.", fr: "Maintenir C en glissant sur une planète à vous ou à un allié envoie maintenant juste les sondes qu'il lui manque pour son niveau suivant, au lieu de ne rien faire. Le cadran d'envoi marque la même quantité, étiquetée « la fait monter ». Il paie un niveau, calculé sur la garnison que la planète aura à l'arrivée de l'essaim, et avec Auto activé l'amélioration se fait à l'arrivée. Une planète au niveau maximum, une qui peut déjà payer son niveau suivant et une météorite ouvrent le cadran comme avant.", tr: "C'yi basılı tutup kendine ya da bir müttefikine ait bir gezegene sürüklemek artık hiçbir şey yapmak yerine sonraki seviyesi için eksik olan sondaları tam tamına yolluyor. Yollama kadranı aynı miktarı \"seviye atlatır\" etiketiyle işaretliyor. Bir seviye ödüyor, sürü vardığında gezegenin sahip olacağı garnizona göre hesaplanarak; Oto açıkken yükseltme varışta gerçekleşiyor. En üst seviyedeki bir gezegen, sonraki seviyesini zaten karşılayabilen bir gezegen ve bir göktaşı eskisi gibi kadranı açıyor.", zh: "按住 C 拖到你或盟友已拥有的行星上，现在会派出它升级到下一级所缺的探针，而不再是没有反应。派遣转盘会标出同样的数量，标签为\"可升级\"。它只付一级，按蜂群抵达时行星将持有的驻军计算；开启自动后，升级在抵达的那一刻完成。已到最高级的行星、已能支付下一级的行星和陨石，仍然像以前一样打开转盘。" },
  },
  {
    at: "2026-08-26T19:49:42Z",
    text: { en: "Collapsing a galaxy no longer pays 100 credits. The prestige level is now the whole reward, and it goes to every clan member holding a sun in the collapsed galaxy as well as to the player who owned the black hole. One level each, however many suns they held; a member who held nothing there gains nothing. Credits still come from meteorites, quests and invites.", de: "Ein Galaxienkollaps zahlt keine 100 Credits mehr. Die Prestige-Stufe ist jetzt die ganze Belohnung, und sie geht an jedes Clanmitglied mit einer Sonne in der kollabierten Galaxie sowie an den Spieler, dem das Schwarze Loch gehörte. Je eine Stufe, egal wie viele Sonnen es waren; wer dort nichts hielt, bekommt nichts. Credits kommen weiter von Meteoriten, Quests und Einladungen.", es: "Colapsar una galaxia ya no paga 100 créditos. El nivel de prestigio es ahora toda la recompensa, y se lo lleva cada miembro del clan con un sol en la galaxia colapsada, además del jugador dueño del agujero negro. Un nivel cada uno, sin importar cuántos soles tuvieran; quien no tuviera nada allí no gana nada. Los créditos siguen viniendo de meteoritos, misiones e invitaciones.", fr: "Faire s'effondrer une galaxie ne rapporte plus 100 crédits. Le niveau de prestige est maintenant toute la récompense, et il va à chaque membre de clan possédant un soleil dans la galaxie effondrée ainsi qu'au joueur qui possédait le trou noir. Un niveau chacun, quel que soit le nombre de soleils ; un membre qui n'y possédait rien ne gagne rien. Les crédits viennent toujours des météorites, des quêtes et des invitations.", tr: "Bir galaksiyi çökertmek artık 100 kredi ödemiyor. Prestij seviyesi artık ödülün tamamı ve çöken galakside güneş tutan her klan üyesine, ayrıca kara deliğin sahibi oyuncuya veriliyor. Kaç güneş tuttuklarına bakılmaksızın birer seviye; orada hiçbir şey tutmayan üye hiçbir şey kazanmıyor. Krediler hâlâ göktaşlarından, görevlerden ve davetlerden geliyor.", zh: "坍缩星系不再支付 100 点数。威望等级现在就是全部奖励，除了拥有黑洞的玩家，在坍缩星系中持有恒星的每位部落成员都会获得。无论持有多少颗恒星，各得一级；在那里什么都没有的成员则不会获得。点数仍然来自陨石、任务和邀请。" },
  },
  {
    at: "2026-08-26T14:38:00Z",
    text: { en: "The Command Center's match list is now sortable and paged. Clicking the ID, Level or Probes header orders the list by that column, and clicking it again reverses it; the list opens on probes, highest first. It used to stop after the first 100 matches, which are now paged through instead.", de: "Die Trefferliste der Kommandozentrale lässt sich jetzt sortieren und blättern. Ein Klick auf die Spalte ID, Stufe oder Sonden sortiert die Liste danach, ein weiterer Klick kehrt die Richtung um; die Liste beginnt bei den Sonden, absteigend. Bisher endete sie nach den ersten 100 Treffern, jetzt lässt sich durch alle blättern.", es: "La lista de coincidencias del Centro de mando ahora se puede ordenar y paginar. Pulsar la cabecera ID, Nivel o Sondas ordena la lista por esa columna, y volver a pulsarla invierte el orden; empieza por las sondas, de mayor a menor. Antes se cortaba en las primeras 100 coincidencias; ahora se pasa página por todas.", fr: "La liste des correspondances du Centre de commandement se trie et se feuillette maintenant. Un clic sur l'en-tête ID, Niveau ou Sondes ordonne la liste selon cette colonne, un second clic inverse l'ordre ; elle s'ouvre sur les sondes, de la plus grande à la plus petite. Elle s'arrêtait aux 100 premières correspondances, on les parcourt maintenant page par page.", tr: "Komuta Merkezi'nin eşleşme listesi artık sıralanabiliyor ve sayfalanıyor. ID, Seviye veya Sonda başlığına tıklamak listeyi o sütuna göre sıralıyor, tekrar tıklamak yönü çeviriyor; liste sondaya göre, çoktan aza açılıyor. Eskiden ilk 100 eşleşmeden sonra kesiliyordu, şimdi hepsi sayfalar arasında geziliyor.", zh: "指挥中心的匹配列表现在可以排序和翻页。点击编号、等级或探针表头，列表就按该列排序，再点一次反转顺序；列表默认按探针从多到少排列。以前列表在前 100 个匹配处截断，现在可以翻页看完全部。" },
  },
  {
    at: "2026-08-26T05:43:00Z",
    text: { en: "A saved Command Center preset can now run on a schedule, every 15 minutes to once a day. A scheduled run works like Apply: it needs the subscription, spends CPU per changed body, and is skipped when the pool cannot cover it. Presets that select on the map cannot be scheduled.", de: "Eine gespeicherte Vorlage der Kommandozentrale kann jetzt nach Zeitplan laufen, alle 15 Minuten bis einmal am Tag. Ein geplanter Lauf funktioniert wie Anwenden: Er braucht das Abo, kostet CPU pro geändertem Körper und wird übersprungen, wenn der Vorrat nicht reicht. Vorlagen, die auf der Karte auswählen, lassen sich nicht planen.", es: "Un preajuste guardado del Centro de mando ahora puede ejecutarse de forma programada, cada 15 minutos hasta una vez al día. Una ejecución programada funciona como Aplicar: necesita la suscripción, gasta CPU por cuerpo cambiado y se omite cuando la reserva no alcanza. Los preajustes que seleccionan en el mapa no se pueden programar.", fr: "Un préréglage enregistré du Centre de commandement peut maintenant s'exécuter selon un planning, toutes les 15 minutes jusqu'à une fois par jour. Une exécution planifiée fonctionne comme Appliquer : elle exige l'abonnement, dépense du CPU par corps modifié et est ignorée quand la réserve ne suffit pas. Les préréglages qui sélectionnent sur la carte ne peuvent pas être planifiés.", tr: "Kayıtlı bir Komuta Merkezi hazır ayarı artık zamanlanarak çalışabiliyor, 15 dakikada birden günde bire kadar. Zamanlanmış çalıştırma Uygula gibi işler: abonelik gerektirir, değişen her gök cismi için CPU harcar ve havuz yetmezse atlanır. Haritada seçim yapan hazır ayarlar zamanlanamaz.", zh: "保存的指挥中心预设现在可以定时运行，间隔从 15 分钟到一天一次。定时运行与「应用」相同：需要订阅，按更改的天体数量消耗 CPU，CPU 池不够时会跳过。在地图上选中的预设无法定时。" },
  },
  {
    at: "2026-08-25T11:32:10Z",
    text: { en: "The tech upgrades are now a tree with four branches. Economy runs Construction to Terraforming to Conversion, Offense runs Assault to Salvage, Defense runs Defense to Toughness, and Logistics runs Velocity to Navigation. The first step in a branch needs level 20 in the one above it, the second needs level 40. A requirement only decides when an upgrade unlocks: any upgrade you already hold a level in stays open, so nothing you have bought is affected.", de: "Die Technologie-Upgrades sind jetzt ein Baum mit vier Zweigen. Wirtschaft führt von Konstruktion über Terraforming zu Umwandlung, Angriff von Angriff zu Bergung, Verteidigung von Verteidigung zu Zähigkeit und Logistik von Geschwindigkeit zu Navigation. Der erste Schritt in einem Zweig braucht Stufe 20 im Vorgänger, der zweite Stufe 40. Eine Voraussetzung entscheidet nur, wann ein Upgrade freigeschaltet wird: Was du bereits auf einer Stufe hast, bleibt offen, an deinen gekauften Stufen ändert sich also nichts.", es: "Las mejoras tecnológicas son ahora un árbol de cuatro ramas. Economía va de Construcción a Terraformación y a Conversión, Ataque de Asalto a Rescate, Defensa de Defensa a Resistencia, y Logística de Velocidad a Navegación. El primer paso de una rama necesita nivel 20 en la anterior, el segundo nivel 40. Un requisito solo decide cuándo se desbloquea una mejora: la que ya tengas a algún nivel sigue abierta, así que nada de lo comprado se ve afectado.", fr: "Les améliorations technologiques forment maintenant un arbre à quatre branches. Économie va de Construction à Terraformation puis Conversion, Attaque d'Assaut à Récupération, Défense de Défense à Endurance, et Logistique de Vitesse à Navigation. Le premier palier d'une branche demande le niveau 20 dans la précédente, le second le niveau 40. Un prérequis décide seulement du moment où une amélioration se débloque : celle où vous avez déjà un niveau reste ouverte, rien de ce que vous avez acheté n'est touché.", tr: "Teknoloji yükseltmeleri artık dört dallı bir ağaç. Ekonomi İnşa'dan Terraform'a oradan Dönüşüm'e, Saldırı Saldırı'dan Kurtarma'ya, Savunma Savunma'dan Dayanıklılık'a, Lojistik ise Hız'dan Seyrüsefer'e gidiyor. Bir dalın ilk adımı bir öncekinde 20. seviye, ikinci adımı 40. seviye istiyor. Bir koşul yalnızca bir yükseltmenin ne zaman açılacağını belirler: hâlihazırda bir seviyeye sahip olduğun yükseltme açık kalır, yani aldıkların etkilenmez.", zh: "科技升级现在是一棵有四条分支的树。经济从建造到改造再到转化，进攻从突击到回收，防御从防御到韧性，后勤从速度到导航。分支里的第一步需要前一项达到 20 级，第二步需要 40 级。前置条件只决定一项升级何时解锁：你已经有等级的升级会保持开放，所以已经买到的东西不受影响。" },
  },
  {
    at: "2026-08-25T11:02:14Z",
    text: { en: "New tech upgrade: Terraforming. A planet inside a friendly sun's radius pays 0.5% per level less for its next level, so at level 100 a level-1 planet costs 50 probes instead of 100. Upgrade automation waits for the discounted price rather than the old one.", de: "Neues Technologie-Upgrade: Terraforming. Ein Planet im Radius einer befreundeten Sonne zahlt pro Stufe 0,5% weniger für seine nächste Stufe, auf Stufe 100 kostet ein Planet der Stufe 1 also 50 statt 100 Sonden. Die Ausbau-Automatik wartet auf den ermässigten Preis statt auf den alten.", es: "Nueva mejora tecnológica: Terraformación. Un planeta dentro del radio de un sol aliado paga un 0,5% menos por nivel por su siguiente nivel, así que en el nivel 100 un planeta de nivel 1 cuesta 50 sondas en vez de 100. La automatización de mejora espera el precio rebajado en lugar del antiguo.", fr: "Nouvelle amélioration technologique : Terraformation. Une planète située dans le rayon d'un soleil allié paie 0,5% de moins par niveau pour son niveau suivant, si bien qu'au niveau 100 une planète de niveau 1 coûte 50 sondes au lieu de 100. L'automatisation d'amélioration attend le prix réduit et non l'ancien.", tr: "Yeni teknoloji yükseltmesi: Terraform. Dost bir güneşin yarıçapındaki bir gezegen bir sonraki seviyesi için her seviye başına %0,5 daha az öder, yani 100. seviyede 1. seviye bir gezegen 100 yerine 50 sondaya gelir. Yükseltme otomasyonu eskisi yerine indirimli fiyatı bekler.", zh: "新科技升级：改造。位于友方恒星半径内的行星，升下一级每级少付 0.5%，因此 100 级时 1 级行星只要 50 个探针而不是 100 个。升级自动化也改为等待折后价，而不是原价。" },
  },
  {
    at: "2026-08-25T10:49:03Z",
    text: { en: "New tech upgrade: Navigation. A swarm launched near a friendly sun loses 0.5% per level less at a galaxy border, so at level 100 a crossing costs half what it did. A galaxy still inside its spawn grace period is closed rather than expensive, and no level of Navigation opens it. Automations keep waiting for the undiscounted amount, the same way they keep paying the full conversion price.", de: "Neues Technologie-Upgrade: Navigation. Ein nahe einer befreundeten Sonne gestarteter Schwarm verliert an einer Galaxiengrenze pro Stufe 0,5% weniger, auf Stufe 100 kostet eine Überquerung also die Hälfte. Eine Galaxie in ihrer Schonfrist ist geschlossen und nicht bloss teuer, keine Stufe Navigation öffnet sie. Automatiken warten weiter auf die unrabattierte Menge, so wie sie auch den vollen Umwandlungspreis zahlen.", es: "Nueva mejora tecnológica: Navegación. Un enjambre salido cerca de un sol aliado pierde un 0,5% menos por nivel en la frontera de una galaxia, así que en el nivel 100 cruzar cuesta la mitad. Una galaxia dentro de su periodo de gracia está cerrada, no cara, y ningún nivel de Navegación la abre. Las automatizaciones siguen esperando la cantidad sin descuento, igual que siguen pagando el precio entero de conversión.", fr: "Nouvelle amélioration technologique : Navigation. Un essaim lancé près d'un soleil allié perd 0,5% de moins par niveau à la frontière d'une galaxie, si bien qu'au niveau 100 une traversée coûte moitié moins. Une galaxie encore dans sa période de grâce est fermée et non pas chère, et aucun niveau de Navigation ne l'ouvre. Les automatisations continuent d'attendre le montant non réduit, comme elles continuent de payer le prix plein de conversion.", tr: "Yeni teknoloji yükseltmesi: Seyrüsefer. Dost bir güneşin yakınından fırlatılan bir sürü galaksi sınırında her seviye için %0,5 daha az kaybediyor, yani 100. seviyede bir geçiş yarı fiyatına geliyor. Hoşgörü süresindeki bir galaksi pahalı değil kapalıdır ve hiçbir Seyrüsefer seviyesi onu açmaz. Otomasyonlar indirimsiz miktarı beklemeye devam ediyor, tam dönüşüm fiyatını ödemeye devam ettikleri gibi.", zh: "新科技升级：导航。从友方恒星附近起飞的蜂群，穿越星系边界时每级少损失 0.5%，因此 100 级时穿越只花从前的一半。仍处于宽限期的星系是关闭而不是昂贵，再高的导航等级也打不开它。自动化仍按未打折的数量等待，就像它们仍按全价折算一样。" },
  },
  {
    at: "2026-08-25T09:43:23Z",
    text: { en: "New tech upgrade: Salvage. When a swarm launched near a friendly sun takes a planet, 0.5% per level of the probes it spent breaking the garrison join the new one. Toughness for the attacker, except it fires on every capture rather than only when you are attacked. It never changes who wins, only what is left standing afterwards.", de: "Neues Technologie-Upgrade: Bergung. Nimmt ein nahe einer befreundeten Sonne gestarteter Schwarm einen Planeten ein, kommen pro Stufe 0,5% der beim Durchbrechen verbrauchten Sonden der neuen Garnison zugute. Zähigkeit für den Angreifer, nur greift sie bei jeder Einnahme statt nur dann, wenn du angegriffen wirst. Wer gewinnt, ändert sie nie, nur was danach übrig bleibt.", es: "Nueva mejora tecnológica: Rescate. Cuando un enjambre salido cerca de un sol aliado toma un planeta, un 0,5% por nivel de las sondas que gastó en romper la guarnición se suma a la nueva. Es la Resistencia del atacante, salvo que salta en cada conquista y no solo cuando te atacan. Nunca cambia quién gana, solo lo que queda en pie después.", fr: "Nouvelle amélioration technologique : Récupération. Quand un essaim lancé près d'un soleil allié prend une planète, 0,5% par niveau des sondes dépensées à percer la garnison rejoignent la nouvelle. C'est l'Endurance de l'attaquant, sauf qu'elle joue à chaque prise et pas seulement quand on vous attaque. Elle ne change jamais qui gagne, seulement ce qui reste debout ensuite.", tr: "Yeni teknoloji yükseltmesi: Kurtarma. Dost bir güneşin yakınından fırlatılan bir sürü bir gezegeni aldığında, garnizonu kırmak için harcadığı sondaların her seviye için %0,5'i yeni garnizona katılıyor. Saldıranın Dayanıklılığı; farkı, sen saldırıya uğradığında değil her ele geçirmede işlemesi. Kimin kazandığını hiç değiştirmiyor, yalnızca sonrasında ayakta kalanı.", zh: "新科技升级：回收。从友方恒星附近起飞的蜂群攻占行星时，突破驻军所耗探针每级有 0.5% 并入新驻军。这是进攻方的韧性，区别在于每次攻占都会生效，而不是只在你被攻击时。它绝不改变谁获胜，只改变战后还剩下多少。" },
  },
  {
    at: "2026-08-25T09:23:23Z",
    text: { en: "New tech upgrade: Assault. Probes count for 1% more per level when the swarm launched from near a friendly sun, the mirror of Defense on the attacking side. Assault and Defense at the same level cancel exactly. The send dial reads your level and marks the lower requirement, so an attack never lands for more than the dial promised.", de: "Neues Technologie-Upgrade: Angriff. Sonden zählen pro Stufe 1% mehr, wenn der Schwarm nahe einer befreundeten Sonne gestartet ist, das Gegenstück zur Verteidigung auf der Angriffsseite. Angriff und Verteidigung auf gleicher Stufe heben sich genau auf. Das Senderad liest deine Stufe und markiert die niedrigere Schwelle, ein Angriff landet also nie mit mehr, als das Rad versprochen hat.", es: "Nueva mejora tecnológica: Asalto. Las sondas cuentan un 1% más por nivel cuando el enjambre salió cerca de un sol aliado, el reflejo de Defensa en el lado atacante. Asalto y Defensa al mismo nivel se anulan exactamente. El dial de envío lee tu nivel y marca el requisito menor, así que un ataque nunca llega con más de lo que el dial prometió.", fr: "Nouvelle amélioration technologique : Assaut. Les sondes comptent pour 1% de plus par niveau quand l'essaim est lancé depuis près d'un soleil allié, le miroir de Défense du côté de l'attaque. Assaut et Défense au même niveau s'annulent exactement. Le cadran d'envoi lit votre niveau et marque l'exigence abaissée, si bien qu'une attaque n'arrive jamais avec plus que ce que le cadran a promis.", tr: "Yeni teknoloji yükseltmesi: Saldırı. Sürü dost bir güneşin yakınından fırlatıldığında sondalar her seviye için %1 daha fazla sayılıyor; saldırı tarafında Savunma'nın aynadaki karşılığı. Aynı seviyedeki Saldırı ve Savunma birbirini tam olarak götürüyor. Yollama kadranı seviyeni okuyup düşen eşiği işaretliyor, yani bir saldırı kadranın söz verdiğinden fazlasıyla inmiyor.", zh: "新科技升级：突击。蜂群若从友方恒星附近起飞，探针每级多算 1%，是防御在进攻一侧的镜像。同级的突击与防御正好相抵。派遣转盘会读到你的等级并标出降低后的门槛，所以一次进攻绝不会比转盘承诺的多带人手落地。" },
  },
  {
    at: "2026-08-25T08:45:00Z",
    text: { en: "A black hole can now be added to the map selection from its own menu, and a selection of black holes can be given to a clanmate. NoAuto now works on a selection of suns as well as planets, clearing their relays.", de: "Ein Schwarzes Loch lässt sich jetzt über sein eigenes Menü zur Kartenauswahl hinzufügen, und eine Auswahl von Schwarzen Löchern lässt sich einem Clanmitglied übergeben. AutoAus wirkt jetzt auch auf eine Auswahl von Sonnen, nicht nur auf Planeten, und entfernt deren Weiterleitungen.", es: "Ahora se puede añadir un agujero negro a la selección del mapa desde su propio menú, y dar una selección de agujeros negros a un compañero de clan. SinAuto ahora funciona también en una selección de soles además de planetas, y borra sus repartos.", fr: "Vous pouvez maintenant ajouter un trou noir à la sélection sur la carte depuis son propre menu, et céder une sélection de trous noirs à un membre de clan. SansAuto agit maintenant aussi sur une sélection de soleils, pas seulement de planètes, et supprime leurs transferts.", tr: "Bir kara delik artık kendi menüsünden harita seçimine eklenebiliyor ve bir kara delik seçimi bir klan arkadaşına verilebiliyor. OtoKapat artık gezegenlerin yanı sıra güneş seçiminde de çalışıyor ve aktarımlarını temizliyor.", zh: "黑洞现在可以通过自己的菜单加入地图选中，选中的一组黑洞也可以赠予一名战团成员。清自动现在不仅对行星生效，也能用在恒星选区上，会清空它们的转发。" },
  },
  {
    at: "2026-08-25T08:20:00Z",
    text: { en: "Sun relays now take a threshold, like every other automation. A sun forwarding to another sun waits for the number of super-probes you pick, from 1 to 10,000. At 1 it forwards as soon as it has anything, which is what a sun relay always did, and relays that already exist keep that setting. Holding SPACE while dragging from a sun sets the lowest threshold; the dial's Auto is where a higher one is picked.", de: "Sonnenweiterleitungen nehmen jetzt eine Schwelle wie jede andere Automatik. Eine Sonne, die an eine andere Sonne weiterleitet, wartet auf die Anzahl Supersonden, die du wählst, von 1 bis 10'000. Bei 1 leitet sie weiter, sobald sie überhaupt etwas hat, was eine Sonnenweiterleitung schon immer getan hat, und bereits bestehende Weiterleitungen behalten diese Einstellung. Hältst du beim Ziehen von einer Sonne die LEERTASTE, setzt du die niedrigste Schwelle; eine höhere wählst du über Auto am Rad.", es: "Los repartos de sol ahora toman un umbral, como cualquier otra automatización. Un sol que pasa a otro sol espera el número de supersondas que eliges, de 1 a 10.000. En 1 pasa en cuanto tiene algo, que es lo que un reparto de sol siempre hizo, y los repartos que ya existen mantienen ese ajuste. Mantener ESPACIO mientras arrastras desde un sol pone el umbral más bajo; el Auto del disco es donde se elige uno más alto.", fr: "Les transferts entre soleils prennent maintenant un seuil, comme toute autre automatisation. Un soleil qui transfère vers un autre soleil attend le nombre de supersondes que vous choisissez, de 1 à 10 000. À 1, il transfère dès qu'il en a, ce qu'un transfert solaire a toujours fait, et les transferts déjà existants gardent ce réglage. Maintenir ESPACE en faisant glisser depuis un soleil règle le seuil le plus bas ; l'Auto du cadran permet d'en choisir un plus élevé.", tr: "Güneş aktarımları artık diğer tüm otomasyonlar gibi bir eşik alıyor. Başka bir güneşe ileten bir güneş, seçtiğin süper sonda sayısını bekliyor, 1'den 10.000'e kadar. 1'de eline bir şey geçer geçmez iletiyor; bir güneş aktarımı hep böyle yapardı, zaten var olan aktarımlar da bu ayarı koruyor. Bir güneşten sürüklerken BOŞLUK tuşunu basılı tutmak en düşük eşiği ayarlıyor; daha yükseğini kadranın Oto'suyla seçersin.", zh: "恒星转发现在和其他自动化一样需要设置阈值。恒星转发给另一颗恒星时，会先等到攒够你选定的超级探针数量，1 到 10'000 之间可选。设为 1 时，它一有东西就立刻转发，这正是恒星转发一直以来的做法，已有的转发会保留这个设置。从恒星拖出时按住空格键，会设为它能接受的最低阈值；转盘上的自动用来选更高的阈值。" },
  },
  {
    at: "2026-08-25T07:11:44Z",
    text: { en: "The send dial now takes the same keys as a launch drag: 1 to 9 and 0 send that share of the garrison, C sends exactly enough to take the target, and Enter sends the amount the dial is set to.", de: "Das Senderad nimmt jetzt dieselben Tasten wie ein Startzug: 1 bis 9 und 0 schicken den entsprechenden Anteil der Garnison, C schickt genau so viel, wie das Ziel einnimmt, und Enter schickt die eingestellte Menge.", es: "El dial de envío acepta ahora las mismas teclas que un arrastre de lanzamiento: del 1 al 9 y el 0 envían esa parte de la guarnición, C envía justo lo necesario para tomar el objetivo, e Intro envía la cantidad marcada en el dial.", fr: "Le cadran d'envoi accepte maintenant les mêmes touches qu'un glissement de lancement : 1 à 9 et 0 envoient cette part de la garnison, C envoie juste assez pour prendre la cible, et Entrée envoie la quantité réglée sur le cadran.", tr: "Yollama kadranı artık fırlatma sürüklemesiyle aynı tuşları kabul ediyor: 1'den 9'a ve 0 garnizonun o kadarını yolluyor, C hedefi almaya tam yetecek kadarını yolluyor, Enter ise kadranda ayarlı miktarı yolluyor.", zh: "派遣转盘现在接受与拖动派遣相同的按键：1 到 9 和 0 派出相应比例的驻军，C 派出正好攻占目标的数量，Enter 派出转盘上设定的数量。" },
  },
  {
    at: "2026-08-24T15:46:39Z",
    text: { en: "The universe now always keeps one galaxy with room left in it that can be attacked from outside. While every such galaxy is still shielded, a new one is created with no border at all: no shield, and no border toll at any age. Nobody spawns there, and taking its black hole makes another open galaxy appear elsewhere. New players now always spawn in a galaxy whose shield still holds, so a galaxy stops taking new players once its border opens.", de: "Das Universum hält jetzt immer eine Galaxie mit freiem Platz bereit, die von aussen angegriffen werden kann. Solange jede solche Galaxie noch geschützt ist, wird eine neue ohne jede Grenze erstellt: ohne Schutz und ohne Grenzzoll in jedem Alter. Dort spawnt niemand, und wer ihr Schwarzes Loch nimmt, lässt anderswo eine weitere offene Galaxie entstehen. Neue Spieler spawnen jetzt immer in einer Galaxie, deren Schutz noch hält, womit eine Galaxie keine neuen Spieler mehr aufnimmt, sobald ihre Grenze offen ist.", es: "El universo mantiene ahora siempre una galaxia con espacio libre que se puede atacar desde fuera. Mientras todas esas galaxias sigan protegidas, se crea una nueva sin frontera alguna: sin protección y sin peaje de frontera a ninguna edad. Nadie aparece ahí, y quien tome su agujero negro hace que se abra otra galaxia en otro lugar. Los jugadores nuevos aparecen ahora siempre en una galaxia cuya protección sigue en pie, de modo que una galaxia deja de admitir jugadores nuevos en cuanto se abre su frontera.", fr: "L'univers garde maintenant toujours une galaxie avec de la place qui peut être attaquée depuis l'extérieur. Tant que toutes ces galaxies sont encore protégées, une nouvelle est créée sans aucune frontière : sans protection et sans péage de frontière à tout âge. Personne n'y apparaît, et prendre son trou noir en fait ouvrir une autre ailleurs. Les nouveaux joueurs apparaissent maintenant toujours dans une galaxie dont la protection tient encore, si bien qu'une galaxie n'accueille plus de nouveaux joueurs dès que sa frontière s'ouvre.", tr: "Evren artık her zaman dışarıdan saldırılabilecek, yeri boş bir galaksi tutuyor. Böyle her galaksi hâlâ korunuyorken hiç sınırı olmayan yeni bir galaksi oluşturuluyor: korumasız ve her yaşta sınır bedeli olmadan. Orada kimse doğmuyor ve kara deliğini alan biri başka bir yerde yeni bir açık galaksi açılmasına yol açıyor. Yeni oyuncular artık her zaman koruması hâlâ süren bir galakside doğuyor, yani bir galaksi sınırı açıldığı anda yeni oyuncu almayı bırakıyor.", zh: "宇宙现在始终保留一个仍有空位、可从外部攻击的星系。当所有这样的星系都还处于保护期时，就会创建一个完全没有边界的新星系：没有保护，任何年龄都不收过境费。那里不会有玩家出生，攻下它的黑洞会让别处再开放一个星系。新玩家现在总是出生在保护仍然生效的星系，因此星系一旦边界开放就不再接收新玩家。" },
  },
  {
    at: "2026-08-24T09:30:00Z",
    text: { en: "Fixed a restart leaving you stuck on the browser check. It is now solved again whenever it is needed, not only once per page load.", de: "Einen Fehler behoben, bei dem ein Neustart auf der Browser-Prüfung hängen blieb. Sie wird jetzt wieder gelöst, sooft es nötig ist, und nicht nur einmal pro Seitenaufruf.", es: "Se corrigió que empezar de nuevo te dejara atascado en la comprobación del navegador. Ahora se resuelve otra vez siempre que hace falta, no solo una vez por carga de página.", fr: "Correction d'un redémarrage qui laissait bloqué sur la vérification du navigateur. Elle est maintenant refaite chaque fois que nécessaire, et non une seule fois par chargement de page.", tr: "Baştan başlamanın seni tarayıcı denetiminde takılı bırakması hatası giderildi. Denetim artık gerektiği her seferinde yeniden çözülüyor, sayfa başına yalnızca bir kez değil.", zh: "修复了重新开始后卡在浏览器检查上的问题。现在每次需要时都会重新完成检查，而不是每次加载页面只做一次。" },
  },
  {
    at: "2026-08-24T07:55:00Z",
    text: { en: "A tab left in the background for five minutes now drops its connection and picks it up again when you come back, which takes a moment to reload the view. Nothing in the game pauses while it is disconnected.", de: "Ein Tab, der fünf Minuten im Hintergrund liegt, trennt jetzt die Verbindung und baut sie wieder auf, wenn du zurückkommst; das Nachladen der Ansicht dauert einen Moment. Im Spiel pausiert währenddessen nichts.", es: "Una pestaña que lleva cinco minutos en segundo plano ahora corta su conexión y la retoma cuando vuelves, lo que tarda un momento en recargar la vista. Nada del juego se detiene mientras está desconectada.", fr: "Un onglet resté cinq minutes en arrière-plan coupe maintenant sa connexion et la rétablit à votre retour, ce qui prend un moment pour recharger la vue. Rien ne s'arrête dans le jeu pendant ce temps.", tr: "Beş dakika arka planda kalan bir sekme artık bağlantısını kesiyor ve geri döndüğünde yeniden kuruyor; görünümün yeniden yüklenmesi bir an sürüyor. Bu sırada oyunda hiçbir şey durmuyor.", zh: "在后台停留五分钟的标签页现在会断开连接，等你回来时重新连上，画面需要一点时间重新加载。断开期间游戏中的一切照常运行。" },
  },
  {
    at: "2026-08-24T06:05:00Z",
    text: { en: "Zoomed out to the galaxy-disk view, each galaxy now shows its black hole's countdown in the middle of its disk: the grace period, the border toll, the wait for instability or the time left before it collapses.", de: "In der Galaxienscheiben-Ansicht zeigt jetzt jede Galaxie die Anzeige ihres Schwarzen Lochs in der Mitte der Scheibe: Schonfrist, Grenzzoll, Wartezeit bis zur Instabilität oder die verbleibende Zeit bis zum Kollaps.", es: "En la vista de discos de galaxia, cada galaxia muestra ahora la cuenta atrás de su agujero negro en el centro de su disco: el periodo de gracia, el peaje de frontera, la espera hasta la inestabilidad o el tiempo que queda antes de que colapse.", fr: "À la vue en disques de galaxie, chaque galaxie affiche maintenant le compte à rebours de son trou noir au centre de son disque : la période de grâce, le péage de frontière, l'attente avant l'instabilité ou le temps restant avant l'effondrement.", tr: "Galaksi diski görünümünde her galaksi artık kara deliğinin geri sayımını diskinin ortasında gösteriyor: dokunulmazlık süresi, sınır bedeli, dengesizliğe kalan süre ya da çökmesine kalan süre.", zh: "在星系圆盘视图下，每个星系现在会在圆盘正中显示其黑洞的倒数：保护期、过境费、距离失稳的时间，或距离坍缩剩下的时间。" },
  },
  {
    at: "2026-08-21T12:02:00Z",
    text: { en: "Black holes now move differently depending on their state: slower while still protected, a steady glow once garrisoned, faster arcs and the occasional spark once unstable, and a quiet collapse when one is consumed compared to a bright one when a player triggers it.", de: "Schwarze Löcher bewegen sich jetzt je nach Zustand unterschiedlich: langsamer, solange sie noch geschützt sind, ein gleichmäßiges Leuchten, sobald sie eine Garnison haben, schnellere Bögen und gelegentliche Funken, sobald sie instabil werden, und ein stilles Kollabieren, wenn eines aufgezehrt wird, statt eines hellen, wenn ein Spieler es auslöst.", es: "Los agujeros negros ahora se mueven de forma distinta según su estado: más lento mientras siguen protegidos, un resplandor constante una vez guarnecidos, arcos más rápidos y alguna chispa ocasional al volverse inestables, y un colapso silencioso cuando uno se consume frente a uno luminoso cuando un jugador lo provoca.", fr: "Les trous noirs bougent maintenant différemment selon leur état : plus lentement tant qu'ils sont encore protégés, une lueur régulière une fois garnis, des arcs plus rapides et quelques étincelles une fois instables, et un effondrement silencieux quand l'un d'eux est consumé, contre un effondrement lumineux quand un joueur le déclenche.", tr: "Kara delikler artık durumlarına göre farklı hareket ediyor: hâlâ korunuyorken daha yavaş, garnizon kurulduğunda düzenli bir parıltıyla, dengesizleştiğinde daha hızlı yaylar ve ara sıra kıvılcımlarla, biri tükendiğinde ise sessiz bir çöküşle; bir oyuncu tetiklediğindeki parlak çöküşün aksine.", zh: "黑洞现在会根据所处状态呈现不同的动画：仍受保护时旋转更慢，驻军后发出稳定的光晕，失稳后弧线转动加快并偶尔迸出火星，被吞噬时悄然坍缩，而由玩家触发时则伴随明亮的坍缩效果。" },
  },
  {
    at: "2026-08-21T12:01:00Z",
    text: { en: "Command Center automation sending at the nearest unclaimed body now skips one that swarms already in flight are enough to take, and moves on to the next one out instead of piling more probes onto it.", de: "Automatisierte Sendungen der Kommandozentrale auf den nächsten neutralen Körper übergehen jetzt einen, den bereits unterwegs befindliche Schwärme ohnehin einnehmen, und gehen zum nächsten weiter, statt weiter Sonden darauf zu häufen.", es: "El envío automatizado del Centro de mando al cuerpo sin dueño más cercano ahora pasa de largo uno que los enjambres ya en vuelo bastan para tomar, y sigue con el siguiente en vez de seguir acumulando sondas en él.", fr: "L'envoi automatisé du Centre de commandement vers le corps non conquis le plus proche laisse maintenant de côté celui que des essaims déjà en vol suffisent à prendre, et passe au suivant au lieu d'y accumuler plus de sondes.", tr: "Komuta Merkezi'nin en yakın sahipsiz cisme otomatik göndermesi artık yoldaki sürülerin almaya zaten yeteceği bir hedefi atlıyor ve üzerine sonda yığmak yerine sıradaki komşuya geçiyor.", zh: "指挥中心发往最近无主天体的自动发送，现在会跳过一个在途蜂群已经足以拿下的目标，转而发往下一个，不再继续往上堆探针。" },
  },
  {
    at: "2026-08-21T12:00:00Z",
    text: { en: "The black hole menu now shows the exact time left, the next megaprobes it will eat and when, and what the coming day will cost to hold.", de: "Das Menü des Schwarzen Lochs zeigt jetzt die genaue verbleibende Zeit, die nächsten Megasonden, die es aufzehrt, samt Zeitpunkt, und was der kommende Tag zum Halten kostet.", es: "El menú del agujero negro ahora muestra el tiempo exacto que queda, las próximas megasondas que consumirá y cuándo, y lo que costará mantenerlo el día siguiente.", fr: "Le menu du trou noir affiche maintenant le temps restant exact, les prochaines mégasondes qu'il consommera et quand, ainsi que le coût pour tenir la journée suivante.", tr: "Kara delik menüsü artık tam olarak kalan süreyi, bir sonraki mega sondaları ne zaman yiyeceğini ve önümüzdeki günü elde tutmanın bedelini gösteriyor.", zh: "黑洞菜单现在会显示剩余的精确时间、下一次将吞噬多少个巨型探针以及具体时间，还有接下来一天要守住黑洞需要消耗多少。" },
  },
  {
    at: "2026-08-20T12:01:00Z",
    text: { en: "You get a one-time warning when your black hole turns unstable.", de: "Beim Instabilwerden des eigenen Schwarzen Lochs gibt es einmalig eine Warnung.", es: "Recibes un aviso único cuando tu agujero negro se vuelve inestable.", fr: "Vous recevez un avertissement unique quand votre trou noir devient instable.", tr: "Kara deliğin dengesizleştiğinde bir kereye mahsus bir uyarı alıyorsun.", zh: "黑洞失稳时你会收到一次性提醒。" },
  },
  {
    at: "2026-08-20T12:00:00Z",
    text: { en: "Black holes turn unstable 14 days after a galaxy is created, and start eating their own megaprobe garrison: 1 a day at first, doubling every day after. An ungarrisoned galaxy is destroyed at day 14; a defended one lasts about a month.", de: "Schwarze Löcher werden 14 Tage nach der Entstehung einer Galaxie instabil und beginnen, ihre eigene Megasonden-Garnison aufzuzehren: zuerst 1 pro Tag, danach verdoppelt sich die Rate jeden Tag. Eine Galaxie ohne Garnison wird an Tag 14 zerstört, eine verteidigte hält etwa einen Monat.", es: "Los agujeros negros se vuelven inestables 14 días después de crearse una galaxia, y empiezan a consumir su propia guarnición de megasondas: 1 al día al principio, duplicándose cada día. Una galaxia sin guarnición se destruye en el día 14; una defendida dura alrededor de un mes.", fr: "Les trous noirs deviennent instables 14 jours après la création d'une galaxie, et commencent à consommer leur propre garnison de mégasondes : 1 par jour au début, un rythme qui double chaque jour ensuite. Une galaxie sans garnison est détruite au jour 14 ; une galaxie défendue dure environ un mois.", tr: "Kara delikler bir galaksi oluşturulduktan 14 gün sonra dengesizleşiyor ve kendi mega sonda garnizonunu tüketmeye başlıyor: önce günde 1, sonrasında her gün ikiye katlanarak. Garnizonsuz bir galaksi 14. günde yok oluyor; savunulan bir galaksi yaklaşık bir ay dayanıyor.", zh: "黑洞在星系创建 14 天后失稳，开始吞噬自己的巨型探针驻军：起初每天 1 个，此后每天翻倍。没有驻军的星系会在第 14 天被摧毁；有人守卫的星系能撑大约一个月。" },
  },
  {
    at: "2026-08-19T12:00:00Z",
    text: { en: "You can now hand a planet or a sun to another player.", de: "Ein Planet oder eine Sonne lässt sich jetzt einem anderen Spieler übergeben.", es: "Ahora puedes dar un planeta o un sol a otro jugador.", fr: "Vous pouvez maintenant céder une planète ou un soleil à un autre joueur.", tr: "Artık bir gezegen ya da güneş başka bir oyuncuya verilebiliyor.", zh: "现在可以把一颗行星或恒星移交给其他玩家。" },
  },
  {
    at: "2026-08-18T12:02:00Z",
    text: { en: "Fixed sending swarms at suns.", de: "Einen Fehler beim Schicken von Schwärmen auf Sonnen behoben.", es: "Se corrigió el envío de enjambres a soles.", fr: "Correction de l'envoi d'essaims sur les soleils.", tr: "Güneşlere sürü yollama hatası giderildi.", zh: "修复了向恒星派出蜂群的错误。" },
  },
  {
    at: "2026-08-18T12:01:00Z",
    text: { en: "Fixed attack lines not being drawn.", de: "Einen Fehler behoben, bei dem Angriffslinien nicht gezeichnet wurden.", es: "Se corrigió que las líneas de ataque no se dibujaran.", fr: "Correction des lignes d'attaque qui ne s'affichaient pas.", tr: "Saldırı çizgilerinin çizilmemesi hatası giderildi.", zh: "修复了攻击线未能绘制的错误。" },
  },
  {
    at: "2026-08-18T12:00:00Z",
    text: { en: "The intergalactic toll no longer tracks how much of a galaxy is claimed. It now falls with the galaxy's age: full for the first 3 days, then down 10 points a day until it reaches zero at day 13.", de: "Der Grenzzoll richtet sich nicht mehr danach, wie viel von einer Galaxie eingenommen ist. Er sinkt jetzt mit dem Alter der Galaxie: die ersten 3 Tage voll, danach 10 Punkte pro Tag weniger, bis er an Tag 13 bei null liegt.", es: "El peaje de frontera ya no depende de cuánto de una galaxia está conquistado. Ahora baja con la edad de la galaxia: al 100% los primeros 3 días, y luego baja 10 puntos al día hasta llegar a 0 en el día 13.", fr: "Le péage de frontière ne suit plus la part de galaxie conquise. Il baisse maintenant avec l'âge de la galaxie : intégral pendant les 3 premiers jours, puis en baisse de 10 points par jour jusqu'à atteindre zéro au jour 13.", tr: "Sınır bedeli artık bir galaksinin ne kadarının ele geçirildiğini takip etmiyor. Artık galaksinin yaşıyla düşüyor: ilk 3 gün tam, ardından günde 10 puan düşerek 13. günde sıfıra ulaşıyor.", zh: "过境费不再跟踪星系已被占领的比例，而是随星系年龄下降：头 3 天维持满额，此后每天下降 10 个百分点，到第 13 天降到 0。" },
  },
  {
    at: "2026-08-16T12:02:00Z",
    text: { en: "How the intergalactic toll is measured changed: it now weighs the black hole, the suns and the planets separately, with the black hole worth about 82% of a galaxy.", de: "Wie der Grenzzoll berechnet wird, hat sich geändert: er gewichtet jetzt das Schwarze Loch, die Sonnen und die Planeten getrennt, wobei das Schwarze Loch etwa 82% einer Galaxie ausmacht.", es: "Cambió cómo se mide el peaje de frontera: ahora pondera el agujero negro, los soles y los planetas por separado, y el agujero negro vale alrededor del 82% de una galaxia.", fr: "La façon de calculer le péage de frontière a changé : il pèse maintenant séparément le trou noir, les soleils et les planètes, le trou noir comptant pour environ 82% d'une galaxie.", tr: "Sınır bedelinin nasıl ölçüldüğü değişti: artık kara deliği, güneşleri ve gezegenleri ayrı ayrı tartıyor; kara delik bir galaksinin yaklaşık %82'sini oluşturuyor.", zh: "过境费的计算方式发生变化：现在会分别衡量黑洞、恒星和行星，其中黑洞约占一个星系价值的 82%。" },
  },
  {
    at: "2026-08-16T12:01:00Z",
    text: { en: "The Command Center now offers a 1-day rental plan alongside the monthly one.", de: "Die Kommandozentrale bietet jetzt neben dem monatlichen Plan auch einen 1-Tages-Plan an.", es: "El Centro de mando ahora ofrece un plan de alquiler de 1 día además del mensual.", fr: "Le Centre de commandement propose maintenant un forfait d'un jour en plus du forfait mensuel.", tr: "Komuta Merkezi artık aylık planın yanında 1 günlük bir kiralama seçeneği de sunuyor.", zh: "指挥中心现在除包月套餐外，还提供 1 天的租用套餐。" },
  },
  {
    at: "2026-08-16T12:00:00Z",
    text: { en: "French localisation added.", de: "Französische Lokalisierung hinzugefügt.", es: "Se añadió la localización en francés.", fr: "Ajout de la localisation française.", tr: "Fransızca yerelleştirme eklendi.", zh: "新增法语本地化。" },
  },
  {
    at: "2026-08-14T12:02:00Z",
    text: { en: "The share card is now a JPEG.", de: "Die Teilen-Karte ist jetzt ein JPEG.", es: "La tarjeta para compartir ahora es un JPEG.", fr: "La carte de partage est maintenant au format JPEG.", tr: "Paylaşım kartı artık bir JPEG.", zh: "分享卡片现在是 JPEG 格式。" },
  },
  {
    at: "2026-08-14T12:01:00Z",
    text: { en: "Box-select improved.", de: "Rahmenauswahl verbessert.", es: "Se mejoró la selección por marco.", fr: "La sélection au cadre a été améliorée.", tr: "Kutu seçimi iyileştirildi.", zh: "框选功能有所改进。" },
  },
  {
    at: "2026-08-14T12:00:00Z",
    text: { en: "You keep your probes when a planet goes neutral, instead of losing them.", de: "Sonden auf einem Planeten, der neutral wird, gehen nicht mehr verloren, sie bleiben erhalten.", es: "Ahora conservas tus sondas cuando un planeta se queda sin dueño, en vez de perderlas.", fr: "Vous gardez vos sondes quand une planète redevient neutre, au lieu de les perdre.", tr: "Bir gezegen sahipsiz kaldığında sondalarını kaybetmek yerine elinde tutuyorsun.", zh: "行星变为无主时，探针会保留下来，不再损失。" },
  },
  {
    at: "2026-08-13T12:04:00Z",
    text: { en: "Sending swarms no longer clears your current selection.", de: "Das Schicken von Schwärmen leert die aktuelle Auswahl nicht mehr.", es: "Enviar enjambres ya no borra la selección actual.", fr: "Envoyer des essaims ne vide plus votre sélection en cours.", tr: "Sürü yollamak artık geçerli seçimini temizlemiyor.", zh: "派出蜂群不再清空当前选区。" },
  },
  {
    at: "2026-08-13T12:03:00Z",
    text: { en: "New Tips panel, shown once per session unless turned off.", de: "Neues Tipps-Panel, das einmal pro Sitzung gezeigt wird, sofern nicht abgeschaltet.", es: "Nuevo panel de Consejos, que se muestra una vez por sesión salvo que se desactive.", fr: "Nouveau panneau Astuces, affiché une fois par session sauf désactivation.", tr: "Kapatılmadığı sürece oturum başına bir kez gösterilen yeni İpuçları paneli.", zh: "新增提示面板，每个会话显示一次，除非关闭。" },
  },
  {
    at: "2026-08-13T12:02:00Z",
    text: { en: "The Command Center's CPU budget doubled: 6'000 pooled, refilling fully in 120 minutes.", de: "Das CPU-Budget der Kommandozentrale wurde verdoppelt: 6'000 im Vorrat, der sich in 120 Minuten vollständig auffüllt.", es: "Se duplicó la reserva de CPU del Centro de mando: 6000 en total, que se recarga por completo en 120 minutos.", fr: "Le budget CPU du Centre de commandement double : 6 000 en réserve, régénération complète en 120 minutes.", tr: "Komuta Merkezi'nin CPU havuzu iki katına çıktı: havuzda 6.000 CPU birikiyor, boş bir havuz 120 dakikada tamamen doluyor.", zh: "指挥中心的 CPU 预算翻倍：共享池 6'000，120 分钟内完全恢复。" },
  },
  {
    at: "2026-08-13T12:01:00Z",
    text: { en: "Attack automation can now be scripted through the Command Center.", de: "Angriffsautomatik lässt sich jetzt über die Kommandozentrale skripten.", es: "La automatización de ataque ahora se puede programar desde el Centro de mando.", fr: "L'automatisation d'attaque peut maintenant être scriptée depuis le Centre de commandement.", tr: "Saldırı otomasyonu artık Komuta Merkezi üzerinden kurulabiliyor.", zh: "现在可以通过指挥中心编写攻击自动化脚本。" },
  },
  {
    at: "2026-08-13T12:00:00Z",
    text: { en: "Command Center presets can now be saved.", de: "Vorlagen für die Kommandozentrale können jetzt gespeichert werden.", es: "Ahora se pueden guardar preajustes del Centro de mando.", fr: "Les préréglages du Centre de commandement peuvent maintenant être enregistrés.", tr: "Komuta Merkezi'nde artık hazır ayarlar kaydedilebiliyor.", zh: "指挥中心现在可以保存预设。" },
  },
  {
    at: "2026-08-12T12:01:00Z",
    text: { en: "New \"gyro halo\" cosmetic.", de: "Neue Kosmetik «Gyro-Halo».", es: "Nueva skin: «halo giroscópico».", fr: "Nouveau cosmétique « halo gyroscopique ».", tr: "Yeni \"gyro halo\" kozmetiği.", zh: "新增\"陀螺光环\"外观。" },
  },
  {
    at: "2026-08-12T12:00:00Z",
    text: { en: "Probe upgrades no longer lose probes to rounding when converting up a tier.", de: "Beim Umwandeln von Sonden in eine höhere Stufe gehen keine Sonden mehr durch Rundung verloren.", es: "Convertir sondas de un nivel a otro ya no pierde sondas por redondeo.", fr: "Les améliorations de sondes ne perdent plus de sondes à l'arrondi lors du passage à un palier supérieur.", tr: "Sonda yükseltmeleri artık bir kademeye çevrilirken yuvarlamayla sonda kaybetmiyor.", zh: "探针升级折算到更高一档时，不再因四舍五入而损失探针。" },
  },
  {
    at: "2026-08-11T12:04:00Z",
    text: { en: "New pages comparing Swarm MMO to other space strategy games.", de: "Neue Seiten, die Swarm MMO mit anderen Weltraum-Strategiespielen vergleichen.", es: "Nuevas páginas que comparan Swarm MMO con otros juegos de estrategia espacial.", fr: "Nouvelles pages comparant Swarm MMO à d'autres jeux de stratégie spatiale.", tr: "Swarm MMO'yu diğer uzay strateji oyunlarıyla karşılaştıran yeni sayfalar.", zh: "新增将 Swarm MMO 与其他太空策略游戏对比的页面。" },
  },
  {
    at: "2026-08-11T12:03:00Z",
    text: { en: "Meteorites can no longer be upgraded.", de: "Meteoriten lassen sich nicht mehr aufwerten.", es: "Los meteoritos ya no se pueden mejorar.", fr: "Les météorites ne peuvent plus être améliorés.", tr: "Göktaşları artık yükseltilemiyor.", zh: "陨石不能再升级。" },
  },
  {
    at: "2026-08-11T12:02:00Z",
    text: { en: "The language switcher is now a dropdown and defaults to your browser's language.", de: "Die Sprachauswahl ist jetzt ein Dropdown und wählt standardmässig die Sprache des Browsers.", es: "El selector de idioma ahora es un menú desplegable y usa por defecto el idioma del navegador.", fr: "Le sélecteur de langue est maintenant un menu déroulant et utilise par défaut la langue du navigateur.", tr: "Dil değiştirici artık bir açılır menü ve varsayılan olarak tarayıcının dilini kullanıyor.", zh: "语言切换器现在是下拉菜单，默认使用浏览器语言。" },
  },
  {
    at: "2026-08-11T12:01:00Z",
    text: { en: "Simplified Chinese, Turkish and Spanish localisations added.", de: "Lokalisierungen für vereinfachtes Chinesisch, Türkisch und Spanisch hinzugefügt.", es: "Se añadieron las localizaciones en chino simplificado, turco y español.", fr: "Ajout des localisations chinois simplifié, turc et espagnol.", tr: "Basitleştirilmiş Çince, Türkçe ve İspanyolca yerelleştirmeleri eklendi.", zh: "新增简体中文、土耳其语和西班牙语本地化。" },
  },
  {
    at: "2026-08-11T12:00:00Z",
    text: { en: "Collapsing a galaxy now pays 100 credits, on top of its usual reward.", de: "Eine Galaxie kollabieren zu lassen zahlt jetzt zusätzlich zur üblichen Belohnung 100 Credits.", es: "Colapsar una galaxia ahora paga 100 créditos, además de su recompensa habitual.", fr: "Faire s'effondrer une galaxie verse maintenant 100 crédits, en plus de sa récompense habituelle.", tr: "Bir galaksiyi çökertmek artık olağan ödülünün üzerine 100 kredi de ödüyor.", zh: "坍缩星系现在除了原有奖励外，还额外支付 100 点数。" },
  },
  {
    at: "2026-08-10T12:03:00Z",
    text: { en: "Fixed a bug where the client could hang on \"Connecting...\" with a stale login.", de: "Ein Fehler behoben, bei dem der Client bei einem veralteten Login bei «Verbindung zum Server …» hängen bleiben konnte.", es: "Se corrigió un error por el que el cliente podía quedarse colgado en «Conectando...» con una sesión caducada.", fr: "Correction d'un bug où le client pouvait rester bloqué sur « Connexion… » avec une connexion périmée.", tr: "İstemcinin eski bir oturum açma bilgisiyle \"Sunucuya bağlanılıyor…\" ekranında kilitlenmesine yol açan bir hata giderildi.", zh: "修复了客户端可能因登录信息过期而卡在\"正在连接服务器…\"的错误。" },
  },
  {
    at: "2026-08-10T12:02:00Z",
    text: { en: "Sun energy is now paid once per owner, not once per sun.", de: "Sonnenenergie wird jetzt einmal pro Besitzer ausgezahlt, nicht mehr einmal pro Sonne.", es: "La energía de los soles ahora se paga una vez por dueño, no una vez por sol.", fr: "L'énergie solaire est maintenant versée une fois par propriétaire, et non plus une fois par soleil.", tr: "Güneş enerjisi artık güneş başına değil, sahip başına bir kez ödeniyor.", zh: "恒星的能量现在按每个所有者结算一次，不再按每颗恒星单独结算。" },
  },
  {
    at: "2026-08-10T12:01:00Z",
    text: { en: "New attack animation.", de: "Neue Angriffsanimation.", es: "Nueva animación de ataque.", fr: "Nouvelle animation d'attaque.", tr: "Yeni saldırı animasyonu.", zh: "新增攻击动画。" },
  },
  {
    at: "2026-08-10T12:00:00Z",
    text: { en: "German localisation added.", de: "Deutsche Lokalisierung hinzugefügt.", es: "Se añadió la localización en alemán.", fr: "Ajout de la localisation allemande.", tr: "Almanca yerelleştirme eklendi.", zh: "新增德语本地化。" },
  },
  {
    at: "2026-08-09T12:04:00Z",
    text: { en: "Comets no longer generate probes.", de: "Kometen produzieren keine Sonden mehr.", es: "Los cometas ya no generan sondas.", fr: "Les comètes ne génèrent plus de sondes.", tr: "Kuyruklu yıldızlar artık sonda üretmiyor.", zh: "彗星不再产出探针。" },
  },
  {
    at: "2026-08-09T12:03:00Z",
    text: { en: "The intergalactic toll can no longer be avoided by routing around it.", de: "Der Grenzzoll lässt sich nicht mehr umgehen, indem man um ihn herum fliegt.", es: "El peaje de frontera ya no se puede evitar rodeándolo.", fr: "Le péage de frontière ne peut plus être évité en le contournant.", tr: "Sınır bedeli artık etrafından dolaşılarak atlanamıyor.", zh: "过境费不能再通过绕路避开。" },
  },
  {
    at: "2026-08-09T12:02:00Z",
    text: { en: "New sun and black hole visuals.", de: "Neue Grafiken für Sonnen und Schwarze Löcher.", es: "Nuevos aspectos visuales para los soles y los agujeros negros.", fr: "Nouveaux visuels pour les soleils et les trous noirs.", tr: "Yeni güneş ve kara delik görselleri.", zh: "恒星和黑洞有了新的视觉效果。" },
  },
  {
    at: "2026-08-09T12:01:00Z",
    text: { en: "A planet's level is now shown on the body itself.", de: "Die Stufe eines Planeten wird jetzt direkt auf dem Körper angezeigt.", es: "El nivel de un planeta ahora se muestra sobre el propio cuerpo.", fr: "Le niveau d'une planète s'affiche maintenant sur le corps lui-même.", tr: "Bir gezegenin seviyesi artık cismin üzerinde gösteriliyor.", zh: "行星等级现在直接显示在天体本身上。" },
  },
  {
    at: "2026-08-09T12:00:00Z",
    text: { en: "Full UI overhaul.", de: "Vollständige Überarbeitung der Benutzeroberfläche.", es: "Renovación completa de la interfaz.", fr: "Refonte complète de l'interface.", tr: "Arayüzün tamamı yeniden tasarlandı.", zh: "界面全面改版。" },
  },
  {
    at: "2026-08-08T12:02:00Z",
    text: { en: "The quest system and its descriptions were improved.", de: "Das Quest-System und seine Beschreibungen wurden verbessert.", es: "Se mejoraron el sistema de misiones y sus descripciones.", fr: "Le système de quêtes et ses descriptions ont été améliorés.", tr: "Görev sistemi ve açıklamaları iyileştirildi.", zh: "改进了任务系统及其说明文字。" },
  },
  {
    at: "2026-08-08T12:01:00Z",
    text: { en: "Intergalactic travel loss raised: only 10% of a launched swarm survives crossing a galaxy border, down from 50%.", de: "Der Verlust bei intergalaktischen Reisen wurde erhöht: nur noch 10% eines gestarteten Schwarms überleben das Überqueren einer Galaxiegrenze, zuvor 50%.", es: "Se subió la pérdida en los viajes intergalácticos: solo el 10% de un enjambre lanzado sobrevive al cruzar una frontera de galaxia, antes el 50%.", fr: "Les pertes lors des voyages intergalactiques sont relevées : seuls 10% d'un essaim lancé survivent à la traversée d'une frontière de galaxie, contre 50% auparavant.", tr: "Galaksiler arası yolculuk kaybı yükseltildi: yollanan bir sürünün galaksi sınırını geçerken artık yalnızca %10'u hayatta kalıyor, önceden %50'ydi.", zh: "提高了星系间旅行的损耗：跨越星系边界后，派出的蜂群只有 10% 能存活，此前是 50%。" },
  },
  {
    at: "2026-08-08T12:00:00Z",
    text: { en: "New close-range \"micromap\" overlay.", de: "Neues Nahbereichs-Overlay, die «Mikrokarte».", es: "Nueva superposición de corto alcance, el «micromapa».", fr: "Nouvelle incrustation de vue rapprochée, la « micro-carte ».", tr: "Yakın menzil için yeni bir \"mikroharita\" görünümü.", zh: "新增近距离\"微缩地图\"叠层。" },
  },
  {
    at: "2026-08-07T12:03:00Z",
    text: { en: "The game can now be installed as an app.", de: "Das Spiel lässt sich jetzt als App installieren.", es: "El juego ahora se puede instalar como aplicación.", fr: "Le jeu peut maintenant être installé comme une application.", tr: "Oyun artık bir uygulama olarak kurulabiliyor.", zh: "游戏现在可以安装为应用。" },
  },
  {
    at: "2026-08-07T12:02:00Z",
    text: { en: "Referral links added, with a credit reward for the referrer.", de: "Einladungslinks hinzugefügt, mit einer Credit-Belohnung für den Einladenden.", es: "Se añadieron los enlaces de invitación, con una recompensa en créditos para quien invita.", fr: "Ajout des liens de parrainage, avec une récompense en crédits pour le parrain.", tr: "Davet bağlantıları eklendi; davet eden kişiye kredi ödülü veriyor.", zh: "新增邀请链接，邀请人可获得点数奖励。" },
  },
  {
    at: "2026-08-07T12:01:00Z",
    text: { en: "Meteorites added: temporary planets that spawn around a galaxy and pay a credit to whoever holds them when they expire.", de: "Meteoriten hinzugefügt: befristete Planeten, die rund um eine Galaxie erscheinen und beim Verfallen einen Credit an den zahlen, der sie zu diesem Zeitpunkt hält.", es: "Se añadieron los meteoritos: planetas temporales que aparecen alrededor de una galaxia y pagan un crédito a quien los tenga al caducar.", fr: "Ajout des météorites : des planètes temporaires qui apparaissent autour d'une galaxie et versent un crédit à qui les détient à leur expiration.", tr: "Göktaşları eklendi: bir galaksinin çevresinde beliren, süreleri dolduğunda elinde tutana bir kredi ödeyen geçici gezegenler.", zh: "新增陨石：在星系周围生成的临时行星，到期时会给当时持有它的人一份点数奖励。" },
  },
  {
    at: "2026-08-07T12:00:00Z",
    text: { en: "The Command Center added: a paid subscription that lets you script automated commands.", de: "Die Kommandozentrale hinzugefügt: eine kostenpflichtige Miete, mit der sich automatisierte Befehle skripten lassen.", es: "Se añadió el Centro de mando: una suscripción de pago que permite programar comandos automatizados.", fr: "Ajout du Centre de commandement : un abonnement payant qui permet de scripter des commandes automatisées.", tr: "Komuta Merkezi eklendi: otomatik komutlar yazmanı sağlayan, ücretli bir kiralama.", zh: "新增指挥中心：一项付费订阅服务，可以编写脚本来设置自动化指令。" },
  },
  {
    at: "2026-08-06T12:04:00Z",
    text: { en: "Galaxies moved much further apart: at least 4 galaxy diameters apart, about 8.5 hours to cross at best speed.", de: "Galaxien liegen jetzt viel weiter auseinander: mindestens 4 Galaxiedurchmesser Abstand, bei Höchstgeschwindigkeit etwa 8.5 Stunden zum Überqueren.", es: "Las galaxias se separaron mucho más: al menos 4 diámetros de galaxia de distancia, unas 8,5 horas para cruzar a la máxima velocidad.", fr: "Les galaxies sont maintenant bien plus espacées : au moins 4 diamètres de galaxie les séparent, soit environ 8,5 heures de traversée à la vitesse maximale.", tr: "Galaksiler birbirinden çok daha uzağa taşındı: en az 4 galaksi çapı arayla, en iyi hızda geçmek yaklaşık 8,5 saat sürüyor.", zh: "星系间距大幅拉大：相邻星系至少相距 4 个星系直径，以最快速度穿越大约需要 8.5 小时。" },
  },
  {
    at: "2026-08-06T12:03:00Z",
    text: { en: "Travelling between galaxies now costs 50% of the swarm at the border, on top of the normal launch cost.", de: "Das Reisen zwischen Galaxien kostet jetzt 50% des Schwarms an der Grenze, zusätzlich zu den normalen Startkosten.", es: "Viajar entre galaxias ahora cuesta el 50% del enjambre en la frontera, además del coste de lanzamiento normal.", fr: "Voyager entre deux galaxies coûte maintenant 50% de l'essaim à la frontière, en plus du coût de lancement normal.", tr: "Galaksiler arası yolculuk artık normal fırlatma bedelinin üzerine sınırda sürünün %50'sine mal oluyor.", zh: "星系间旅行现在会在边界额外损失 50% 的蜂群，这是在正常派遣成本之上另计的。" },
  },
  {
    at: "2026-08-06T12:02:00Z",
    text: { en: "The collapse threshold is 1'000 megaprobes, down from 100'000.", de: "Die Kollaps-Schwelle liegt bei 1'000 Megasonden, zuvor 100'000.", es: "El umbral de colapso es 1000 megasondas, antes 100.000.", fr: "Le seuil d'effondrement est de 1 000 mégasondes, contre 100 000 auparavant.", tr: "Çökertme eşiği 1.000 mega sonda, önceden 100.000'di.", zh: "坍缩所需的巨型探针数量从 100'000 降到 1'000。" },
  },
  {
    at: "2026-08-06T12:01:00Z",
    text: { en: "You must hold every sun in a galaxy, yours or a clan ally's, before you can collapse its black hole.", de: "Um das Schwarze Loch einer Galaxie kollabieren zu lassen, müssen jetzt alle Sonnen der Galaxie gehalten werden, die eigenen oder die eines Clan-Verbündeten.", es: "Hay que tener todos los soles de una galaxia, propios o de un aliado de clan, antes de poder colapsar su agujero negro.", fr: "Vous devez tenir tous les soleils d'une galaxie, les vôtres ou ceux d'un allié de clan, avant de pouvoir faire s'effondrer son trou noir.", tr: "Bir galaksinin kara deliğini çökertebilmeden önce galaksideki her güneşin, seninkiler ya da bir klan müttefikininkiler, elinde olması gerekiyor.", zh: "坍缩一个星系的黑洞前，必须持有星系里的每一颗恒星，无论是你自己的还是战团盟友的。" },
  },
  {
    at: "2026-08-06T12:00:00Z",
    text: { en: "Collapsing a black hole no longer pays a one-time energy prize. It now permanently raises the energy every sun you own produces, by 1 per collapse.", de: "Das Kollabieren eines Schwarzen Lochs zahlt keinen einmaligen Energiepreis mehr. Es erhöht jetzt dauerhaft die Energie, die jede Sonne im eigenen Besitz produziert, um 1 pro Kollaps.", es: "Colapsar un agujero negro ya no paga un premio de energía único. Ahora sube de forma permanente la energía que produce cada sol que tienes, en 1 por colapso.", fr: "Faire s'effondrer un trou noir ne rapporte plus une récompense d'énergie unique. Cela augmente maintenant de façon permanente l'énergie que produit chaque soleil que vous possédez, de 1 par effondrement.", tr: "Bir kara deliği çökertmek artık bir kerelik enerji ödülü ödemiyor. Artık sahip olduğun her güneşin ürettiği enerjiyi çökertme başına 1 kalıcı olarak yükseltiyor.", zh: "坍缩黑洞不再给予一次性能量奖励，而是让你名下每颗恒星的能量产出永久提高，每坍缩一次提高 1 点。" },
  },
  {
    at: "2026-08-05T12:01:00Z",
    text: { en: "Swarm MMO now has an itch.io store page.", de: "Swarm MMO hat jetzt eine Store-Seite auf itch.io.", es: "Swarm MMO ya tiene una página de tienda en itch.io.", fr: "Swarm MMO a maintenant une page boutique sur itch.io.", tr: "Swarm MMO'nun artık bir itch.io mağaza sayfası var.", zh: "Swarm MMO 现在有了 itch.io 商店页面。" },
  },
  {
    at: "2026-08-05T12:00:00Z",
    text: { en: "The wiki and leaderboard are now public web pages, not just an in-game panel.", de: "Wiki und Rangliste sind jetzt öffentliche Webseiten, nicht mehr nur ein Panel im Spiel.", es: "La wiki y la clasificación ahora son páginas web públicas, no solo un panel dentro del juego.", fr: "Le wiki et le classement sont maintenant des pages web publiques, pas seulement un panneau dans le jeu.", tr: "Wiki ve Sıralama artık sadece oyun içi bir panel değil, herkese açık web sayfaları.", zh: "维基和排行榜现在是公开网页，不再只是游戏内面板。" },
  },
  {
    at: "2026-08-03T12:01:00Z",
    text: { en: "The help panel was rewritten.", de: "Die Spielanleitung wurde neu geschrieben.", es: "Se reescribió el panel de Ayuda.", fr: "Le panneau d'aide a été réécrit.", tr: "Yardım paneli yeniden yazıldı.", zh: "帮助面板已重写。" },
  },
  {
    at: "2026-08-03T12:00:00Z",
    text: { en: "New players now spawn into a ring covering half of a galaxy's area; when it fills, a new galaxy opens.", de: "Neue Spieler starten jetzt in einem Ring, der die halbe Fläche einer Galaxie abdeckt; füllt er sich, öffnet eine neue Galaxie.", es: "Los jugadores nuevos ahora aparecen en un anillo que cubre la mitad del área de una galaxia; cuando se llena, se abre una galaxia nueva.", fr: "Les nouveaux joueurs apparaissent maintenant dans un anneau couvrant la moitié de la surface d'une galaxie ; une fois cet anneau plein, une nouvelle galaxie s'ouvre.", tr: "Yeni oyuncular artık bir galaksinin alanının yarısını kaplayan bir halkaya doğuyor; halka dolduğunda yeni bir galaksi açılıyor.", zh: "新玩家现在出生在覆盖星系一半面积的环形区域内；这个环形区域填满后会开放一个新星系。" },
  },
  {
    at: "2026-08-02T12:01:00Z",
    text: { en: "The game now guarantees at least one galaxy always exists to spawn into.", de: "Das Spiel garantiert jetzt, dass immer mindestens eine Galaxie zum Starten existiert.", es: "El juego ahora garantiza que siempre exista al menos una galaxia donde aparecer.", fr: "Le jeu garantit maintenant qu'il existe toujours au moins une galaxie où apparaître.", tr: "Oyun artık doğulabilecek en az bir galaksinin her zaman var olmasını garanti ediyor.", zh: "游戏现在保证始终有至少一个星系可供出生进入。" },
  },
  {
    at: "2026-08-02T12:00:00Z",
    text: { en: "Fixed a bug where new players could get stuck on \"Connecting...\".", de: "Ein Fehler behoben, bei dem neue Spieler bei «Verbindung zum Server …» hängen bleiben konnten.", es: "Se corrigió un error por el que los jugadores nuevos podían quedarse atascados en «Conectando...».", fr: "Correction d'un bug où les nouveaux joueurs pouvaient rester bloqués sur « Connexion… ».", tr: "Yeni oyuncuların \"Sunucuya bağlanılıyor…\" ekranında sıkışıp kalmasına yol açan bir hata giderildi.", zh: "修复了新玩家可能卡在\"正在连接服务器…\"的错误。" },
  },
  {
    at: "2026-07-21T12:01:00Z",
    text: { en: "Fixed a bug where a new guest could fail to spawn into a new galaxy.", de: "Ein Fehler behoben, bei dem ein neuer Gast nicht in eine neue Galaxie starten konnte.", es: "Se corrigió un error por el que un invitado nuevo podía no llegar a aparecer en una galaxia nueva.", fr: "Correction d'un bug où un nouvel invité pouvait ne pas apparaître dans une nouvelle galaxie.", tr: "Yeni bir misafirin yeni bir galakside doğamamasına yol açan bir hata giderildi.", zh: "修复了新访客账号可能无法在新星系中出生的错误。" },
  },
  {
    at: "2026-07-21T12:00:00Z",
    text: { en: "You can zoom out further on the map, and the minimap was improved.", de: "Auf der Karte lässt sich jetzt weiter hinauszoomen, und die Minikarte wurde verbessert.", es: "Ahora se puede alejar más el mapa, y se mejoró el minimapa.", fr: "Vous pouvez dézoomer plus loin sur la carte, et la minicarte a été améliorée.", tr: "Haritada artık daha fazla uzaklaşılabiliyor ve mini harita iyileştirildi.", zh: "地图现在可以缩小到更远的层级，小地图也有所改进。" },
  },
  {
    at: "2026-07-20T12:01:00Z",
    text: { en: "Attack automation thresholds raised: you can now set them anywhere from 100 to 10'000 probes, up from 10 to 1'000.", de: "Die Schwellen der Angriffsautomatik wurden angehoben: sie lassen sich jetzt zwischen 100 und 10'000 Sonden setzen, zuvor zwischen 10 und 1'000.", es: "Se subieron los umbrales de automatización de ataque: ahora se pueden fijar entre 100 y 10.000 sondas, antes entre 10 y 1000.", fr: "Les seuils d'automatisation d'attaque sont relevés : réglables maintenant de 100 à 10 000 sondes, contre 10 à 1 000 auparavant.", tr: "Saldırı otomasyonu eşikleri yükseltildi: artık 100 ile 10.000 sonda arasında herhangi bir değer ayarlanabiliyor, önceden 10 ile 1.000 arasındaydı.", zh: "提高了攻击自动化的阈值上限：现在可以设在 100 到 10'000 个探针之间，此前是 10 到 1'000。" },
  },
  {
    at: "2026-07-20T12:00:00Z",
    text: { en: "Converting probes into super-probes now costs 100 probes per super-probe, down from 1'000.", de: "Die Umwandlung von Sonden in Supersonden kostet jetzt 100 Sonden pro Supersonde, zuvor 1'000.", es: "Convertir sondas en supersondas ahora cuesta 100 sondas por supersonda, antes 1000.", fr: "Convertir des sondes en supersondes coûte maintenant 100 sondes par supersonde, contre 1 000 auparavant.", tr: "Sondaları süper sondaya çevirmek artık süper sonda başına 100 sondaya mal oluyor, önceden 1.000'e mal oluyordu.", zh: "把探针转化为超级探针的成本从每个超级探针 1'000 个探针降到 100 个。" },
  },
  {
    at: "2026-07-15T12:00:00Z",
    text: { en: "New Upgrade panel for planets.", de: "Neues Upgrade-Panel für Planeten.", es: "Nuevo panel de Mejora para planetas.", fr: "Nouveau panneau Amélioration pour les planètes.", tr: "Gezegenler için yeni Yükseltme paneli.", zh: "新增行星的升级面板。" },
  },
  {
    at: "2026-07-10T12:03:00Z",
    text: { en: "Attack controls updated.", de: "Angriffssteuerung überarbeitet.", es: "Se actualizaron los controles de ataque.", fr: "Les contrôles d'attaque ont été mis à jour.", tr: "Saldırı kontrolleri güncellendi.", zh: "更新了攻击操作。" },
  },
  {
    at: "2026-07-10T12:02:00Z",
    text: { en: "Two new swarm animations: V formation and electric scatter.", de: "Zwei neue Schwarm-Animationen: V-Formation und elektrische Streuung.", es: "Dos animaciones de enjambre nuevas: formación en V y dispersión eléctrica.", fr: "Deux nouvelles animations d'essaim : formation en V et dispersion électrique.", tr: "İki yeni sürü animasyonu: V biçimi ve elektrikli saçılma.", zh: "新增两种蜂群动画：V 字队形和电流散射。" },
  },
  {
    at: "2026-07-10T12:01:00Z",
    text: { en: "The leaderboard now ranks players and clans by lifetime energy collected, not by planets held.", de: "Die Rangliste ordnet Spieler und Clans jetzt nach insgesamt gesammelter Energie, nicht mehr nach gehaltenen Planeten.", es: "La clasificación ahora ordena a jugadores y clanes por energía total acumulada, no por planetas en propiedad.", fr: "Le classement classe maintenant joueurs et clans par énergie totale accumulée, et non plus par planètes détenues.", tr: "Sıralama artık oyuncuları ve klanları elde tutulan gezegen sayısına göre değil, toplam biriktirilen enerjiye göre sıralıyor.", zh: "排行榜现在按累计收集的能量给玩家和战团排名，不再按持有的行星数排名。" },
  },
  {
    at: "2026-07-10T12:00:00Z",
    text: { en: "Account merging removed.", de: "Kontenzusammenführung entfernt.", es: "Se eliminó la fusión de cuentas.", fr: "La fusion de comptes a été supprimée.", tr: "Hesap birleştirme kaldırıldı.", zh: "移除了账号合并功能。" },
  },
  {
    at: "2026-06-28T12:04:00Z",
    text: { en: "Premium features reworked around credits: skins, tech resets and recolouring now cost credits instead of a one-time unlock.", de: "Premium-Funktionen wurden um Credits herum überarbeitet: Skins, das Zurücksetzen von Technologie-Upgrades und Umfärben kosten jetzt Credits statt einer einmaligen Freischaltung.", es: "Las funciones premium se rediseñaron alrededor de los créditos: las skins, los reinicios de tecnología y el recoloreado ahora cuestan créditos en vez de un desbloqueo único.", fr: "Les fonctionnalités premium ont été repensées autour des crédits : skins, réinitialisations technologiques et recolorations coûtent désormais des crédits au lieu d'un déblocage ponctuel.", tr: "Premium özellikler krediler etrafında yeniden düzenlendi: kaplamalar, teknoloji sıfırlamaları ve yeniden renklendirme artık bir kerelik kilit açma yerine kredi tutuyor.", zh: "付费功能围绕点数重做：外观、科技重置和改色现在花点数购买，而不是一次性解锁。" },
  },
  {
    at: "2026-06-28T12:03:00Z",
    text: { en: "New players spawn further from the galaxy centre, and galaxies sit further apart.", de: "Neue Spieler starten jetzt weiter vom Galaxiezentrum entfernt, und Galaxien liegen weiter auseinander.", es: "Los jugadores nuevos aparecen más lejos del centro de la galaxia, y las galaxias quedan más separadas entre sí.", fr: "Les nouveaux joueurs apparaissent plus loin du centre de la galaxie, et les galaxies sont plus espacées entre elles.", tr: "Yeni oyuncular galaksi merkezinden daha uzakta doğuyor, galaksiler de birbirinden daha uzakta duruyor.", zh: "新玩家出生位置离星系中心更远，星系之间的间距也更大。" },
  },
  {
    at: "2026-06-28T12:02:00Z",
    text: { en: "Winning a galaxy now means holding 100 suns.", de: "Eine Galaxie zu gewinnen bedeutet jetzt, 100 Sonnen zu halten.", es: "Ganar una galaxia ahora significa tener 100 soles.", fr: "Gagner une galaxie signifie maintenant tenir 100 soleils.", tr: "Bir galaksiyi kazanmak artık 100 güneşi elinde tutmak anlamına geliyor.", zh: "赢得一个星系现在意味着持有 100 颗恒星。" },
  },
  {
    at: "2026-06-28T12:01:00Z",
    text: { en: "Neutral planets cost far more to take. Garrison now scales with distance from the core: 1 to 5 probes at the rim, up to 200 to 1'000 probes at the core.", de: "Neutrale Planeten kosten deutlich mehr, um sie einzunehmen. Die Garnison skaliert jetzt mit dem Abstand zum Zentrum: 1 bis 5 Sonden am Rand, bis zu 200 bis 1'000 Sonden im Zentrum.", es: "Los planetas sin dueño cuestan mucho más de tomar. La guarnición ahora depende de la distancia al núcleo: de 1 a 5 sondas en el borde, hasta 200 a 1000 sondas en el núcleo.", fr: "Les planètes neutres coûtent bien plus cher à prendre. La garnison dépend maintenant de la distance au cœur : de 1 à 5 sondes au bord, jusqu'à 200 à 1 000 sondes au cœur.", tr: "Sahipsiz gezegenleri almak artık çok daha fazla sondaya mal oluyor. Garnizon artık çekirdeğe olan uzaklığa göre ölçekleniyor: kenarda 1 ile 5 sonda arası, çekirdekte 200 ile 1.000 sonda arası.", zh: "无主行星的占领成本大幅提高。驻军数量现在随距核心的距离缩放：边缘为 1 到 5 个探针，核心最高达 200 到 1'000 个探针。" },
  },
  {
    at: "2026-06-28T12:00:00Z",
    text: { en: "Black holes added at the centre of every galaxy. Attack one with sun-swarms, and automate the attack.", de: "Schwarze Löcher im Zentrum jeder Galaxie hinzugefügt. Ein Schwarzes Loch wird mit Sonnenschwärmen angegriffen, und der Angriff lässt sich automatisieren.", es: "Se añadieron agujeros negros en el centro de cada galaxia. Atácalos con enjambres de sol y automatiza el ataque.", fr: "Des trous noirs ont été ajoutés au centre de chaque galaxie. Attaquez-en un avec des essaims de soleil, et automatisez l'attaque.", tr: "Her galaksinin merkezine kara delikler eklendi. Bir kara deliğe güneş sürüleriyle saldırılabiliyor ve saldırı otomatikleştirilebiliyor.", zh: "每个星系中心新增了黑洞。用恒星蜂群攻打黑洞，并可以将攻击设为自动化。" },
  },
  {
    at: "2026-06-27T12:02:00Z",
    text: { en: "Select multiple planets at once and command them together.", de: "Mehrere Planeten lassen sich gleichzeitig auswählen und gemeinsam befehligen.", es: "Selecciona varios planetas a la vez y dirígelos juntos.", fr: "Sélectionnez plusieurs planètes à la fois et commandez-les ensemble.", tr: "Birden fazla gezegen aynı anda seçilip birlikte komuta edilebiliyor.", zh: "现在可以同时选中多颗行星并一并指挥。" },
  },
  {
    at: "2026-06-27T12:01:00Z",
    text: { en: "Planets no longer have a probe capacity. A planet holds as many probes as you leave on it.", de: "Planeten haben keine Sondenkapazität mehr. Ein Planet hält so viele Sonden, wie man auf ihm lässt.", es: "Los planetas ya no tienen capacidad de sondas. Un planeta guarda tantas sondas como le dejes.", fr: "Les planètes n'ont plus de capacité de sondes. Une planète garde autant de sondes que vous y laissez.", tr: "Gezegenlerin artık sonda kapasitesi yok. Bir gezegen üzerinde bıraktığın kadar sonda tutuyor.", zh: "行星不再有探针容量上限。留在行星上多少探针，行星就能容纳多少。" },
  },
  {
    at: "2026-06-27T12:00:00Z",
    text: { en: "You can now send swarms directly at a sun, and automate sun attacks per planet.", de: "Schwärme können jetzt direkt auf eine Sonne geschickt werden, und Sonnenangriffe lassen sich pro Planet automatisieren.", es: "Ahora puedes enviar enjambres directamente a un sol, y automatizar los ataques a soles por planeta.", fr: "Vous pouvez maintenant envoyer des essaims directement sur un soleil, et automatiser les attaques de soleil par planète.", tr: "Artık sürüler doğrudan bir güneşe yollanabiliyor ve güneş saldırıları gezegen başına otomatikleştirilebiliyor.", zh: "现在可以直接派蜂群攻打恒星，并可以按行星设置攻打恒星的自动化。" },
  },
  {
    at: "2026-06-26T12:01:00Z",
    text: { en: "Solar surge and solar discharge removed.", de: "Sonnenschub und Sonnenentladung wurden entfernt.", es: "Se eliminaron la oleada solar y la descarga solar.", fr: "La surtension solaire et la décharge solaire ont été supprimées.", tr: "Güneş patlaması ve güneş boşalması kaldırıldı.", zh: "移除了恒星涌浪和恒星放电。" },
  },
  {
    at: "2026-06-26T12:00:00Z",
    text: { en: "Swarm speed no longer depends on how many probes are in it. Speed is now positional: 0.25x at a galaxy's core, up to 4x at the rim.", de: "Die Geschwindigkeit eines Schwarms hängt nicht mehr von der Anzahl der Sonden darin ab. Sie ist jetzt positionsabhängig: 0.25x im Zentrum einer Galaxie, bis zu 4x am Rand.", es: "La velocidad del enjambre ya no depende de cuántas sondas lleva. Ahora es posicional: 0,25× en el núcleo de una galaxia, hasta 4× en el borde.", fr: "La vitesse d'un essaim ne dépend plus du nombre de sondes qu'il transporte. Elle est maintenant positionnelle : 0,25× au cœur d'une galaxie, jusqu'à 4× au bord.", tr: "Sürü hızı artık içindeki sonda sayısına bağlı değil. Hız artık konuma bağlı: galaksinin çekirdeğinde 0,25x, kenarında 4x'e kadar.", zh: "蜂群速度不再取决于其中有多少探针。速度现在由位置决定：星系核心为 0.25 倍，边缘最高可达 4 倍。" },
  },
];

/** Escapes text for use inside HTML, since entries are authored as plain strings. */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Entries strictly newer than `since` (any Date-parseable string), newest first. */
export function patchNotesSince(since: string): PatchNote[] {
  const ms = Date.parse(since);
  if (!Number.isFinite(ms)) return [];
  return PATCH_NOTES.filter((note) => Date.parse(note.at) > ms);
}

/**
 * Consecutive entries bucketed by their UTC day, for display. The input is newest-first, so
 * a day's entries are always adjacent and each day yields exactly one group.
 */
export function groupedByDay(
  notes: PatchNote[],
): Array<{ date: string; texts: Array<Record<Locale, string>> }> {
  const groups: Array<{ date: string; texts: Array<Record<Locale, string>> }> = [];
  for (const note of notes) {
    const date = note.at.slice(0, 10);
    const last = groups[groups.length - 1];
    if (last && last.date === date) last.texts.push(note.text);
    else groups.push({ date, texts: [note.text] });
  }
  return groups;
}

/** Day heading in one locale, e.g. "20 August 2026". */
export function patchNoteLabel(date: string, locale: Locale): string {
  // The date string names a UTC calendar day. Rendering it in UTC keeps that day from
  // shifting under a server whose own clock sits in another zone.
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(bcp47(locale), {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** `<h2>` per day plus a `<ul>` of entries, for the page body. */
export function patchNotesBody(locale: Locale): string {
  return groupedByDay(PATCH_NOTES)
    .map(
      (group) => `
<h2>${patchNoteLabel(group.date, locale)}</h2>
<ul>
${group.texts.map((text) => `<li>${escapeHtml(text[locale])}</li>`).join("\n")}
</ul>`,
    )
    .join("\n");
}
