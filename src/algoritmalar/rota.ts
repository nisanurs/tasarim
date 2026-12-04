import { Koordinat } from './konumlandirma';

export interface GrafDugumu {
    id: string;        // Örn: "D1", "D2"
    x: number;         // Koridordaki x koordinatı (metre)
    y: number;         // Koridordaki y koordinatı (metre)
    ad?: string;       // İsteğe bağlı etiket (Örn: "Kapı K1 (21m)")
}

export interface GrafKenari {
    kaynak: string;    // Başlangıç düğüm id'si
    hedef: string;     // Bitiş düğüm id'si
    mesafe: number;    // İki düğüm arası yürüme mesafesi (metre)
}

export interface RotaSonucu {
    yol: string[];         // İzlenecek düğüm ID'leri. Rota yoksa boş dizi.
    toplamMesafe: number;  // Toplam yürüme mesafesi (metre). Rota yoksa Infinity.
}

// 1. Kullanıcının anlık (x, y) konumunu en yakın koridor düğümüne eşler (Snap-to-Graph).
// Düğüm listesi boşsa null döner.
export function enYakinDugumuBul(
    kullaniciKonumu: Koordinat,
    dugumler: GrafDugumu[]
): GrafDugumu | null {
    let enYakinDugum: GrafDugumu | null = null;
    let enKucukMesafe = Infinity;

    for (const dugum of dugumler) {
        const mesafe = Math.hypot(dugum.x - kullaniciKonumu.x, dugum.y - kullaniciKonumu.y);
        if (mesafe < enKucukMesafe) {
            enKucukMesafe = mesafe;
            enYakinDugum = dugum;
        }
    }

    return enYakinDugum;
}

/*
 * 2. Dijkstra ile başlangıç düğümünden hedefe en kısa rota.
 *
 * 1. ADIM: Tüm düğümlerin mesafesi Infinity, "nereden geldim" bilgisi null; başlangıç 0 m.
 * 2. ADIM: Henüz gezilmemiş düğümlerden mesafesi en küçük olanı seç. Hedefse dur.
 * 3. ADIM: Seçilen düğümün komşularına bak. Bu düğüm üzerinden gitmek komşunun
 *          mevcut rekorundan kısaysa mesafeyi ve "nereden geldim" bilgisini güncelle.
 * 4. ADIM: Hedeften "nereden geldim" zinciriyle başa kadar geri yürü, diziyi ters çevir.
 *
 * Geçersiz id veya ulaşılamayan hedefte { yol: [], toplamMesafe: Infinity } döner.
 */
export function dijkstraRotaBul(
    baslangicId: string,
    hedefId: string,
    dugumler: GrafDugumu[],
    kenarlar: GrafKenari[]
): RotaSonucu {
    const ROTA_YOK: RotaSonucu = { yol: [], toplamMesafe: Infinity };

    const gecerliIdler = new Set(dugumler.map((d) => d.id));
    if (!gecerliIdler.has(baslangicId) || !gecerliIdler.has(hedefId)) return ROTA_YOK;
    if (baslangicId === hedefId) return { yol: [baslangicId], toplamMesafe: 0 };

    // Komşuluk listesi: her düğüm için (komşu, mesafe) çiftleri. Kenarlar çift yönlüdür.
    const komsular: Record<string, { komsuId: string; mesafe: number }[]> = {};
    for (const id of gecerliIdler) komsular[id] = [];
    for (const kenar of kenarlar) {
        if (!gecerliIdler.has(kenar.kaynak) || !gecerliIdler.has(kenar.hedef)) continue;
        komsular[kenar.kaynak].push({ komsuId: kenar.hedef, mesafe: kenar.mesafe });
        komsular[kenar.hedef].push({ komsuId: kenar.kaynak, mesafe: kenar.mesafe });
    }

    const mesafeler: Record<string, number> = {};
    const oncekiDugum: Record<string, string | null> = {};
    const ziyaretEdilmeyenler = new Set<string>();

    for (const id of gecerliIdler) {
        mesafeler[id] = Infinity;
        oncekiDugum[id] = null;
        ziyaretEdilmeyenler.add(id);
    }
    mesafeler[baslangicId] = 0;

    while (ziyaretEdilmeyenler.size > 0) {
        let enKucukId: string | null = null;
        for (const id of ziyaretEdilmeyenler) {
            if (enKucukId === null || mesafeler[id] < mesafeler[enKucukId]) enKucukId = id;
        }

        // Gidilebilecek düğüm kalmadıysa veya hedefe ulaştıysak bitir
        if (enKucukId === null || mesafeler[enKucukId] === Infinity || enKucukId === hedefId) break;

        ziyaretEdilmeyenler.delete(enKucukId);

        for (const { komsuId, mesafe } of komsular[enKucukId]) {
            if (!ziyaretEdilmeyenler.has(komsuId)) continue;
            const yeniMesafe = mesafeler[enKucukId] + mesafe;
            if (yeniMesafe < mesafeler[komsuId]) {
                mesafeler[komsuId] = yeniMesafe;
                oncekiDugum[komsuId] = enKucukId;
            }
        }
    }

    if (mesafeler[hedefId] === Infinity) return ROTA_YOK;

    const yol: string[] = [];
    let adim: string | null = hedefId;
    while (adim !== null) {
        yol.unshift(adim);
        adim = oncekiDugum[adim] ?? null;
    }

    return { yol, toplamMesafe: mesafeler[hedefId] };
}

/*
 * DOSYA ÖZETİ: rota.ts (Graf Eşleme ve En Kısa Yol Planlayıcı)
 * - enYakinDugumuBul: tahmini (x, y) konumunu en yakın koridor düğümüne yapıştırır.
 * - dijkstraRotaBul: düğüm dizisi ve toplam metre üretir; geçersiz id veya ulaşılamayan
 *   hedefte boş rota döner (sonsuz döngü riski yoktur).
 * - Veri akışı: üretilen rota harita çizimine ve yön talimatlarına gider.
 */