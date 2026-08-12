// Türkçe wiki. İçerik en/wiki.ts'teki İngilizce sürümün karşılığıdır; sayfa kimlikleri ve
// slug'lar İngilizcedeki gibi kalır, çünkü hreflang eşleşmesi bunlar üzerinden yapılır.
//
// Gövdeler elle yazılmış, güvenilen HTML'dir (<b>/<table> bilerek kullanılır) ve sayfa
// bileşeni tarafından ham olarak basılır. Sayfadaki diğer her şey (menü etiketi, başlık,
// açıklama, üst başlık, giriş cümlesi) metin olarak basılıp kaçışlanır, yani o alanlarda
// "&amp;" değil düz "&" bulunur.
//
// Terimler oyun içi katalogla (src/i18n/tr.ts) aynıdır: meteorite "göktaşı", skin
// "kaplama", probe "sonda".
//
// Sayılar yalnızca `b` üzerinden gelir, böylece bir sabit değiştiğinde bütün diller aynı
// anda güncellenir. Elle yazılmış binlik ayraçlı sayıları numbers.test.ts yakalar.
//
// Bilerek JSX içermez: Playwright testleri bu modülü doğrudan içe aktarır.
import { PLAY_PATH } from "../../site.js";
import type { Balance } from "../numbers.js";
import type { WikiPage } from "../../types.js";

const SUFFIX = " — Swarm MMO Wiki";

export function wikiPages(b: Balance): WikiPage[] {
  return [
    {
      page: "getting-started",
      slug: "getting-started",
      nav: "Başlangıç",
      title: "Başlangıç" + SUFFIX,
      description:
        "Swarm MMO nasıl oynanır: bir ana sistemle doğ, sahipsiz gezegenleri al ve kazanmak için bir galaksinin kara deliğini çökertmeye çalış.",
      heading: "Başlangıç",
      lead: "Yeni oyuncular için oyunun kısa bir özeti.",
      body: `
<p><a href="${PLAY_PATH}">Oyna</a>'ya bas, sahipsiz gezegenlerle çevrili tek bir ana gezegenle doğarsın. Sahip olduğun her gezegen zamanla sonda üretir ve daha fazla gezegeni sondalarla alırsın.</p>
<h2>İlk hamlelerin</h2>
<ol>
<li><b>Sahipsizleri al.</b> Ana gezegeninden yakındaki sahipsiz bir gezegene sürükle ve sonda yolla. Aldığın her gezegen üretimine eklenir, o yüzden erken büyü.</li>
<li><b>Sınırlarını izle.</b> Diğer oyuncular senin yakınında doğar. Çevrende renk değiştiren gezegenler, birinin senin yönüne doğru büyüdüğü anlamına gelir.</li>
<li><b>Yükselt.</b> Seviyesi yüksek gezegenler daha çok sonda üretir. Biriktir ve elinde tutmayı düşündüğün gezegenleri yükselt.</li>
</ol>
<h2>Görevler</h2>
<p>Ekranın sol alt köşesinde duran üç tek seferlik görev aynı ilk hamleleri kapsar. Her biri bir kez <b>${b.questReward} kredi</b> öder ve üçü de bitince panel kaybolur.</p>
<ol>
<li><b>Bir gezegen fethet.</b> Ana gezegeninin yanında ikinci bir gezegene sahip ol.</li>
<li><b>Bir gezegen yükselt.</b> Herhangi bir gezegeni 2. seviyeye çıkar.</li>
<li><b>Bir güneş fethet.</b> Bir güneşe en az 100 sonda yolla; varışta her 100 sonda 1 süper sondaya dönüşür (bkz. <a href="/tr/wiki/suns">Güneşler</a>).</li>
</ol>
<p>İlerleme sunucuda tutulur, yani sayfayı yenilesen de kaybolmaz ve kameranın nerede olduğuyla ilgisi yoktur. Böyle kazanılan krediler misafir hesapta da çalışır; harcamak için doğrulanmış bir e-posta gerekir (bkz. <a href="/tr/wiki/cosmetics">Krediler &amp; Kozmetikler</a>).</p>
<h2>Nasıl kazanılır</h2>
<p>Her galaksinin çekirdeğinde bir <b>kara delik</b> vardır. Galaksideki bütün güneşler sende ya da klanındaysa o kara deliği ele geçirebilir, orada <b>${b.collapseThreshold} mega sonda</b> biriktirip <b>çökertebilirsin</b>. Çökertme, kendi mülklerin dâhil bütün galaksiyi yok eder ve sahip olduğun her güneşin ürettiği enerjiyi kalıcı olarak artırır (bkz. <a href="/tr/wiki/prestige">Prestij</a>). Yolun tamamı için <a href="/tr/wiki/black-holes">Kara Delikler</a> sayfasına bak.</p>`,
      related: ["planets", "attacking", "black-holes", "prestige", "cosmetics"],
    },
    {
      page: "planets",
      slug: "planets",
      nav: "Gezegenler",
      title: "Gezegenler, Üretim ve Yükseltmeler" + SUFFIX,
      description:
        "Swarm MMO'da gezegenler nasıl işler: dakikadaki sonda üretimi, gezegen seviyeleri, yükseltme maliyetleri ve neden bir kapasite sınırı olmadığı.",
      heading: "Gezegenler",
      body: `
<p>Sahip olduğun her gezegen dakikada sonda üretir ve seviye yükseldikçe üretim artar: <b>1. seviye</b> bir gezegen dakikada 1, <b>10. seviye</b> bir gezegen 10 sonda üretir. Hiç üretmeyen tek cisim <a href="/tr/wiki/meteorites">göktaşıdır</a>, ki aynı nedenle yükseltilemez de.</p>
<p>Bir gezegen sahibinin renginde iki sayı taşır: üzerindeki sonda sayısı ve altında daha küçük punto ile seviyesi. Bütün gezegenler aynı boyutta çizilir, seviye bu yüzden kenarda da işaretlidir: konturun hemen içinde ${b.maxPlanetLevel} çentik, yukarıdan başlayıp saat yönünde dolar, her seviye için biri sahibinin renginde yanar, kalanlar kısa ve soluktur. Uzaklaştıkça önce kenardaki gösterge, sonra gezegenler kareye dönüşünce iki sayı da çizilmez.</p>
<h2>Kapasite yok</h2>
<p><b>Kapasite sınırı yoktur</b>. Sonda sayısı sınırsız büyür ve hiçbir şey erimez, yani bir gezegen büyük bir stoğun üzerinde süresiz oturabilir.</p>
<h2>Yükseltme</h2>
<p>Bilgisine bakmak ya da yükseltmek için gezegenlerinden birine tıkla. Bir yükseltme <b>100 &times; seviye&sup2; sonda</b> tutar: 2. seviye için ${b.upgradeToLevel2}, 3. seviye için ${b.upgradeToLevel3}, 4. seviye için ${b.upgradeToLevel4} ve bu böyle gider, en fazla ${b.maxPlanetLevel}. seviyeye kadar. Yükseltmeyi otomatikleştirebilirsin de: gezegen parası yeter yetmez kendi kendini yükseltir (bkz. <a href="/tr/wiki/automation">Otomasyon</a>). Menüsünde bunların ikisi de bulunmayan tek gezegen <a href="/tr/wiki/meteorites">göktaşıdır</a>.</p>`,
      related: ["getting-started", "attacking", "meteorites", "automation", "notifications"],
    },
    {
      page: "meteorites",
      slug: "meteorites",
      nav: "Göktaşları",
      title: "Göktaşları & Bedava Kredi" + SUFFIX,
      description:
        "Göktaşları Swarm MMO'daki geçici gezegenlerdir. Bir saatlik ömrü boyunca elinde tutarsan 1 kredi öder; kredi kazanmanın satın almadan işleyen dört yolundan biri.",
      heading: "Göktaşları",
      lead: "Süresi dolduğunda kimin elindeyse ona bir kredi ödeyen geçici gezegenler.",
      body: `
<p>Her galakside <b>${b.meteoriteSpawnMinutes} dakikada</b> bir boş bir kareye göktaşı düşer ve <b>1 saat</b> kalır. Haritada kehribar renginde işaretlenir; saati işledikçe boşalan bir halkası ve altında kalan süre yazar. İşaret, galaksi başına tek bir disk çizen en uzak yakınlaştırma kademesi dışında her kademede görünür.</p>
<h2>Bir göktaşını almak</h2>
<p>Göktaşı, kalan çoğu bakımdan sıradan bir <b>1. seviye</b> gezegendir. Sahipsiz başlar, takviye edilebilir, saldırıya uğrayabilir ve herhangi bir gezegen gibi el değiştirir (bkz. <a href="/tr/wiki/attacking">Saldırı &amp; Ele Geçirme</a>). <b>Hiç sonda üretmez</b>: garnizonu yalnızca sürüler geldikçe ya da ayrıldıkça değişir ve saat dolduğunda üzerinde ne varsa onunla birlikte kaybolur.</p>
<p>Bir göktaşı <b>yükseltilemez</b> ve bir saati boyunca 1. seviyede kalır. Hiçbir seviyede üretim yapmadığı için yükseltmenin tuttuğu sondalar hiçbir şey satın almaz, sonra da cisimle birlikte yok olur. Radyal menü göktaşında Yükselt ve Oto düğmelerini göstermez, geriye Kapat ve Seç kalır; <a href="/tr/wiki/command-center">Komuta Merkezi</a>'nin yükseltme eylemleri de göktaşını işlem yapılmayan bir cisim sayar.</p>
<p>Bir <a href="/tr/wiki/automation">saldırı otomasyonu</a> da göktaşını hedef alamaz. Göktaşı bir saat içinde yok olur, dolayısıyla ona yöneltilmiş bir otomasyon ömrünün çoğunu artık var olmayan bir gezegene nişan alarak geçirirdi. Radyal menü göktaşında Oto düğmesini soluklaştırır, Komuta Merkezi de göktaşını hedefleyen bir otomasyonu kabul etmez. Göktaşını elle al.</p>
<p>Garnizonu nereye düştüğüne bağlıdır. Galaksinin dış yarısındaki göktaşları <b>1 ila 5 sonda</b> tutar ve tek bir küçük sürüyle alınabilir. Çekirdeğe yaklaştıkça garnizon büyür, merkezde <b>200 ila 1.000 sonda</b> olur. Göktaşları diskin herhangi bir yerine düştüğü için çoğu ucuz olanlardandır.</p>
<h2>Ödeme</h2>
<p>Saat dolduğunda göktaşı kimin elindeyse ona <b>1 kredi</b> ödenir ve gezegen kaybolur. Kimsenin almadığı ya da tekrar sahipsize düşen bir göktaşı hiçbir şey ödemez. O sırada ona doğru yolda olan sürüler de onunla birlikte kaybolur ve göktaşı sıralamadaki gezegen sayına hiç sayılmaz.</p>
<p>Göktaşları, kredi almadan kredi kazanmanın istikrarlı yoludur ve misafir hesapta da çalışır. Diğer üç ücretsiz kaynak daha seyrektir: üç <a href="/tr/wiki/getting-started">görev</a> her biri bir kez ${b.questReward} kredi öder, davet ettiğin ve ${b.referralQualifyEnergy} toplam enerjiye ulaşan bir oyuncu ${b.referralReward} kredi getirir, bir <a href="/tr/wiki/black-holes">kara deliği</a> çökertmek de ${b.collapseReward} kredi öder (bkz. <a href="/tr/wiki/cosmetics">Krediler &amp; Kozmetikler</a>). Kredi harcamak yine doğrulanmış bir e-posta ister ve misafirken kazandığın krediler giriş yaptığın hesaba taşınır.</p>`,
      related: ["planets", "attacking", "cosmetics"],
    },
    {
      page: "attacking",
      slug: "attacking",
      nav: "Saldırı & Ele Geçirme",
      title: "Saldırı, Ele Geçirme ve Sürü Hızı" + SUFFIX,
      description:
        "Swarm MMO'da savaş: sürü yolla, düşman ve sahipsiz gezegenleri ele geçir, sürü hızını denetlemek için fırlatma konumunu kullan.",
      heading: "Saldırı & Ele Geçirme",
      body: `
<p>Gezegeninden hedefe sürükle, sonra bırakıp kaç sonda yollayacağını seç. Kendi galaksinde her sonda varır, yani <b>yolda kayıp yoktur</b> ve her hedefe ulaşılabilir. Sürüklerken imleç <b>yolculuk süresini</b> gösterir.</p>
<p><b>Başka bir galaksideki</b> bir cismi hedeflemek istisnadır: sürünün bir kısmı sınırı geçerken yok olur. Ne kadarı, yalnızca <b>hedef</b> galaksiye bağlıdır. O galaksi doldukça bedel düşer: kimsenin bir gezegen sahiplenmediği bir galakside sürünün tamamı, tamamen sahiplenilmiş bir galakside hiçbiri.</p>
<table>
<thead><tr><th>Hedef galakside sahiplenilmiş gezegenler</th><th>Sınırda kaybolan sürü</th></tr></thead>
<tbody>
${b.borderToll.map((row) => `<tr><td>${row.owned}%</td><td>${row.loss}%</td></tr>`).join("\n")}
</tbody>
</table>
<p>Bedel sondalar, süper sondalar ve mega sondalar için aynı şekilde geçerlidir, otomasyonlar için de her tetiklemede. Gezegenler el değiştirdikçe güncellenir ve saldırı kadranı yollamadan önce güncel rakamı gösterir.</p>
<p>Kimsenin bir gezegen sahiplenmediği bir galaksi <b>ulaşılamaz</b>: ne yollarsan yolla, oraya her fırlatma reddedilir. Yeni oyuncular bu galaksilere doğar. Oraya doğarak varılır, işgal ederek değil.</p>
<p>Sınır bedeli varıştaki dönüşümden önce alınır, ikisi birleşir ve her taban bedelle birlikte yükselir. Yarısı sahiplenilmiş bir galaksinin aldığı %${b.crossGalaxyAnchorLossPct} bedelde bir süper sonda <b>${b.superProbeCostAtAnchor} sondaya</b>, bir mega sonda <b>${b.megaProbeCostAtAnchor} süper sondaya</b> mal olur. Daha küçük fırlatmalar kabul edilip yolda kaybedilmek yerine reddedilir; varışta dönüşen bir otomasyon da aynı rakamın altına ayarlanamaz.</p>
<p>Tabanın üzerinde bir yollama <b>dönüşen kadarına kırpılır</b>. Son tam süper sondanın, ya da bedelin ayakta bıraktığı son sondanın ötesindeki sondalar hesaptan düşülüp varışta yok olurdu, bu yüzden kaynakta kalırlar: kendi galaksindeki bir güneşe yollanan 543 sonda 500 olarak yola çıkar ve gezegen 43'ü tutar. Bir <a href="/tr/wiki/automation">otomasyon</a> da aynı şekilde kırpılır ve elde tuttuğu, bir sonraki tetiklemeye sayılır.</p>
<p>Kademe değiştirmeyen bir fırlatmanın da tabanı vardır. Dokuz sondanın onda biri hiçe yuvarlanır, o yüzden başka bir galaksideki gezegene sonda ya da başka bir galaksinin güneşine süper sonda yollamak en az <b>10</b> ister. Altındaki fırlatmalar reddedilir.</p>
<h2>Hız nereden fırlattığına bağlıdır</h2>
<p>Sürü hızı, sürünün <b>nereden fırlatıldığına</b> bağlıdır, kaç sonda taşıdığına değil. Bir galaksinin kenarına yakın fırlatılan sürüler taban hızın <b>4&times;</b>'ine kadar çıkar, çekirdeğin derinlerinden çıkanlar ise <b>&frac14;&times;</b> kadar yavaş gider; ölçek galaksi merkezine olan uzaklıkla belirlenir. Yavaş bir sürü savunana tepki vermek için daha çok zaman tanır.</p>
<h2>Ele geçirme</h2>
<p>Sürün bir düşman ya da sahipsiz gezegene vardığında sondaları savunanlarla çarpışır. Sonunda daha çok sondan kalırsa gezegen senindir. Beraberlik savunanın lehinedir, yani bir gezegeni almak garnizon artı bir ister. Kendi gezegenlerine ya da bir müttefikinkine yollanan sondalar onları <b>takviye eder</b>.</p>
<p>Aşman gereken garnizon <b>varış anındaki</b> garnizondur, fırlattığın andaki değil. 10. seviyedeki bir savunan, sürün havadayken dakikada 10 sonda üretmeye devam eder. <a href="/tr/wiki/energy-and-tech">Savunma</a> çıtayı daha da yükseltir: sahibinin elindeki bir güneşin yarıçapı içinde gezegenin garnizonu <b>seviye başına %1 fazla</b> sayılır, 100. seviyede iki katına kadar.</p>
<p>Yollama kadranı bu sayıyı işaretler. Tek bir gezegenden sürüklediğinde kadran, hedefi tam olarak ele geçiren yollamada <b>alır</b> etiketli parlak bir çentik gösterir; garnizon artışı ve Savunma hesaba katılmıştır. Çentiğin üzerinde bırakırsan tam o kadar sonda gider, fazlası değil. İşaret yalnızca tek kaynak için çizilir. Birkaç sürü ayrı ayrı savaşlar olarak varır ve <a href="/tr/wiki/energy-and-tech">Dayanıklılık</a> her savaştan sonra savunana kaybının bir kısmını geri verir, bu yüzden toplu bir saldırının işaretlenecek tek bir sayısı yoktur.</p>
<p>Bir varış, saldıranın renginde ve indiği cisme göre ölçeklenmiş bir şok dalgası olarak çizilir, böylece beklemediğin bir iniş bile haritada görünür. Bir saniyeden kısa sürer ve yalnızca bir sürünün vardığı anlamına gelir; gezegenin el değiştirip değiştirmediğini üzerindeki sayı söyler.</p>`,
      related: ["planets", "meteorites", "suns", "strategy", "notifications"],
    },
    {
      page: "suns",
      slug: "suns",
      nav: "Güneşler",
      title: "Güneşler & Süper Sondalar" + SUFFIX,
      description:
        "Güneşler Swarm MMO'da enerji üreten hedeflerdir. Süper sondalarla ele geçir, savun ve aralarında takviye aktar.",
      heading: "Güneşler",
      lead: "Güneşler özel hedeflerdir; sahibinin renginde dolu bir disk ve çevresinde bir hale ile çizilir. Bir güneşin arkasındaki soluk renkli çember onun yarıçapıdır.",
      body: `
<h2>Bir güneşi almak</h2>
<p>Güneşler <b>süper sondalarla</b> ele geçirilir. Gezegenlerinden birinden bir güneşe sürükle ve kaç sonda yollayacağını seç. Varışta her <b>${b.superProbeCost} sonda 1 süper sondaya dönüşür</b> ve bir yollama, yola çıkmadan önce bunların tam sayısına kırpılır, yani bir saldırı en az ${b.superProbeCost} sonda ister, yarısı sahiplenilmiş bir galaksiden ise ${b.superProbeCostAtAnchor} (bkz. <a href="/tr/wiki/attacking">Saldırı &amp; Ele Geçirme</a>, sınır bedeli orada bir eğridir). Dost bir güneşin yarıçapı içinden fırlatıldığında <a href="/tr/wiki/energy-and-tech">Dönüşüm</a> teknolojisi iki rakamı da düşürür. Süper sondalar güneşin savunanlarıyla çarpışır; savunandan fazlasıyla bitirirsen güneş, enerji geliriyle birlikte senindir.</p>
<h2>Savunma</h2>
<p>Bir güneşin süper sondaları <b>yalnızca savaştan</b> gelir, çünkü güneşler kendi başlarına süper sonda üretmez. Sahip olduğun bir güneşi daha fazla süper sonda yollayarak takviye et. Her saldırı garnizonu aşındırır, o yüzden çekişmeli güneşler tekrarlanan saldırılardan sonra el değiştirir.</p>
<h2>Güneş sürüleri</h2>
<p>Sahip olduğun bir güneşten diğerine süper sonda da aktarabilirsin. Normal sürüler gibi davranırlar: hız kaynak güneşin galaksisinde nerede olduğuna bağlıdır ve varışta savaşırlar. Bir galaksinin içinde her süper sonda varır. Başka bir galaksideki güneşe yöneltilen aktarım, her sürünün ödediği sınır bedelini öder, yani bir tane indirmeye yetecek kadar birikmesini bekler: yarısı sahiplenilmiş bir galaksiye karşı 10 süper sonda, daha boş bir galaksiye karşı daha fazlası (bkz. <a href="/tr/wiki/attacking">Saldırı &amp; Ele Geçirme</a>). Fırlatmak için sahip olduğun bir güneşten başka bir güneşe sürükle.</p>`,
      related: ["energy-and-tech", "black-holes", "prestige", "attacking", "notifications"],
    },
    {
      page: "black-holes",
      slug: "black-holes",
      nav: "Kara Delikler",
      title: "Kara Delikler & Prestij" + SUFFIX,
      description:
        "Bir galaksinin çekirdeğindeki kara delik Swarm MMO'nun oyun sonudur. Galaksideki bütün güneşleri fethet, mega sonda biriktir ve kalıcı prestij için çökert.",
      heading: "Kara Delikler & Prestij",
      lead: "Her galaksinin merkezinde bir kara delik durur. Birini çökertmek oyun sonudur ve ona ulaşmak için fethettiğin galaksiyi yok eder.",
      body: `
<p>Kara delik, içine düşen maddenin yaylarıyla çevrili siyah bir disktir ve çevresinde ızgara kararır. Uzaklaştırdığında bile görünür kalır, <b>mega sondalardan</b> oluşan bir garnizon tutar ve sahipsiz başlar. En uzak yakınlaştırma kademesinde geriye kalan tek şey odur: bütün galaksi, sahibinin renginde tek bir disk olarak çizilir.</p>
<h2>Saldırı</h2>
<p>Süper sonda yollamak için <b>güneşlerinden</b> birinden bir kara deliğe sürükle. Varışta her <b>${b.megaProbeCost} süper sonda 1 mega sondaya dönüşür</b> ve bir yollama, yola çıkmadan önce bunların tam sayısına kırpılır, yani bir saldırı en az ${b.megaProbeCost} süper sonda ister. Mega sondalar kara deliğin garnizonuyla tıpkı bir güneş savaşındaki gibi çarpışır. Savunandan fazlasıyla bitirirsen kara delik senindir. Herhangi bir galaksideki kara deliğe, başka bir galaksiden de saldırabilirsin; orada sınır bedeli alt sınırı yükseltir: yarısı sahiplenilmiş bir galaksiye karşı <b>${b.megaProbeCostAtAnchor} süper sonda</b>, daha boş bir galaksiye karşı daha fazlası.</p>
<p>Kara delik sendeyse, ona yapılan bir fırlatma ve sonucu <b>Kayıtlar</b>'da görünür; gezegen ve güneş saldırılarından ayrı olarak susturabileceğin kendi grubu vardır (bkz. <a href="/tr/wiki/notifications">Kayıtlar ve bildirimler</a>).</p>
<h2>Çökertme</h2>
<p>Sahip olduğun bir kara deliği çökertebilmen için iki koşulun birden sağlanması gerekir:</p>
<ul>
<li><b>Galaksideki her güneş</b> sende ya da bir klan müttefikinde olmalı. Başka oyuncuların güneşleri de sahipsiz güneşler de aleyhine sayılır.</li>
<li>Kara delikte <b>${b.collapseThreshold} mega sonda</b> garnizonda olmalı. Daha fazla süper sonda yollayarak takviye et; her düşman saldırısı garnizonu aşındırır.</li>
</ul>
<p>İkisi de sağlandığında kara deliğe tıkla ve <b>Çökert</b>'i seç.</p>
<h2>Prestij</h2>
<p>Çökertme enerji ödemez. Bunun yerine kalıcı bir <b>prestij</b> seviyesi verir: evrenin neresinde olursa olsun sahip olduğun her güneş kalıcı olarak <b>dakikada bir enerji daha</b> üretir. Ayrıca <b>${b.collapseReward} kredi</b> öder. İkisini de yalnızca kara deliği çökerten oyuncu kazanır. Bir seviyenin ne değdiğini ve çökertmenin sana neye mal olduğunu <a href="/tr/wiki/prestige">Prestij</a> sayfasında bulabilirsin.</p>
<p>Çökertme, <em>senin</em> orada tuttuğun her gezegen ve güneş dâhil bütün galaksiyi siler. Hak kazanmak için galaksiyi fethetmen gerektiğinden yok olanın çoğu kendi malındır ve yeniden kurana kadar gelirin düşer.</p>
<p>Galaksiler zamanlayıcıyla sıfırlanmaz: mevcutlar doldukça yenileri doğar ve çökertilen bir galaksi kendi yerini boşaltır.</p>`,
      related: ["prestige", "suns", "energy-and-tech", "clans", "notifications"],
    },
    {
      page: "prestige",
      slug: "prestige",
      nav: "Prestij",
      title: "Prestij" + SUFFIX,
      description:
        `Prestij, Swarm MMO'daki kalıcı ilerlemedir. Çökerttiğin her galaksi, evrenin neresinde olursa olsun sahip olduğun her güneşe dakikada 1 enerji ekler ve ${b.collapseReward} kredi öder.`,
      heading: "Prestij",
      lead: "Prestij, bir galaksi çökertmesinin ödediğinin kalıcı yarısıdır. Sahip olduğun her güneşin ürettiği enerjiyi kalıcı olarak ve her yerde yükseltir.",
      body: `
<p>Bir <a href="/tr/wiki/black-holes">kara deliği</a> her çökerttiğinde bir prestij seviyesi kazanırsın. Bir güneş bundan sonra senin için dakikada <b>1 + prestij seviyen</b> enerji üretir: ilk çökertmeden önce 1, sonra 2, ikincisinden sonra 3. Seviye sayısında bir üst sınır yoktur ve bonus yalnızca çökerttiğin galaksideki güneşlere değil, elindeki her güneşe uygulanır.</p>
<p>Aynı çökertme ayrıca <b>${b.collapseReward} kredi</b> öder. Krediler kozmetikleri ve Komuta Merkezi'ni alır, asla sonda ya da üretim almaz; hesabındaki her şey gibi onlar da çökertmeden sağ çıkar. Bkz. <a href="/tr/wiki/cosmetics">Krediler &amp; Kozmetikler</a>.</p>
<h2>Bir seviye kazanmak</h2>
<p>Çökertme, kara deliğin sende ve orada <b>${b.collapseThreshold} mega sonda</b> garnizonda olmasını, galaksideki her güneşin de sende ya da bir klan müttefikinde olmasını ister. Yolun tamamı <a href="/tr/wiki/black-holes">Kara Delikler</a>'de; oraya varmak için gereken süper sondalar <a href="/tr/wiki/suns">Güneşler</a>'de anlatılır.</p>
<h2>Bir seviye ne değer</h2>
<table>
<thead><tr><th>Prestij</th><th>Güneş başına dakikada enerji</th><th>20 güneşten gelir</th></tr></thead>
<tbody>
<tr><td>0</td><td>1</td><td>20 / dk</td></tr>
<tr><td>1</td><td>2</td><td>40 / dk</td></tr>
<tr><td>2</td><td>3</td><td>60 / dk</td></tr>
<tr><td>5</td><td>6</td><td>120 / dk</td></tr>
<tr><td>10</td><td>11</td><td>220 / dk</td></tr>
</tbody>
</table>
<p>Her seviye güneş başına aynı sabit 1 enerjiyi eklediği için en çok ilk seviyeler işe yarar: ilk çökertme hızını ikiye katlar, ikincisi üzerine %50 ekler, onuncusu %10. Sonraki seviyeleri almaya değer kılan şey teknoloji ağacıdır; tek bir dalı ${b.maxTechLevel}. seviyeye çıkarmak ${b.techRunTotal} enerji tutar (bkz. <a href="/tr/wiki/energy-and-tech">Enerji &amp; Teknoloji</a>).</p>
<h2>Bir çökertme neye mal olur</h2>
<p>Çökertme galaksiyi siler: içindeki her gezegen ve güneş, seninkiler dâhil, otomasyonlarıyla birlikte gider. Diğer galaksilerdeki mülklerine dokunulmaz ve kimse oyundan çıkarılmaz. Çökertme seni tamamen boşta bırakırsa başka yerde tuttuklarından yeniden kurabilir ya da yeni bir ana sistem için hesap panelindeki <b>Yeniden Başlat</b>'ı kullanabilirsin. Prestij, enerji bakiyen, teknoloji seviyelerin, kredilerin ve kaplamaların hesabında durur ve her iki durumda da kalır.</p>
<p>Bir çökertmenin sana gelir kaybettirip kaybettirmediği, güneş sayının ne kadarının o galakside olduğuna bağlıdır. Prestij 0'da hız 1'den 2'ye çıkar, yani güneşlerinin <b>yarısına</b> kadarını kaybetsen bile öncekinden fazla kazanırsın. Prestij 1'de başabaş noktası güneşlerinin üçte biri, prestij 2'de dörtte biridir ve giderek daralır. Sonda üretimi daha ağır darbe alır: gezegenler gitmiştir ve onları ancak yeniden yayılmak geri getirir.</p>
<h2>Klanda prestij</h2>
<p>Müttefik güneşler güneş koşuluna sayılır, yani bir <a href="/tr/wiki/clans">klan</a> bir galaksiyi birlikte fethedebilir, ama prestij seviyesi kara deliği çökerten tek oyuncuya gider. Klanlar genellikle çökertmeler arasında kara deliği kimin tutacağını sırayla değiştirir.</p>
<h2>Nerede görünür</h2>
<p>Kendi seviyen ve ondan çıkan hız, <b>Teknoloji</b> panelinde enerji bakiyenin yanındadır. Başka bir oyuncunun kartında bir tane olduğunda <b>Çökertilen galaksiler</b> yazar. Çökertme onayı, işleme girmeden önce önceki ve sonraki hızı açıkça yazar.</p>`,
      related: ["black-holes", "energy-and-tech", "clans", "suns"],
    },
    {
      page: "energy-and-tech",
      slug: "energy-and-tech",
      nav: "Enerji & Teknoloji",
      title: "Enerji & Teknoloji Yükseltmeleri" + SUFFIX,
      description:
        "Enerji, Swarm MMO'nun güneşlerden kazanılan araştırma parasıdır. Dost güneşlerin yakınındaki gezegenleri ve sürüleri güçlendiren beş yükseltmeye harca.",
      heading: "Enerji & Teknoloji Yükseltmeleri",
      body: `
<h2>Enerji</h2>
<p>Enerji senin kişisel araştırma parandır ve tek kaynağı güneşlerdir: sahip olduğun her güneş bakiyene <b>dakikada 1 enerji</b> ekler, bakiye <b>Teknoloji</b> panelinde görünür. Bir galaksinin <a href="/tr/wiki/black-holes">kara deliğini</a> çökertmek doğrudan enerji ödemez; bunun yerine o hızı güneş başına bir artırır (bkz. <a href="/tr/wiki/prestige">Prestij</a>). Yani iki galaksi çökertmiş bir oyuncu tuttuğu her güneşten dakikada 3 enerji kazanır. Enerji klan içinde hiç paylaşılmaz, herkes kendininkini harcar.</p>
<h2>Teknoloji yükseltmeleri</h2>
<p>Enerjiyi <b>Teknoloji</b> panelinde beş yükseltmeye harca. Her biri <b>${b.maxTechLevel}. seviyeye</b> kadar çıkar, ama fiyat dik biçimde tırmanır, dolayısıyla son seviyeler bitirilecek bir iş değil, galaksi çökertmiş oyuncular için uzun vadeli bir hedeftir. Yükseltmeler yalnızca sende ya da bir klan müttefikinde olan bir güneşin yarıçapındaki gezegenlere ve sürülere yarar; dost bir güneşin yarıçapı dışında kalan hiçbir şey bonus almaz.</p>
<ul>
<li><b>Hız (+%1/sv):</b> güçlendirilmiş gezegenlerden fırlatılan sürüler daha hızlı gider.</li>
<li><b>İnşa (+%0,5/sv):</b> güçlendirilmiş gezegenler daha hızlı sonda üretir.</li>
<li><b>Savunma (+%1/sv):</b> güçlendirilmiş bir gezegen saldırıya uğradığında garnizonu daha fazla sayılır. Saldıranın <a href="/tr/wiki/attacking">yollama kadranı</a> senin seviyeni okuyup yükselen eşiği işaretler, yani bu sana sürpriz değil sonda kazandırır.</li>
<li><b>Dayanıklılık (%0,5/sv):</b> güçlendirilmiş bir gezegen bir saldırıyı püskürttüğünde kaybedeceği sondaların o kadarı sağ kalır. Ayrı ayrı gelen bir sürü dalgasına karşı bu birikir: içeri giremeyen her sürü, garnizona aldığının bir kısmını bırakır.</li>
<li><b>Dönüşüm (%0,5/sv):</b> sürü dost bir güneşin yakınından fırlatıldıysa süper sondaların dönüşüm maliyeti o kadar düşer, yani ${b.maxTechLevel}. seviyede bir tanesi 100 yerine 50 sondaya gelir. Bir güneş saldırısının koyması gereken alt sınır da onunla birlikte düşer. Otomasyon indirimsiz 100 tabanını korur: ayarlı olduğu sürece tetiklenir ve indirimi veren güneşi kaybetmek onu gezegenin bütün üretimini zamanlayıcıyla yakar hâlde bırakırdı.</li>
</ul>
<p>Bir teknoloji seviyesi, satın aldığın <b>seviyenin karesinin 100 katı</b> enerji tutar: 1. seviye için ${b.techCostLevel1}, 2. seviye için ${b.techCostLevel2}, 3. seviye için ${b.techCostLevel3}, 5. seviye için ${b.techCostLevel5} ve ${b.maxTechLevel}. seviye için ${b.techCostMaxLevel}. Tek bir teknolojide ${b.maxTechLevel}. seviyeye ulaşmak toplam ${b.techRunTotal} enerji tutar, yani ağacın üst yarısını ödeyen şey prestijle güçlenmiş güneşlerden gelen düzenli akıştır. (Bunu, sondayla ödenen ve ayrıldığın seviyeden sayılan ayrı <a href="/tr/wiki/planets">gezegen</a> yükseltme maliyetiyle karıştırma.)</p>`,
      related: ["suns", "prestige", "black-holes", "cosmetics"],
    },
    {
      page: "clans",
      slug: "clans",
      nav: "Klanlar",
      title: "Klanlar & İttifaklar" + SUFFIX,
      description:
        "Swarm MMO'da bir klan kur ya da bir klana katıl. Klan üyeleri müttefiktir; gezegenlerine saldırmak yerine takviye edersin ve güneşleri galaksi çökertmesine sayılır.",
      heading: "Klanlar",
      body: `
<p>Klan panelinden bir klan kur ya da başka bir oyuncunun davetini kabul et. Klan üyeleri <b>müttefik</b> sayılır, yani gezegenlerine yollanan sürüler saldırmak yerine takviye eder. Davetleri klan lideri yönetir ve üyeleri atabilir.</p>
<p>Bir galaksinin <a href="/tr/wiki/black-holes">kara deliğini</a> çökertmek içindeki <b>her güneşi</b> tutmayı gerektirir ve klan arkadaşlarının tuttuğu güneşler de buna sayılır. Bir klan bir galaksiyi tek oyuncudan çok daha hızlı alabilir; çekişmeli bir galaksiyi başka türlü almak zordur.</p>
<p>Bir çökertmenin verdiği <a href="/tr/wiki/prestige">prestij</a> seviyesi klanın tamamına değil, yalnızca kara deliği çökerten üyeye gider. Klanlar genellikle sırayla ilerler: kara deliği kim tutuyorsa seviyeyi o alır, sonraki galaksiyi bir başkası alır.</p>`,
      related: ["black-holes", "prestige", "strategy", "energy-and-tech", "notifications"],
    },
    {
      page: "strategy",
      slug: "strategy",
      nav: "Strateji & Haritalar",
      title: "Çoklu Seçim & Stratejik Haritalar" + SUFFIX,
      description:
        "Çoklu seçimle çok sayıda gezegeni tek seferde yönet; Swarm MMO'da tehditleri ve boşlukları görmek için stratejik ve lojistik haritaları oku.",
      heading: "Strateji & Haritalar",
      body: `
<h2>Çoklu seçim</h2>
<p>Gezegenlerinden birkaçını aynı anda yönetebilirsin.</p>
<p><b>Seçim kurmak:</b> gezegenlerinden birine tıkla ve eklemek için <b>Seç</b> eylemini kullan, sonra eklemeye devam etmek için başka gezegenlerde tekrarla. Bir kutu da çizebilirsin: sağ alt köşedeki <b>Kutu</b>'yu aç (ya da <b>B</b>'ye bas) ve boş alanda sürükle; bu dokunmatik ekranda da çalışır. Kutu seçimi değiştirir; eklemek için Shift'i basılı tut. Kutu düğmesinin bunun için üçüncü bir durumu var, çünkü dokunmatik ekranda Shift basılı tutulamaz: dokunmak kapalı, değiştir, ekle arasında döner ve <b>ekle</b> durumunda çizdiğin her kutu hâlihazırdaki seçime eklenir. <b>Ctrl ile sürüklemek</b> (ya da Cmd ile) aynı kutuyu modu açmadan çizer ve her zaman ekler.</p>
<p>Üst ortadaki gösterge kaç tanesinin seçili olduğunu gösterir; altındaki <b>Temizle</b> seçimi boşaltır, boş alana tıklamak ya da <b>Escape</b>'e basmak da aynısını yapar. Seçim aktifken bir cismin üzerine gelmek, seçili her kaynaktan ona bir çizgi çizer ve neyin varacağını, ne kadar süreceğini yazar.</p>
<p><b>Seçim üzerinde işlem yapmak:</b> <b>bütün</b> seçili gezegenlerden aynı anda saldırmak için bir düşman ya da sahipsiz gezegene, ya da bir güneşe tıkla. Seçtiğin yüzde her birinden yollanır; onun yerine BOŞLUK tuşunu basılı tutmak bütün grup için <b>saldırı otomasyonu</b> kurar. Göstergenin diğer düğmeleri seçili her gezegen için işler: <b>Yükselt</b> parası yeten her birinin seviyesini artırır, <b>Oto</b> yükseltme otomasyonunu açıp kapatır, <b>OtoYok</b> saldırı otomasyonlarını temizler. Güneşler kendi seçimleriyle aynı şekilde çalışır; gezegenler ve güneşler aynı anda seçilemez. Kadranın <a href="/tr/wiki/attacking">ele geçirme işareti</a> grup için çizilmez: sürüler teker teker varır ve her biri kendi savaşıdır, dolayısıyla hedefi alan tek bir yollama yoktur.</p>
<h2>Yakınlaştırma kademeleri</h2>
<p>Uzaklaştırmak ayrıntıyı üç adımda azaltır. Önce gezegenler ve güneşler kareye döner ve harita düğmeleri belirir. Daha uzakta gezegenler hiç çizilmez; geriye yalnızca güneşler, kara delikler ve göktaşları kalır, her biri birkaç piksellik tutulur, böylece bir galaksi nokta kümesi gibi okunur. En uzakta bir galaksi, kara deliğini kim tutuyorsa onun renginde tek bir dolu disktir, kara delik hâlâ sahipsizse gri, ve başka hiçbir şey çizilmez. Çökertilmiş bir galaksi geriye boş bir ızgara parçası bırakır.</p>
<h2>Haritalar</h2>
<p><b>Stratejik harita:</b> uzaklaştırıldığında cisimleri ilişkiye göre yeniden renklendirir (sen mavi, müttefikler yeşil, düşmanlar kırmızı), saldırı çizgilerini çizer ve saldırı altındaki her gezegeni ya da güneşi yanıp söndürür. Galaksi diskleri de aynı üç rengi alır.</p>
<p><b>Lojistik harita:</b> uzaklaştırıldığında ikmal hatlarını çizer ve otomasyonu eksik gezegenlerini yanıp söndürür, böylece kapsamındaki boşlukları görürsün.</p>
<p>Uzaklaştırılmışken sağ alt köşedeki düğmelerle Varsayılan, Stratejik ve Lojistik haritalar arasında geçiş yap. Üçü de ücretsizdir.</p>`,
      related: ["controls", "automation", "attacking"],
    },
    {
      page: "automation",
      slug: "automation",
      nav: "Otomasyon",
      title: "Otomasyon" + SUFFIX,
      description:
        "Swarm MMO'da saldırıları, güneş takviyelerini ve yükseltmeleri otomatikleştir; sen yokken de imparatorluğun büyümeye ve takviye almaya devam etsin.",
      heading: "Otomasyon",
      body: `
<p><b>Saldırı otomasyonu:</b> gezegenlerinden biri, seçtiğin bir eşiğe her ulaştığında stoğunu bir hedefe yollamayı sürdürür. Bir otomasyon da kendi yaptığın bir yollama gibi dönüşen kadarına kırpılır; son tam dönüşümün üstünde kalan kaynakta kalır ve bir sonraki tetiklemeye sayılır. Aralık hem gezegen hem güneş hedefleri için <b>${b.thresholdMin} ila ${b.thresholdMax} sondadır</b>, çünkü güneşe yollanan sondalar varışta süper sondaya dönüşür. Galaksi sınırını geçen bir aktarım her tetiklemede bedeli öder, dolayısıyla orada taban onunla birlikte yükselir: yarısı sahiplenilmiş bir galaksiye karşı <b>${b.thresholdMinAtAnchor}</b>. Sürüklerken BOŞLUK tuşunu basılı tutarak ya da radyal menüden kur: <b>Oto</b>'yu aç, sonra eşiği seçmek için kadranı sürükle ve bırak. Bir <a href="/tr/wiki/meteorites">göktaşı</a> otomasyon hedefi olamaz: bir saat içinde süresi dolar, o yüzden göktaşında Oto düğmesi soluk görünür.</p>
<p><b>Güneş saldırı otomasyonu:</b> güneşler için aynısı. Kaynak güneş, eline geçen süper sondaları hemen başka bir güneşe iletir; bu, cepheye takviye aktarmak için işe yarar. Başka bir galaksideki bir güneşe yöneltildiğinde sınırdan sağ çıkan en küçük yükü bekler; yarısı sahiplenilmiş bir galaksiye karşı bu <b>10</b>'dur. Bunun yerine bir kara deliğe yöneltilirse seçtiğin bir eşiğe ulaşınca tetiklenir (${b.thresholdMin} ila ${b.thresholdMax} süper sonda, kara delik yarısı sahiplenilmiş bir galaksideyse ${b.thresholdMinAtAnchor} ila ${b.thresholdMax}); bunlar varışta mega sondaya dönüşür. Kimsenin bir gezegen sahiplenmediği bir galaksiye karşı ikisi de kurulamaz.</p>
<p><b>Yükseltme otomasyonu:</b> bir gezegen yeterli sondası olur olmaz kendini yükseltir, böylece sen yokken de imparatorluğun büyümeye devam eder. Hiçbir zaman yükseltilemeyen bir <a href="/tr/wiki/meteorites">göktaşında</a> ayarlanamaz.</p>
<p><b>Eylem patlamaları kısıtlanır.</b> Sunucu, bir hesabın kısa aralıkla kaç eylem gönderebileceğini sınırlar. Bir grubu seçip üzerinde işlem yapmak tek bir eylem sayılır, gövde başına bir değil; yüz gezegeni kapsayan bir kutu seçimi tek tıklama kadar tutar. Normal oynayış sınıra hiç ulaşmaz, betikle üretilen trafik ulaşır. Sınırı aşarsan eylemler birkaç saniye reddedilir, tekrar tekrar aşarsan bekleme her seferinde uzar. Geri sayım haritanın altında görünür. Yukarıdaki otomasyonlar bundan etkilenmez: sunucuda çalışırlar ve sana hiçbir şeye mal olmazlar.</p>`,
      related: ["planets", "strategy", "controls", "meteorites"],
    },
    {
      page: "controls",
      slug: "controls",
      nav: "Kontroller",
      title: "Kontroller & Klavye Kısayolları" + SUFFIX,
      description:
        "Swarm MMO kontrollerinin tam listesi: fare hareketleri, hızlı yollama tuşları, kutu seçimi, otomasyon kısayolları, dokunma hareketleri, kamera kaydırma ve yakınlaştırma.",
      heading: "Kontroller & Kısayollar",
      body: `
<table>
<thead><tr><th>Girdi</th><th>Eylem</th></tr></thead>
<tbody>
<tr><td>Gezegeni sürükle</td><td>Sürü fırlat</td></tr>
<tr><td>Yollama kadranı</td><td>%25, %50, %75, %100'de ve tek gezegenden <a href="/tr/wiki/attacking">hedefi alan</a> yollamada kilitlenir</td></tr>
<tr><td>Gezegeni güneşe sürükle</td><td>Güneşe saldır (100 sonda = 1 süper sonda)</td></tr>
<tr><td>1-9 basılı + sürükle</td><td>%10-%90 hızlı yollama</td></tr>
<tr><td>0 basılı + sürükle</td><td>%100 hızlı yollama</td></tr>
<tr><td>BOŞLUK basılı + sürükle</td><td>Saldırı otomasyonu kur</td></tr>
<tr><td>Kendi gezegenine tıkla</td><td>Gezegen menüsü (yükselt / oto / seç)</td></tr>
<tr><td>Menüden Seç</td><td>Gezegeni ya da güneşi seçime ekle</td></tr>
<tr><td>Kutu düğmesi ya da B</td><td>Kutu seçim modu: seçmek için boş alanda sürükle. B modu açıp kapatır; düğme kapalı, değiştir, ekle arasında döner</td></tr>
<tr><td>Shift + kutu sürükle</td><td>Kutuyu seçimin yerine koymak yerine ona ekle</td></tr>
<tr><td>Ctrl / Cmd + sürükle</td><td>Modu açmadan gezegenlerini kutuyla seç</td></tr>
<tr><td>Güneşi sürükle</td><td>Güneş sürüsü fırlat</td></tr>
<tr><td>Güneşi kara deliğe sürükle</td><td>Kara deliğe saldır (${b.megaProbeCost} süper sonda = 1 mega sonda)</td></tr>
<tr><td>Kendi güneşine tıkla</td><td>Güneş menüsü (seç)</td></tr>
<tr><td>Kendi kara deliğine tıkla</td><td>Kara delik menüsü (galaksideki her güneş sende ya da bir müttefikteyken ${b.collapseThreshold} mega sondada çökert)</td></tr>
<tr><td>Escape</td><td>Açık menüyü kapat; tekrar basınca seçimi temizle</td></tr>
<tr><td>WASD / Yön tuşları</td><td>Kamerayı kaydır</td></tr>
<tr><td>Kaydırma / + / -</td><td>Yakınlaştır / uzaklaştır</td></tr>
<tr><td>Boş alanı sürükle</td><td>Kamerayı kaydır</td></tr>
<tr><td>Ekranın kenarı</td><td>Sürü sürüklerken kaydır</td></tr>
</tbody>
</table>

<h2>Dokunma</h2>
<p>Her eylem parmakla yapılabilir. Değiştirici tuşlar yapılamaz, bu yüzden masaüstünde bir tuşun
yaptığını telefonda yollama kadranı yapar: gezegeninden hedefe sürükle ve değiştirici olmadan
bırak; kadran yüzde yayıyla, hedefi tam ele geçiren yollamada bir <b>ele geçirir</b> işaretiyle
ve sürüklemeyi otomasyona çeviren bir <b>Oto</b> düğmesiyle açılır.</p>
<table>
<thead><tr><th>Hareket</th><th>Eylem</th></tr></thead>
<tbody>
<tr><td>Bir gövdeye dokun</td><td>Menüsü, ya da seçimin varsa grup yollamasının hedefi</td></tr>
<tr><td>Kendi gezegeninden sürükle</td><td>Sürü fırlat; hedefte bırakmak kadranı açar</td></tr>
<tr><td>Boş alanı sürükle</td><td>Kamerayı kaydır</td></tr>
<tr><td>İki parmakla sıkıştır</td><td>Yakınlaştırma, parmakların arasına sabitli</td></tr>
<tr><td><b>Ele geçirir</b> işareti</td><td>Hedefi almaya tam yetecek kadar yolla (C basılı tutmanın yaptığı)</td></tr>
<tr><td><b>Oto</b> düğmesi</td><td>Saldırı otomasyonu kur, sonra eşik için kadranı sürükle (BOŞLUK basılı tutmanın yaptığı)</td></tr>
<tr><td>Kutu düğmesi</td><td>Dokunarak kapalı, değiştir, ekle arasında dön. <b>Ekle</b> klavyede Shift'in işidir: her kutu seçimi değiştirmek yerine ona ekler</td></tr>
<tr><td>Daha düğmesi</td><td>Dar ekranda çubuktan çıkan yardım, sıralama, klan, teknoloji ve görünümler</td></tr>
</tbody>
</table>`,
      related: ["strategy", "automation", "getting-started", "notifications"],
    },
    {
      page: "notifications",
      slug: "notifications",
      nav: "Kayıtlar ve bildirimler",
      title: "Kayıtlar ve bildirimler" + SUFFIX,
      description:
        "Swarm MMO'nun kayıt paneli gezegenlerinde, güneşlerinde ve kara deliklerinde olanları tutar. Abonelikleri grupla, istemediğini sustur, anlık bildirimleri aç.",
      heading: "Kayıtlar ve bildirimler",
      lead: "Kayıt paneli sendeki gök cisimlerinde olanları tutar, ve bunların hangisinden haberdar olacağını.",
      body: `
<p>Üst çubuktaki zil simgesi <b>Kayıtlar</b> panelini açar. Sendeki cisimlerde olanları en yeniden başlayarak listeler ve içinde okumadığın bir şey oldukça bir nokta taşır. Sunucu son <b>${b.logsKept}</b> girdini tutar, üstündeki en eskileri siler.</p>
<p>Bir girdiye tıklamak kamerayı konusu olan cisme çevirir. Klan girdileri ile Komuta Merkezi özetleri konum taşımaz, onlara tıklamak bir şey yapmaz.</p>
<h2>Abonelikler</h2>
<p>Panelin üstündeki <b>Abonelikler</b> bölümü hangi olayların tutulacağını seçer. Beş grup içerir:</p>
<ul>
<li><b>Gezegenler:</b> saldırı, fetih, kayıp, takviye ve seninkilerden birine yönelen bir fırlatma.</li>
<li><b>Güneşler:</b> <a href="/tr/wiki/suns">güneşler</a> için aynı beşi.</li>
<li><b>Kara delikler:</b> <a href="/tr/wiki/black-holes">kara delikler</a> için aynı beşi, gezegen ve güneşlerden ayrı, çünkü birini kaybetmek galaksiyi kaybettirir.</li>
<li><b>Klan:</b> davetler, katılma ve çıkarılma (bkz. <a href="/tr/wiki/clans">Klanlar</a>).</li>
<li><b>Diğer:</b> ödeme yapan bir <a href="/tr/wiki/meteorites">göktaşı</a>, ödeme yapan bir davet ve her <a href="/tr/wiki/command-center">Komuta Merkezi</a> turu için bir satır.</li>
</ul>
<p>Her grubun içindekilerin tümünü birden susturan ya da geri getiren bir anahtarı, ve girdilerinden kaçının açık olduğunu gösteren bir sayısı var. Girdileri tek tek ayarlamak için grubu aç.</p>
<p>Susturmak sunucunun olayı hiç kaydetmemesini sağlar: panele hiç ulaşmaz ve hiç bildirim göndermez. Zaten kayıtlı girdiler tür susturulduğu sürece gizlenir, tekrar açtığında geri gelir. Arada olanlar gitmiştir.</p>
<h2>Anlık bildirimler</h2>
<p>Aboneliklerin altında, destekleyen tarayıcılarda bir <b>anlık bildirim</b> anahtarı var. Açıkken kaydedilen her olay o cihaza panelin gösterdiği başlık ve metinle bildirim olarak da gelir. Cihaz başınadır: telefonunda açmak masaüstünü olduğu gibi bırakır. Susturulmuş bir tür hiçbir şey göndermez, abonelik listesi aynı zamanda bildirim listesidir.</p>`,
      related: ["controls", "attacking", "black-holes", "clans"],
    },
    {
      page: "cosmetics",
      slug: "cosmetics",
      nav: "Krediler & Kozmetikler",
      title: "Krediler & Kozmetikler" + SUFFIX,
      description:
        "Krediler Swarm MMO'nun kaplamalar ve renkler için isteğe bağlı parasıdır. Satın al, göktaşlarından, görevlerden ve çökertmelerden kazan ya da oyuncu davet ederek elde et.",
      heading: "Krediler & Kozmetikler",
      body: `
<p><b>Krediler</b> Kişiselleştir panelinden (palet simgesi) satın alınır, bir <a href="/tr/wiki/meteorites">göktaşını</a> bir saati boyunca tutarak kazanılır, üç <a href="/tr/wiki/getting-started">görevin</a> her birinden bir kez ${b.questReward} kredi olarak kazanılır, başka oyuncular davet ederek elde edilir (aşağıya bak) ya da bir <a href="/tr/wiki/black-holes">kara delik</a> çökertilerek kazanılır; çökertme ${b.collapseReward} öder. Krediler kozmetikleri ve halihazırda sahip olduğun bir imparatorluğu yönetme araçlarını alır. Asla sonda, üretim ya da savaş gücü vermez. Harcayabileceğin yerler:</p>
<ul>
<li><b>Kaplamalar:</b> gezegenlerin, güneşlerin ve sürülerin için herkesin görebildiği hareketli kaplamalar. Satın almadan önce canlı önizle, sonra kuşan.</li>
<li><b>Renk:</b> imparatorluğunu yeniden renklendir (değişiklik başına 50 kredi).</li>
<li><b>Yükseltmeleri sıfırla:</b> Teknoloji panelinden, teknoloji yükseltmelerine harcanan bütün enerjiyi iade al ve hepsini 0. seviyeye döndür (500 kredi).</li>
<li><b><a href="/tr/wiki/command-center">Komuta Merkezi:</a></b> gezegenleri, güneşleri ve kara delikleri koşula göre seç ve hepsine tek bir eylem uygula (${b.commandCentreDays} gün için ${b.commandCentreCredits} kredi).</li>
</ul>
<h2>Davet bağlantıları</h2>
<p>Kişiselleştir panelinde ayrıca davet bağlantın durur: <code>swarm-mmo.com/?ref=KOD</code>. Biri senin bağlantınla yeni bir hesap açıp <b>${b.referralQualifyEnergy} toplam enerjiye</b> ulaştığında <b>${b.referralReward} kredi</b> alırsın. Kaç davet için ödeme alabileceğinin bir sınırı yoktur.</p>
<p>Enerji sahip olunan güneşlerden güneş başına dakikada 1 gelir, yani ${b.referralQualifyEnergy} toplam enerji bir tanesini yaklaşık 17 saat tutmaya denk düşer. Ödül, oyuncu kaydolduktan çok sonra ve ancak kalırsa gelir. Kaç kişiyi davet ettiğini ve kaçının ödeme yaptığını aynı panelde görebilirsin.</p>
<p>Bağlantı doğrulanmamış hesapla da çalışır, ödül de öyle: krediler her hâlükârda bakiyene düşer. Harcamak için, her kaynaktan gelen kredide olduğu gibi doğrulanmış bir e-posta gerekir.</p>`,
      related: ["meteorites", "energy-and-tech", "getting-started", "command-center"],
    },
    {
      page: "command-center",
      slug: "command-center",
      nav: "Komuta Merkezi",
      title: "Komuta Merkezi" + SUFFIX,
      description:
        "Komuta Merkezi, gezegenleri, güneşleri ve kara delikleri koşula göre seçip her eşleşmeye tek bir eylem uygulayan, kiralanan bir Swarm MMO panelidir.",
      heading: "Komuta Merkezi",
      lead: "Tek tek tıklanamayacak kadar büyük bir imparatorluk için sorgu kurucusu. Bir özne seç, filtreleri üst üste koy, tek bir eylem seç, her eşleşmeye uygula.",
      body: `
<p>Komuta Merkezi <b>${b.commandCentreDays} gün için ${b.commandCentreCredits} kredi</b> tutar ve doğrulanmış bir hesap ister. Üst çubuktaki sürgü simgesinden aç. Süresi dolmadan yenilemek, dönemi baştan başlatmak yerine kalana 30 gün ekler. Onun üzerinden kurduğun otomasyon abonelik bittikten sonra da çalışmayı sürdürür; yalnızca panel kilitlenir.</p>
<p>Panel kira olmadan da açılır. Özneler, filtreler, eylemler ve eşleşme sayıları çalışır, yani bir şey ödemeden bir sorgu kurup ne yapacağını okuyabilirsin. Kiranın açtığı kısım Uygula'dır.</p>

<h2>Seçim</h2>
<p>Bir seferde tek özne: <b>gezegenler</b>, <b>güneşler</b> ya da <b>kara delikler</b>. Gezegenler ve güneşler senin sahip olduklarını kapsar. Kara delikler, sahipsiz ve düşman olanlar dâhil dünyadaki her kara deliği kapsar, yani panel aynı zamanda onları bulmaya yarar. Özneyi değiştirmek, yenisine uymayan filtre ya da eylemi düşürür.</p>

<h2>Filtre</h2>
<p>Filtreler VE ile birleşir. Hepsi şunlardır:</p>
<ul>
<li><b>Bütün özneler:</b> bir sayının üstünde ya da altında sonda; belirli bir galakside; bir noktaya belirli bir uzaklıkta.</li>
<li><b>Gezegenler:</b> seviyesi bir sayının üstünde, altında ya da tam olarak o; en yüksek seviyede (${b.maxPlanetLevel}); en yüksek seviyenin altında; yükseltmesini karşılayabiliyor (100 &times; seviye&sup2; sonda, ve asla bir <a href="/tr/wiki/meteorites">göktaşı</a> değil); otomatik yükseltmesi var ya da yok; sonda otomasyonu var ya da yok; boşta, yani ikisi de yok; dost bir güneşin yarıçapının içinde ya da dışında (${b.sunRadius} ızgara birimi); saldırı altında.</li>
<li><b>Gezegenler ve güneşler:</b> otomasyon aynı kademeyi ya da bir üst kademeyi hedefliyor; eşiği bir sayının üstünde ya da altında. Bu üçü yanlarında "otomasyonu var" filtresini ister.</li>
<li><b>Güneşler:</b> süper sonda otomasyonu var ya da yok; güneşin yarıçapı içinde N'den fazla gezegenin var.</li>
<li><b>Kara delikler:</b> senin, sahipsiz ya da başkasının elinde; çökertmeye hazır; güneş denetimin bir yüzdenin üstünde ya da ona eşit.</li>
</ul>
<p>Galaksi ve uzaklık filtreleri bir sayı değil bir yer belirtir, o yüzden klavye yerine bir düğme doldurur. <b>Harita seçimi</b> haritada seçili olan tek gezegeni ya da güneşi okur. İkinci düğme görüntüyü okur: <b>Görüntü merkezi</b> uzaklık filtresinin merkezini ekranın ortasına koyar, <b>Görüntüdeki galaksi</b> ise merkezi ona en yakın galaksiyi alır. Bu filtrelerden birini eklemek, seçim varsa onu, yoksa görüntüyü kullanarak doldurur. Uzaklık ızgara birimindedir; bir güneşin ${b.sunRadius} yarıçapı da aynı birimle ölçülür.</p>
<p>Panel, hiçbir cismin karşılayamayacağı bileşimleri reddeder; "otomatik yükseltmesi var" ile "otomatik yükseltmesi yok" ya da "sonda &gt; 900" ile "sonda &lt; 400" gibi bir aralık buna örnektir.</p>

<h2>Eylem</h2>
<p>Çalıştırma başına tek eylem.</p>
<ul>
<li><b>Gezegenler:</b> otomatik yükseltmeyi aç ya da kapat; bir seviye yükselt; parası yettiği kadar yükselt; sonda otomasyonunu kaldır; ${b.thresholdMin} ila ${b.thresholdMax} eşiğiyle en yakın dost güneşe otomatikleştir; haritada seçilmiş bir hedefe otomatikleştir; sondaların bir yüzdesini en yakın dost güneşe yolla; bir yüzdesini seçilmiş bir hedefe yolla; bir yüzdesini en yakın sahipsiz gezegene yolla; bir yüzdesini en yakın sahipsiz güneşe yolla.</li>
<li><b>Güneşler:</b> ${b.thresholdMin} ila ${b.thresholdMax} eşiğiyle galaksinin kara deliğine otomatikleştir; seçilmiş bir güneşe otomatikleştir; süper sonda otomasyonunu kaldır; garnizonun bir yüzdesini galaksinin kara deliğine yolla; bir yüzdesini seçilmiş bir güneşe yolla; bir yüzdesini en yakın sahipsiz güneşe yolla.</li>
<li><b>Her özne:</b> eşleşmeleri haritada seç; bu onları olağan seçim araç çubuğuna devreder.</li>
</ul>
<p>Kara deliklerin toplu eylemi yoktur. Bir galaksiyi çökertmek o galaksiye yapılan tek ve bilinçli bir tıklama olarak kalır.</p>
<p>İki "seçilmiş hedef" eylemi, haritada seçili olan tek gezegeni ya da güneşi alır. Cisim başına eylemler her cisim için hedefi ayrı çözer: her gezegen kendi en yakın dost güneşini ya da kendi en yakın sahipsiz komşusunu bulur, her güneş de kendi galaksisinin kara deliğini besler.</p>
<p>Yayılmayı sağlayan üç eylem, sahipsiz hedefe yollayanlardır. Her cisim kendi galaksisinde kimsenin sahip olmadığı en yakın gezegeni ya da güneşi arar ve ona ateş eder. Paneldeki en pahalı CPU maliyeti bunlarındır.</p>

<h2>CPU</h2>
<p>Bir komutu uygulamak CPU harcar. Havuz <b>${b.cpuMax}</b> tutar ve <b>dakikada ${b.cpuRegenPerMin}</b> dolar, yani boş bir havuz ${b.cpuFullMinutes} dakikada yine dolar. Uygula'nın üzerindeki çubuk ne kaldığını ve önündeki komutun ne tutacağını gösterir.</p>
<p>Fiyat, eylemin gerçekten değiştirdiği cisim başınadır ve her eylemin kendi tarifesi vardır:</p>
<ul>
<li><b>${b.cpuCostFlag} CPU:</b> otomatik yükseltmeyi açmak ya da kapatmak, bir otomasyonu kaldırmak, bir seviye yükseltmek.</li>
<li><b>${b.cpuCostRelay} CPU:</b> parası yettiği kadar yükseltmek ve herhangi bir otomasyonu kurmak.</li>
<li><b>${b.cpuCostSend} CPU:</b> dost bir güneşe, seçilmiş bir hedefe ya da bir kara deliğe sonda veya süper sonda yollamak.</li>
<li><b>${b.cpuCostNeutralPlanet} CPU:</b> en yakın sahipsiz gezegene yollamak. Dolu bir havuz bunlardan ${b.cpuNeutralPlanetsPerPool} tane alır.</li>
<li><b>${b.cpuCostNeutralSun} CPU:</b> bir gezegenden ya da bir güneşten, en yakın sahipsiz güneşe yollamak.</li>
</ul>
<p>Eylemin dokunmadığı cisimler bir şey tutmaz, yani bir imparatorlukta "otomatik yükseltmeyi aç"ı ikinci kez çalıştırmak bedavadır. Komutun tamamı havuza sığmıyorsa Uygula reddedilir: ya hepsini çalıştırır ya hiçbirini, ve panel ne kadar eksik olduğunu ve ne kadar beklemek gerektiğini yazar. Dolu bir havuzdan büyük bir komutu bunun yerine bir filtreyle daraltmak gerekir.</p>

<h2>Uygulamadan önceki sayılar</h2>
<p>Alt bilgi <b>eşleşen</b>, <b>değişecek</b> ve <b>atlanan</b> yazar. Eşleşen, filtrelerden geçen cisim sayısıdır. Değişecek, eylemin hiçbir şey yapmayacağı olanları dışarıda bırakır; zaten otomatik yükseltmesi olan bir gezegene onu kurmak ya da bir göktaşına herhangi bir yükseltme eylemi uygulamak gibi. Atlanan, yükü dönüşüm tabanının altına düşecek yollamaları sayar: sondalar bir güneşte 100:1 oranıyla süper sondaya, süper sondalar bir kara delikte 100:1 oranıyla mega sondaya dönüşür, yani tam bir birimin altındaki her şey hiç olarak varır. Başka bir galakside seçtiğin bir hedef bu tabanların hepsini o galaksinin sınır bedeli kadar yükseltir ve yüksek rakama yetişemeyen cisimler de atlanır. Kimsenin bir gezegen almadığı bir galakside hedef seçersen her cisim atlanır, çünkü o sınırı hiçbir şey geçmez. Taban gezegen başına hesaplanır, dolayısıyla dost bir güneşin yarıçapı içinden fırlatan bir gezegen, elle fırlatmada alacağı <a href="/tr/wiki/energy-and-tech">Dönüşüm</a> indiriminin aynısını alır. Hiçbir şey değişmeyecekse Uygula devre dışıdır.</p>

<h2>Büyük imparatorluklar</h2>
<p>Bir komut en fazla 200 değişiklikten oluşan dilimler hâlinde çalışır ve cisimlerinin sonuna varana kadar kendiliğinden sürer. Filtreler her dilimde canlı sonda sayılarına göre yeniden denetlenir, yani ortada sondalarını harcayan bir gezegen o andaki hâline göre işlenir. Çalıştırma bittiğinde kaydına tek bir satır düşer.</p>
<p>Uygula'ya basmak, komut sonrasında kaç cisme dokunursa dokunsun, <a href="/tr/wiki/automation">otomasyon</a> sayfasında anlatılan patlama kısıtına karşı tek bir eylem sayılır ve başlamış bir çalıştırma bu yüzden asla yarıda kesilmez.</p>`,
      related: ["automation", "planets", "suns", "cosmetics"],
    },
  ];
}
