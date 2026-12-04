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

// "Sinyal yok" değeri. koridorHaritasi.ts bu dosyayı içe aktardığı için
// döngüsel bağımlılık olmasın diye burada ayrıca tanımlıdır.
export const YOK_RSSI = -100;

/*
 * 1. Ana Yöntem: Ağırlıklı K-En Yakın Komşu (WKNN Fingerprinting)
 *
 * - Harita boşsa, vektör uzunluğu uyuşmuyorsa veya hiçbir boyut karşılaştırılamıyorsa null döner.
 * - Hem anlık ölçümde hem referansta "sinyal yok" olan beacon karşılaştırmadan çıkarılır.
 * - Farklı sayıda boyut karşılaştırılan noktalar adil olsun diye mesafe boyut sayısına
 *   göre normalize edilir (RMS).
 */
export function wknnKonumBul(
    anlikRssi: number[],
    radyoHaritasi: ReferansNoktasi[],
    k: number = 4
): Koordinat | null {
    if (anlikRssi.length === 0 || radyoHaritasi.length === 0) return null;

    const mesafeler: { nokta: ReferansNoktasi; mesafe: number }[] = [];

    for (const nokta of radyoHaritasi) {
        if (nokta.rssiVektoru.length !== anlikRssi.length) continue;

        let kareToplam = 0;
        let boyut = 0;

        for (let i = 0; i < anlikRssi.length; i++) {
            const olculen = anlikRssi[i];
            const referans = nokta.rssiVektoru[i];
            if (!Number.isFinite(olculen) || !Number.isFinite(referans)) continue;
            if (olculen <= YOK_RSSI && referans <= YOK_RSSI) continue;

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
        const agirlik = 1 / (komsu.mesafe + 0.00001);
        toplamAgirlik += agirlik;
        agirlikliX += agirlik * komsu.nokta.x;
        agirlikliY += agirlik * komsu.nokta.y;
    }

    return {
        x: agirlikliX / toplamAgirlik,
        y: agirlikliY / toplamAgirlik,
    };
}

// 2. Karşılaştırma Yöntemi: En Güçlü Beacon Yakınlığı (Proximity). Veri yoksa null.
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

/*
 * DOSYA ÖZETİ: konumlandirma.ts (Parmak İzi Tabanlı Konum Tahmin Motoru)
 * - wknnKonumBul: anlık RSSI vektörü ile radyo haritasındaki referans noktalarını
 *   Öklid (RMS) mesafesiyle karşılaştırır, en yakın K komşunun ters ağırlıklı ortalamasını alır.
 * - enGucluBeaconKonumBul: tezde karşılaştırma için kullanılan basit taban yöntem.
 * - Geçersiz girdide null döner; çağıran son konumu korur.
 */