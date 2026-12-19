export interface Koordinat {
    x: number;
    y: number;
}

export interface ReferansNoktasi {
    id: string;
    x: number;
    y: number;
    rssiVektoru: number[];   // beacon başına medyan/ortalama RSSI dizisi: [-65, -70, ...]
}

// "Sinyal yok" değeri. koridorHaritasi.ts bu dosyayı içe aktardığı için
// döngüsel bağımlılık olmasın diye burada ayrıca tanımlıdır.
export const YOK_RSSI = -100;

export interface WknnSecenek {
    // Anlık ölçümde en az bu kadar beacon görünmüyorsa tahmin üretilmez (varsayılan 2)
    minGecerliBeacon?: number;
}

/**
 * Ağırlıklı K-En Yakın Komşu (WKNN Fingerprinting)
 *
 * - Anlık ölçümde veya referans haritasında görünmeyen (-100) beacon KARŞILAŞTIRMADAN ÇIKARILIR.
 *   Kopuk değeri gerçek ölçüm saymak sinyal mesafesini 20+ dB şişirip konumu zıplatır.
 * - Görünen beacon sayısı minGecerliBeacon'un altındaysa null döner; çağıran son konumu korur.
 * - Mesafe, karşılaştırılan boyut sayısına bölünerek normalize edilir (RMS).
 * - Komşu ağırlıkları karesel ters mesafe (1 / d²) ile hesaplanarak uzak noktaların
 *   tahmini merkeze çekme (bias) etkisi azaltılır.
 */

export function wknnKonumBul(
    anlikRssi: number[],
    radyoHaritasi: ReferansNoktasi[],
    k: number = 4,
    //Konumun geçişleri çok sert/atlamalı gelirse k = 5 yapıp daha yumuşak hale getirebilirsin.
    //Tam tersi, konum köşelere tam oturmuyorsa k = 3 yapıp daha keskin hale getirebilirsin.
    
    secenek: WknnSecenek = {}
): Koordinat | null {
    if (anlikRssi.length === 0 || radyoHaritasi.length === 0) return null;

    const gecerliSayisi = anlikRssi.filter((r) => Number.isFinite(r) && r > YOK_RSSI).length;
    const enAz = Math.min(secenek.minGecerliBeacon ?? 2, anlikRssi.length);
    if (gecerliSayisi < enAz) return null;

    const mesafeler: { nokta: ReferansNoktasi; mesafe: number }[] = [];

    for (const nokta of radyoHaritasi) {
        if (nokta.rssiVektoru.length !== anlikRssi.length) continue;

        let kareToplam = 0;
        let boyut = 0;

        for (let i = 0; i < anlikRssi.length; i++) {
            const olculen = anlikRssi[i];
            const referans = nokta.rssiVektoru[i];
            if (!Number.isFinite(olculen) || !Number.isFinite(referans)) continue;
            if (olculen <= YOK_RSSI || referans <= YOK_RSSI) continue; // kopuk/eksik beacon bilgi taşımaz

            const fark = olculen - referans;
            kareToplam += fark * fark;
            boyut++;
        }

        if (boyut === 0) continue;
        mesafeler.push({ nokta, mesafe: Math.sqrt(kareToplam / boyut) });
    }

    if (mesafeler.length === 0) return null;

    mesafeler.sort((a, b) => a.mesafe - b.mesafe);
    const enYakinK = mesafeler.slice(0, Math.max(1, Math.floor(k)));

    let toplamAgirlik = 0;
    let agirlikliX = 0;
    let agirlikliY = 0;

    for (const komsu of enYakinK) {
        const agirlik = 1 / (komsu.mesafe * komsu.mesafe + 0.0001);
        //Eğer tahmini konumun referans noktalarına aşırı yapışıp ara geçişlerde sert zıplıyorsa tek çarpanlı (1 / (komsu.mesafe + 0.0001)) haline geri çekebilirsin.
        toplamAgirlik += agirlik;
        agirlikliX += agirlik * komsu.nokta.x;
        agirlikliY += agirlik * komsu.nokta.y;
    }

    return {
        x: agirlikliX / toplamAgirlik,
        y: agirlikliY / toplamAgirlik,
    };
}

// Karşılaştırma yöntemi: En güçlü beacon yakınlığı (Proximity). Veri yoksa null.
export function enGucluBeaconKonumBul(
    anlikRssi: number[],
    beaconKoordinatlari: Koordinat[]
): Koordinat | null {
    const uzunluk = Math.min(anlikRssi.length, beaconKoordinatlari.length);
    if (uzunluk === 0) return null;

    let enGucluIndeks = 0;
    for (let i = 1; i < uzunluk; i++) {
        if (anlikRssi[i] > anlikRssi[enGucluIndeks]) enGucluIndeks = i;
    }

    if (anlikRssi[enGucluIndeks] <= YOK_RSSI) return null;

    return {
        x: beaconKoordinatlari[enGucluIndeks].x,
        y: beaconKoordinatlari[enGucluIndeks].y,
    };
}