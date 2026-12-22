# Yılan Arenası

[English](README.en.md) · Oyuncu tanıtımı: [ABOUT.tr.md](ABOUT.tr.md) · [ABOUT.en.md](ABOUT.en.md)

![Yılan Arenası](game/assets/cover.webp)

[game.cayadev.com](https://game.cayadev.com) için gerçek zamanlı çok oyunculu yılan oyunu. Türkçe ve İngilizce. Tek bağımlılığı yok: düz HTML, CSS ve JavaScript modülleri, tuval (canvas) çizimi ve WebAudio sesleri.

## Kipler

- **Klasik:** 15 seviye. Hedef kadar yem ye, çıkış kapısı açılsın, kapıya gir. Duvarlar, sütunlar, açık kenarlar ve köşeler arası geçitler. Üç can; can kaybetmeden geçilen seviye üç yıldız alır.
- **Arena:** 1–7 bota karşı (kolay, orta, zor) ya da aynı cihazda iki kişi. Herkes tek ya da takım, altı harita, 2/3/5 dakika.
- **Çevrim içi:** 8 kişiye kadar oda (sitenin lobisiyle: açık oda, kodla özel oda, hızlı eşleşme, izleyici, sohbet). Tur ortasında katılma; host ayrılırsa oyun kaldığı yerden sürer.
- **Günün meydan okuması:** Her gün herkes için aynı harita ve kural (altın yağmuru, hızlı gün, güç günü, kapı günü, dar alan). İki dakika, tek can, günlük seri.
- **Sonsuz:** Kenarlar açık, her beş yemde hızlanır.

## Kurallar

- Duvara, başka bir yılana ya da kendi gövdene çarpan ölür. Başı senin gövdene çarpan yılanın leş puanı (100 + boyunun 4 katı) senin.
- Kafa kafaya gelince uzun olan kazanır; eşitse ikisi de ölür. Başlar yer değiştirirse de böyle.
- Ölen yılan yeme dönüşür. Arenada üç saniye sonra iki saniyelik korumayla yeniden doğulur.
- Koşmak (basılı tut) 1,7 kat hızlandırır ama her 0,4 saniyede bir halka döker.
- Takım kipinde takım arkadaşları birbirinin içinden geçer; tur sonunda takım puanları toplanır.
- **Güçlendiriciler:** Hız (6 sn), Kalkan (bir çarpışmayı atlatır, duvardan sektirir), Hayalet (5 sn yılanların içinden geçer), Mıknatıs (8 sn yakın yemleri çeker), Çift puan (10 sn).
- Altın yem 50 puan ve üç halka verir, kısa sürede kaybolur.

## Denetim

| | 1. oyuncu | 2. oyuncu (aynı cihaz) |
|---|---|---|
| Yön | Oklar (tek kişide WASD da) | WASD |
| Koşu | Boşluk, Shift, Enter (iki kişide Enter ya da sağ Shift) | Boşluk ya da sol Shift |
| Duraklat | Esc, P | |

Oyun kolu: yön tuşları ya da sol çubuk, koşmak için A / RT, duraklatmak için Start. Telefon: ekranı kaydır; ayarlardan ekran yön tuşları açılır, arenada koşu düğmesi çıkar.

## Kostümler ve başarımlar

15 kostüm (pul, düz, benekli, kuşaklı, çizgili, yıldızlı, ışıltılı, gökkuşağı desenleri). Sekizi başarımla açılır: Neon (arena birincisi), Zebra (klasik 5. seviye), Kaplan (50 leş), Galaksi (3 günlük seri), Gökkuşağı (100 boy), Buz (beş gücü de kullan), Lav (10 altın yem), Altın taç (15 seviyenin hepsi). 18 başarım, 5 skor tablosu (klasik, sonsuz, arena, en uzun, günlük seri). Profil, girişli oyuncuda bulut kaydına yazılır.

## Çok oyunculu yapı

Sitenin oda sunucusu yalnız mesaj taşır; oyun mantığı odadaki host'ta çalışır (`game/js/net.js`):

- Host simülasyonu saniyede 20 tik çalıştırır ve diğerlerine saniyede 10 tam anlık görüntü yollar (gövdeler sıkıştırılmış: baş + yön koşuları, 8 yılanla ~2 KB).
- Oyuncular yalnız yön ve koşu isteğini host'a yollar. İstemciler son görüntüyü aradeğerleyerek çizer.
- Host her saniye durumu oda durumuna (`arena`) yazar. Host ayrılırsa SDK host'luğu sıradakine verir; yeni host bu kayıttan aynı rastgele sayı durumuyla sürdürür.
- Lobi oda kipini (herkes tek / takım) seçtiyse takım ayarı ona kilitlenir.

## Geliştirme

```bash
node tools/serve.js          # http://localhost:8080/game/
npm test                     # bütün testler
node tools/validate.js       # cayagame.json denetimi
python3 tools/make-images.py # simge, kapak, avatar ve başarım rozetleri (Pillow)
```

Site dışında açılınca SDK tek başına kipe geçer: misafir oyuncu, yerel kayıt, aynı tarayıcının sekmeleri arasında deneme odası. `?sdk=offline` ile SDK'sız yedek kip denenir (çevrim içi kapalı).

Testler (`node --test`): simülasyon kuralları (çarpışma, kafa kafaya, takım, güçler, klasik çıkış, anlık görüntüden aynen sürme), 15 seviyenin ve bir yıllık günlük haritanın ulaşılabilirliği, profil ve başarımlar, gerçek CaYaGame SDK'sıyla üç oyunculu oda (geç katılma, host devri, tur sonu, yeni tur), küçük bir DOM'da arayüz turu ve `cayagame.json`. SDK ve site denetleyicisi için bu deponun yanında `GameCaYaDev-System` klonu (ya da `CAYAGAME_SDK`, `GAMECAYADEV_DIR` ortam değişkenleri) gerekir; yoksa ilgili testler atlanır.

### Dosyalar

```
cayagame.json          site tanım dosyası (kök: game/)
about/                 oyun sayfası açıklaması (tr, en)
game/index.html        ekranlar
game/css/style.css
game/js/engine/        rng, maps (seviyeler, arena, günlük), sim (kurallar), ai (botlar)
game/js/net.js         çevrim içi oda (host yetkili)
game/js/render.js      tuval çizimi, parçacıklar, kamera
game/js/main.js        ekranlar, oyun döngüsü, profil, skor
game/locales/          tr.json, en.json
tools/                 serve, validate, make-images
test/
```

## Lisans

MIT, bkz. [LICENSE](LICENSE). Yazı tipi Geist (Vercel), SIL Open Font License 1.1 ([game/assets/fonts/OFL-Geist.txt](game/assets/fonts/OFL-Geist.txt)). Bütün görseller ve sesler kodla üretilir.
