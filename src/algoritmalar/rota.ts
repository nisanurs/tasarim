import { Koordinat } from './konumlandirma';

export interface GrafDugumu {
    id: string;        // Örn: "D1", "D2", "KAPI_B4"
    x: number;         // Koridordaki x koordinatı (metre)
    y: number;         // Koridordaki y koordinatı (metre)
    ad?: string;       // İsteğe bağlı etiket (Örn: "B4 Biniş Kapısı")
}

export interface GrafKenari {
    kaynak: string;    // Başlangıç düğüm id'si (Örn: "D1")
    hedef: string;     // Bitiş düğüm id'si (Örn: "D2")
    mesafe: number;    // İki düğüm arası yürüme mesafesi (metre)
}

export interface RotaSonucu {
    yol: string[];         // İzlenecek düğüm ID'leri: ["D1", "D2", "D5", "KAPI_B4"]
    toplamMesafe: number;  // Toplam yürüme mesafesi (metre)
}

// 1. Kullanıcının anlık (x, y) konumunu en yakın koridor düğümüne eşler (Snap-to-Graph) öklid hesaplar
export function enYakinDugumuBul(
    kullaniciKonumu: Koordinat,
    dugumler: GrafDugumu[]
): GrafDugumu {
    let enYakinDugum = dugumler[0];
    let enKucukMesafe = Math.sqrt(
        (dugumler[0].x - kullaniciKonumu.x) ** 2 +
        (dugumler[0].y - kullaniciKonumu.y) ** 2
    );

    for (let i = 1; i < dugumler.length; i++) {
        const yeniOlcum = Math.sqrt(
            (dugumler[i].x - kullaniciKonumu.x) ** 2 +
            (dugumler[i].y - kullaniciKonumu.y) ** 2
        );

        if (yeniOlcum < enKucukMesafe) {
            enKucukMesafe = yeniOlcum;
            enYakinDugum = dugumler[i];
        }
    }

    return enYakinDugum;
}

/* 2. Dijkstra algoritması ile başlangıç düğümünden hedef kapıya en kısa rotayı bulur

1. ADIM (Masaya Kağıtları Açma): Tüm durakların mesafesini Infinity (sonsuz), nereden gelindiğini null yapar; sadece başlangıç durağımızı 0 metre ilan eder ve tüm durakları ziyaretEdilmeyenler listesine yazar.

2. ADIM(En Yakın Durağa Adım Atma): Henüz gezilmemiş duraklar arasından mesafesi en küçük olanı (enKucukId) seçer. Hedefe vardıysak oyunu bitirir (break); varmadıysak bu durağı "gezildi" sayıp listeden siler (.splice).

3. ADIM (Sokakları Kontrol Edip Kağıtları Güncelleme): Şu an ayağımızın bastığı duraktan çıkan tüm sokaklara bakar. Eğer o sokaktan karşı komşuya geçmek, komşunun mesafe kağıdındaki eski rekorunu kırıyorsa (yeniMesafe < mesafeler[komsuId]), yeni kısa mesafeyi ve ekmek kırıntısını (oncekiDugum) kağıda yazar.

4. ADIM(Geriye Doğru İz Sürme): Hedefe ulaştığında oncekiDugum kağıdından geriye doğru dura dura başlangıca kadar yürür, her durağı .unshift ile listenin en önüne ekleyerek düz sıraya (["D1", "D2", "D3"]) sokar ve toplam metreyle birlikte teslim eder.*/

export function dijkstraRotaBul(
    baslangicId: string,
    hedefId: string,
    dugumler: GrafDugumu[],
    kenarlar: GrafKenari[]
): RotaSonucu {
    const mesafeler: Record<string, number> = {};
    const oncekiDugum: Record<string, string | null> = {};
    const ziyaretEdilmeyenler: string[] = [];

    for (const dugum of dugumler) {
        mesafeler[dugum.id] = Infinity;
        oncekiDugum[dugum.id] = null;
        ziyaretEdilmeyenler.push(dugum.id);
    }
    mesafeler[baslangicId] = 0;

    while (ziyaretEdilmeyenler.length > 0) {
        let enKucukId = ziyaretEdilmeyenler[0];
        for (const dugumId of ziyaretEdilmeyenler) {
            if (mesafeler[dugumId] < mesafeler[enKucukId]) {
                enKucukId = dugumId;
            }
        }

        // Hedefe ulaştıysak veya gidilebilecek yol kalmadıysa döngüyü bitir
        if (enKucukId === hedefId || mesafeler[enKucukId] === Infinity) {
            break;
        }


        /*
                enKucukId-> Şu an ayağımın bastığı durak (Örn: "D2").
                komsuId -> Karşıdaki durak (Örn: "D3")
                kenar.mesafe -> Bu iki durak arasındaki sokağın boyu (Örn: 4 metre).
                mesafeler[...] -> 1. Kağıt (Mesafe Kağıdı): Evden (D1) o durağa kadar toplam kaç metre yürüdüğümüzü tutar.
                oncekiDugum[...] -> 2. Kağıt (Nereden Geldim Kağıdı): O durağa hangi duraktan atlayarak geldiğimizi tutar.
        */
        const indeks = ziyaretEdilmeyenler.indexOf(enKucukId);
        ziyaretEdilmeyenler.splice(indeks, 1);

        // 3. Adım: Komşuları güncelle (Gevşetme)
        for (const kenar of kenarlar) {
            let komsuId = "";

            if (kenar.kaynak === enKucukId) {
                komsuId = kenar.hedef;
                //Okunuşu: "Elimdeki sokağın başlangıcı benim durduğum yer ("D2") ise, karşıdaki komşu durak (komsuId) bu sokağın bitişidir ("D3")."
            } else if (kenar.hedef === enKucukId) {
                komsuId = kenar.kaynak;
            } else {
                continue;
            }

            if (ziyaretEdilmeyenler.includes(komsuId)) {
                const yeniMesafe = mesafeler[enKucukId] + kenar.mesafe;
                if (yeniMesafe < mesafeler[komsuId]) {
                    mesafeler[komsuId] = yeniMesafe;
                    oncekiDugum[komsuId] = enKucukId;
                }
            }
        }
    }

    // 4. Adım: Hedeften geriye doğru iz sürerek rotayı oluştur
    const yol: string[] = [];
    let adim: string | null = hedefId;

    while (adim !== null) {
        yol.unshift(adim);
        adim = oncekiDugum[adim];
    }

    return {
        yol: yol,
        toplamMesafe: mesafeler[hedefId]
    };
}


/*
 * DOSYA ÖZETİ: rota.ts (Graf Eşleme ve Dinamik En Kısa Yol Planlayıcı)
 * --------------------------------------------------------------------
 * 1. Amaç: Tahmin edilen kullanıcı konumunu 24 düğümlü koridor haritasına eşler ve hedef
 *    biniş kapısına giden en kısa yürüme rotasını hesaplar.
 
 * 2. Harita Eşleme (enYakinDugumuBul): WKNN'den gelen (x, y) noktasını Öklid mesafesiyle
 *    en yakın koridor düğümüne yapıştırarak (Snap-to-Graph) duvar içi sapmaları önler.
 
 * 3. En Kısa Yol (dijkstraRotaBul): Başlangıç düğümünden hedef kapıya kadar tüm kenarları
 *    tarayarak toplam yürüme mesafesi en az olan düğüm dizisini ve metre bilgisini üretir.
 
 * 4. Dinamik Yeniden Hesaplama: Sistem her saniye güncellendiği için kullanıcı yanlış koridora
 *    saparsa veya uçuş kapısı değişirse yeni başlangıç düğümünden anında güncel rota çizilir.
 
 * 5. Veri Akışı: Üretilen düğüm listesi ve kalan mesafe bilgisi doğrudan mobil arayüzdeki
 *    harita çizimine ve sesli/yazılı yönlendirme talimatlarına gönderilir.
 */