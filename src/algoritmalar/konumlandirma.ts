export interface Koordinat {
    x: number;
    y: number;
}

export interface ReferansNoktasi {
    id: string;
    x: number;
    y: number;
    rssiVektoru: number[];   // 8 beacon'ın ortalama RSSI dizisi: [-65, -70, ...]
}

// 1. Ana Yöntem: Ağırlıklı K-En Yakın Komşu (WKNN Fingerprinting)
export function wknnKonumBul(
    anlikRssi: number[],
    radyoHaritasi: ReferansNoktasi[],
    k: number = 4
): Koordinat {
    const mesafeler: { nokta: ReferansNoktasi; mesafe: number }[] = [];

    for (const nokta of radyoHaritasi) {
        let kareToplam = 0;

        for (let i = 0; i < anlikRssi.length; i++) {
            const fark = anlikRssi[i] - nokta.rssiVektoru[i];
            kareToplam += fark * fark;
        }

        const hesaplananMesafe = Math.sqrt(kareToplam);
        mesafeler.push({ nokta: nokta, mesafe: hesaplananMesafe });
    }

    mesafeler.sort((a, b) => a.mesafe - b.mesafe);

    const enYakinK = mesafeler.slice(0, k);

    let toplamAgirlik = 0;
    let agirlikliX = 0;
    let agirlikliY = 0;

    for (const komsu of enYakinK) {
        const agirlik = 1 / (komsu.mesafe + 0.00001);
        toplamAgirlik += agirlik;
        agirlikliX += agirlik * komsu.nokta.x;
        agirlikliY += agirlik * komsu.nokta.y;
    }

    return {
        x: agirlikliX / toplamAgirlik,
        y: agirlikliY / toplamAgirlik
    };
}

// 2. Karşılaştırma Yöntemi A: En Güçlü Beacon Yakınlığı (Proximity)
export function enGucluBeaconKonumBul(
    anlikRssi: number[],
    beaconKoordinatlari: Koordinat[]
): Koordinat {
    let enGucluIndeks = 0;

    for (let i = 1; i < anlikRssi.length; i++) {
        if (anlikRssi[i] > anlikRssi[enGucluIndeks]) {
            enGucluIndeks = i;
        }
    }

    return {
        x: beaconKoordinatlari[enGucluIndeks].x,
        y: beaconKoordinatlari[enGucluIndeks].y
    };
}



/*
 * DOSYA ÖZETİ: konumlandirma.ts (Parmak İzi Tabanlı Konum Tahmin Motoru)
 * ------------------------------------------------------------------------
 * 1. Amaç: Filtreden geçmiş 8 beacon'lık RSSI vektörünü kullanarak kullanıcının koridordaki
 *    fiziksel (x, y) koordinatını metre cinsinden hesaplar.
 
 * 2. Radyo Haritası (Fingerprinting): Daha önce sahada 54 referans noktasında ölçülen
 *    sinyal profilleri bu modülde karşılaştırma veritabanı olarak kullanılır.
 
 * 3. WKNN (wknnKonumBul): Anlık sinyal ile tüm referans noktaları arasındaki Öklid mesafesini
 *    hesaplar, en yakın K komşuyu seçer ve sinyal benzerliğine göre ters ağırlıklı ortalama alır.
 
 * 4. Yakınlık Yöntemi (enGucluBeaconKonumBul): En yüksek RSSI değerine sahip tek beacon'ın
 *    koordinatını kullanıcının konumu kabul eden basit taban (baseline) karşılaştırma yöntemidir.
 
 * 5. Veri Akışı: Buradan üretilen tahmini (x, y) koordinatı, bir sonraki adımda kullanıcıyı
 *    koridor ağına oturtmak ve rota çizmek için rota.ts modülüne aktarılır.
 */


