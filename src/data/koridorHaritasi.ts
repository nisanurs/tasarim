import { Koordinat, ReferansNoktasi } from '../algoritmalar/konumlandirma';
import { GrafDugumu, GrafKenari } from '../algoritmalar/rota';
import {
    KORIDOR_GENISLIK,
    KORIDOR_UZUNLUK,
    BEACON_KOORDINATLARI,
    BEACON_SAYISI,
    MIN_GORUNEN_BEACON,
    RP_SUTUN_X,
    RP_SATIR_ARALIK_M,
    DUGUM_ARALIK_M,
    KAPI_TANIMLARI,
    TEST_NOKTALARI_KOORDINAT,
    DOGRULAMA_NOKTALARI_KOORDINAT,
    YURUME_UZUNLUK_M,
    WAYPOINT_ARALIK_M,
} from './koridorAyari';

// Ayar dosyasındaki değerler diğer dosyalara buradan sunulur (tek içe aktarma noktası)
export {
    KORIDOR_GENISLIK,
    KORIDOR_UZUNLUK,
    BEACON_KOORDINATLARI,
    BEACON_SAYISI,
    MIN_GORUNEN_BEACON,
    YURUME_UZUNLUK_M,
    WAYPOINT_ARALIK_M,
};

export const MIN_RSSI = -100; // "sinyal yok" değeri
export const MAX_RSSI = -45;

// Simülasyonda ve harita çiziminde koridorun ortası
export const KORIDOR_ORTA_X = KORIDOR_GENISLIK / 2;

// ---------------------------------------------------------------------------
// Koridor grafı:
// - D1..Dn: Koridor ortasındaki ana yürüme düğümleri (x = KORIDOR_ORTA_X)
// - KAPI_D1..: Sol (x = 0) ve sağ (x = KORIDOR_GENISLIK) duvarlara yerleştirilen kapılar
// ---------------------------------------------------------------------------
export const DUGUM_SAYISI = Math.floor(KORIDOR_UZUNLUK / DUGUM_ARALIK_M) + 1;

const MERKEZ_DUGUMLERI: GrafDugumu[] = Array.from({ length: DUGUM_SAYISI }, (_, i) => ({
    id: `D${i + 1}`,
    x: KORIDOR_ORTA_X,
    y: i * DUGUM_ARALIK_M,
}));

export const HEDEF_KAPILAR: GrafDugumu[] = KAPI_TANIMLARI.map((k, idx) => {
    const y = (k.dugumNo - 1) * DUGUM_ARALIK_M;
    const ad = y === 0 ? k.ad : `${k.ad} (${y}m)`;
    const duvarX = idx % 2 === 0 ? 0 : KORIDOR_GENISLIK;
    return {
        id: `KAPI_D${k.dugumNo}`,
        x: duvarX,
        y,
        ad,
    };
});

export const KORIDOR_DUGUMLERI: GrafDugumu[] = [...MERKEZ_DUGUMLERI, ...HEDEF_KAPILAR];

// Ardışık merkez düğümler arasındaki yürüme kenarları + kapıların merkeze bağlantıları
const MERKEZ_KENARLARI: GrafKenari[] = Array.from({ length: DUGUM_SAYISI - 1 }, (_, i) => ({
    kaynak: `D${i + 1}`,
    hedef: `D${i + 2}`,
    mesafe: DUGUM_ARALIK_M,
}));

const KAPI_KENARLARI: GrafKenari[] = KAPI_TANIMLARI.map((k) => ({
    kaynak: `D${k.dugumNo}`,
    hedef: `KAPI_D${k.dugumNo}`,
    mesafe: KORIDOR_ORTA_X,
}));

export const KORIDOR_KENARLARI: GrafKenari[] = [...MERKEZ_KENARLARI, ...KAPI_KENARLARI];

// ---------------------------------------------------------------------------
// Ölçüm noktaları
// ---------------------------------------------------------------------------
const RP_SATIR_SAYISI = Math.floor(KORIDOR_UZUNLUK / RP_SATIR_ARALIK_M) + 1;
export const REFERANS_SAYISI = RP_SATIR_SAYISI * RP_SUTUN_X.length;
export const TEST_SAYISI = TEST_NOKTALARI_KOORDINAT.length;
export const DOGRULAMA_SAYISI = DOGRULAMA_NOKTALARI_KOORDINAT.length;

// Referans noktası (RP) geometrisi: sütunlar x RP_SUTUN_X, satırlar her RP_SATIR_ARALIK_M metrede bir
export function referansKoordinati(index: number): Koordinat {
    const sutun = index % RP_SUTUN_X.length;
    const satir = Math.floor(index / RP_SUTUN_X.length);
    return { x: RP_SUTUN_X[sutun], y: satir * RP_SATIR_ARALIK_M };
}

export function testKoordinati(index: number): Koordinat {
    return TEST_NOKTALARI_KOORDINAT[index] ?? { x: KORIDOR_ORTA_X, y: 0 };
}

export function dogrulamaKoordinati(index: number): Koordinat {
    return DOGRULAMA_NOKTALARI_KOORDINAT[index] ?? { x: KORIDOR_ORTA_X, y: 0 };
}

// "RP_07", "TP_03", "VP_02" gibi bir nokta id'sinin sahadaki koordinatı. Bilinmiyorsa null.
export function noktaKoordinati(mod: string, noktaId: string): Koordinat | null {
    const no = Number(noktaId.slice(3));
    if (!Number.isInteger(no) || no < 1) return null;
    if (mod === 'REFERANS') return no <= REFERANS_SAYISI ? referansKoordinati(no - 1) : null;
    if (mod === 'TEST') return TEST_NOKTALARI_KOORDINAT[no - 1] ?? null;
    if (mod === 'DOGRULAMA') return DOGRULAMA_NOKTALARI_KOORDINAT[no - 1] ?? null;
    return null;
}

// ---------------------------------------------------------------------------
// Teorik / simüle RSSI
// ---------------------------------------------------------------------------
const sinirla = (rssi: number) => Math.max(MIN_RSSI, Math.min(MAX_RSSI, rssi));

// Gürültüsüz teorik RSSI (log-distance path loss: RSSI = -58 - 22 * log10(d))
export function teorikRssiVektoru(x: number, y: number): number[] {
    return BEACON_KOORDINATLARI.map((b) => {
        const d = Math.max(1, Math.hypot(b.x - x, b.y - y));
        return sinirla(Number((-58 - 22 * Math.log10(d)).toFixed(1)));
    });
}

// Gauss gürültülü simüle RSSI (yalnızca iOS dışı simülasyonda kullanılır)
export function simuleRssiVektoru(x: number, y: number, sigma = 2): number[] {
    return teorikRssiVektoru(x, y).map((r) => {
        const u1 = Math.random() || 1e-9;
        const u2 = Math.random();
        const gauss = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        return sinirla(Math.round(r + gauss * sigma));
    });
}

// Teorik (yer tutucu) radyo haritası. Tüm referans noktaları ölçülünce uygulama
// otomatik olarak olcumlerdenRadyoHaritasi() ile üretilen gerçek haritaya geçer.
export const ORNEK_RADYO_HARITASI: ReferansNoktasi[] = Array.from({ length: REFERANS_SAYISI }, (_, i) => {
    const { x, y } = referansKoordinati(i);
    return {
        id: `RP_${String(i + 1).padStart(2, '0')}`,
        x,
        y,
        rssiVektoru: teorikRssiVektoru(x, y),
    };
});

// ---------------------------------------------------------------------------
// Saha ölçümlerinden (REFERANS modu satırları) gerçek radyo haritası üretir.
// - 4 yön x 30 örnek birlikte ortalanır.
// - "Sinyal yok" (-100) örnekleri ortalamayı çarpıtmamak için dışarıda bırakılır.
// ---------------------------------------------------------------------------
export function olcumlerdenRadyoHaritasi(
    satirlar: { mod: string; noktaId: string; rssi: Record<string, number> }[]
): ReferansNoktasi[] {
    const gruplar = new Map<string, { toplam: number[]; adet: number[] }>();

    for (const s of satirlar) {
        if (s.mod !== 'REFERANS') continue;
        const g =
            gruplar.get(s.noktaId) ?? {
                toplam: Array(BEACON_SAYISI).fill(0),
                adet: Array(BEACON_SAYISI).fill(0),
            };
        for (let i = 0; i < BEACON_SAYISI; i++) {
            const r = s.rssi[`B${i + 1}`];
            if (r !== undefined && r > MIN_RSSI) {
                g.toplam[i] += r;
                g.adet[i] += 1;
            }
        }
        gruplar.set(s.noktaId, g);
    }

    return Array.from(gruplar.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([id, g]) => {
            const { x, y } = referansKoordinati(Number(id.slice(3)) - 1);
            return {
                id,
                x,
                y,
                rssiVektoru: g.toplam.map((t, i) => (g.adet[i] > 0 ? Number((t / g.adet[i]).toFixed(1)) : MIN_RSSI)),
            };
        });
}

// ---------------------------------------------------------------------------
// Ayar doğrulama: yanlış girilmiş değerleri uyarı olarak üretir (uygulamayı durdurmaz)
// ---------------------------------------------------------------------------
function ayariDogrula(): string[] {
    const uyarilar: string[] = [];

    for (const b of BEACON_KOORDINATLARI) {
        if (b.x < 0 || b.x > KORIDOR_GENISLIK || b.y < 0 || b.y > KORIDOR_UZUNLUK) {
            uyarilar.push(`Ayar: ${b.id} koridorun dışında görünüyor (x=${b.x}, y=${b.y}).`);
        }
    }
    for (const k of KAPI_TANIMLARI) {
        if (k.dugumNo < 1 || k.dugumNo > DUGUM_SAYISI) {
            uyarilar.push(`Ayar: "${k.ad}" kapısının düğüm numarası (${k.dugumNo}) geçersiz; 1 ile ${DUGUM_SAYISI} arasında olmalı.`);
        }
    }
    if (HEDEF_KAPILAR.length < 2) {
        uyarilar.push('Ayar: en az 2 geçerli kapı tanımlayın.');
    }
    for (const x of RP_SUTUN_X) {
        if (x < 0 || x > KORIDOR_GENISLIK) uyarilar.push(`Ayar: referans sütunu x=${x} koridorun dışında.`);
    }
    for (const n of [...TEST_NOKTALARI_KOORDINAT, ...DOGRULAMA_NOKTALARI_KOORDINAT]) {
        if (n.x < 0 || n.x > KORIDOR_GENISLIK || n.y < 0 || n.y > KORIDOR_UZUNLUK) {
            uyarilar.push(`Ayar: test/doğrulama noktası (${n.x}, ${n.y}) koridorun dışında.`);
        }
    }
    if (YURUME_UZUNLUK_M > KORIDOR_UZUNLUK) {
        uyarilar.push('Ayar: yürüme parkuru koridordan uzun.');
    }
    if (YURUME_UZUNLUK_M % WAYPOINT_ARALIK_M !== 0) {
        uyarilar.push('Ayar: yürüme uzunluğu ara nokta aralığına tam bölünmüyor.');
    }
    return uyarilar;
}

export const AYAR_UYARILARI: string[] = ayariDogrula();