import { ReferansNoktasi } from '../algoritmalar/konumlandirma';
import { GrafDugumu, GrafKenari } from '../algoritmalar/rota';

export const KORIDOR_GENISLIK = 6; // metre
export const KORIDOR_UZUNLUK = 72; // metre
export const MIN_RSSI = -100; // "sinyal yok" değeri
export const MAX_RSSI = -45;

// 8 Beacon'ın 6m x 72m koridordaki fiziksel koordinatları (metre)
export const BEACON_KOORDINATLARI = [
    { id: 'B1', x: 0.5, y: 2 },
    { id: 'B2', x: 5.5, y: 11 },
    { id: 'B3', x: 0.5, y: 21 },
    { id: 'B4', x: 5.5, y: 31 },
    { id: 'B5', x: 0.5, y: 41 },
    { id: 'B6', x: 5.5, y: 51 },
    { id: 'B7', x: 0.5, y: 61 },
    { id: 'B8', x: 5.5, y: 70 },
];

// 24 Düğümlü Koridor Grafı (Her 3 metrede bir merkez koridor düğümü: x = 3m)
export const KORIDOR_DUGUMLERI: GrafDugumu[] = Array.from({ length: 24 }, (_, i) => {
    const no = i + 1;
    const y = i * 3; // 0m, 3m, 6m ... 69m
    let ad: string | undefined;

    if (no === 1) ad = 'Ana Giriş';
    if (no === 8) ad = 'Kapı K1 (21m)';
    if (no === 14) ad = 'Danışma (39m)';
    if (no === 19) ad = 'Kapı K2 (54m)';
    if (no === 24) ad = 'Kapı K3 (69m)';

    return { id: `D${no}`, x: 3, y, ad };
});

// Kullanıcının hedef olarak seçebileceği kapılar
export const HEDEF_KAPILAR = KORIDOR_DUGUMLERI.filter((d) => d.ad !== undefined);

// Ardışık düğümler arasındaki 3 metrelik yürüme kenarları
export const KORIDOR_KENARLARI: GrafKenari[] = Array.from({ length: 23 }, (_, i) => ({
    kaynak: `D${i + 1}`,
    hedef: `D${i + 2}`,
    mesafe: 3,
}));

// ---------------------------------------------------------------------------
// Referans noktası (RP) geometrisi: 3 sütun x 18 satır = 54 nokta
// Tek bir yerde tanımlı; hem radyo haritası hem veri toplama simülasyonu kullanır.
// ---------------------------------------------------------------------------
export function referansKoordinati(index: number): { x: number; y: number } {
    const sutun = index % 3; // 0 (1.5m), 1 (3.0m), 2 (4.5m)
    const satir = Math.floor(index / 3); // 0..17 (her 4 metrede bir)
    return { x: 1.5 + sutun * 1.5, y: satir * 4 };
}

const sinirla = (rssi: number) => Math.max(MIN_RSSI, Math.min(MAX_RSSI, rssi));

// Gürültüsüz teorik RSSI (log-distance path loss: RSSI = -58 - 22 * log10(d))
export function teorikRssiVektoru(x: number, y: number): number[] {
    return BEACON_KOORDINATLARI.map((b) => {
        const d = Math.max(1, Math.hypot(b.x - x, b.y - y));
        return sinirla(Number((-58 - 22 * Math.log10(d)).toFixed(1)));
    });
}

// Gauss gürültülü simüle RSSI (gerçek RSSI dağılımına tekdüzeden daha yakın)
export function simuleRssiVektoru(x: number, y: number, sigma = 2): number[] {
    return teorikRssiVektoru(x, y).map((r) => {
        const u1 = Math.random() || 1e-9;
        const u2 = Math.random();
        const gauss = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        return sinirla(Math.round(r + gauss * sigma));
    });
}

// Teorik (yer tutucu) radyo haritası. Saha ölçümleri bitince
// olcumlerdenRadyoHaritasi() ile gerçek haritayla değiştirin.
export const ORNEK_RADYO_HARITASI: ReferansNoktasi[] = Array.from({ length: 54 }, (_, i) => {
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
        const g = gruplar.get(s.noktaId) ?? { toplam: Array(8).fill(0), adet: Array(8).fill(0) };
        for (let i = 0; i < 8; i++) {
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