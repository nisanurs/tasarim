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
    KapiDuvari,
    TEST_NOKTALARI_KOORDINAT,
    DOGRULAMA_NOKTALARI_KOORDINAT,
    YURUME_UZUNLUK_M,
    WAYPOINT_ARALIK_M,
} from './koridorAyari';

export {
    KORIDOR_GENISLIK,
    KORIDOR_UZUNLUK,
    BEACON_KOORDINATLARI,
    BEACON_SAYISI,
    MIN_GORUNEN_BEACON,
    YURUME_UZUNLUK_M,
    WAYPOINT_ARALIK_M,
};

export const MIN_RSSI = -100;
export const MAX_RSSI = -35;
export const KORIDOR_ORTA_X = KORIDOR_GENISLIK / 2;

export const DUGUM_SAYISI = Math.floor(KORIDOR_UZUNLUK / DUGUM_ARALIK_M) + 1;

const MERKEZ_DUGUMLERI: GrafDugumu[] = Array.from({ length: DUGUM_SAYISI }, (_, i) => ({
    id: `D${i + 1}`,
    x: KORIDOR_ORTA_X,
    y: i * DUGUM_ARALIK_M,
}));

const duvarKoordinatX = (duvar: KapiDuvari): number => {
    if (duvar === 'sol') return 0;
    if (duvar === 'sag') return KORIDOR_GENISLIK;
    return KORIDOR_ORTA_X;
};

export const HEDEF_KAPILAR: (GrafDugumu & { duvar: KapiDuvari })[] = KAPI_TANIMLARI.map((k) => {
    const y = (k.dugumNo - 1) * DUGUM_ARALIK_M;
    const ad = y === 0 ? k.ad : `${k.ad} (${y}m)`;
    return {
        id: k.duvar === 'orta' ? `D${k.dugumNo}` : `KAPI_D${k.dugumNo}`,
        x: duvarKoordinatX(k.duvar),
        y,
        ad,
        duvar: k.duvar,
    };
});

export const KORIDOR_DUGUMLERI: GrafDugumu[] = [
    ...MERKEZ_DUGUMLERI,
    ...HEDEF_KAPILAR.filter((k) => k.duvar !== 'orta'),
];

const MERKEZ_KENARLARI: GrafKenari[] = Array.from({ length: DUGUM_SAYISI - 1 }, (_, i) => ({
    kaynak: `D${i + 1}`,
    hedef: `D${i + 2}`,
    mesafe: DUGUM_ARALIK_M,
}));

const KAPI_KENARLARI: GrafKenari[] = KAPI_TANIMLARI.filter((k) => k.duvar !== 'orta').map((k) => ({
    kaynak: `D${k.dugumNo}`,
    hedef: `KAPI_D${k.dugumNo}`,
    mesafe: KORIDOR_ORTA_X,
}));

export const KORIDOR_KENARLARI: GrafKenari[] = [...MERKEZ_KENARLARI, ...KAPI_KENARLARI];

const RP_SATIR_SAYISI = Math.floor(KORIDOR_UZUNLUK / RP_SATIR_ARALIK_M) + 1;
export const REFERANS_SAYISI = RP_SATIR_SAYISI * RP_SUTUN_X.length;
export const TEST_SAYISI = TEST_NOKTALARI_KOORDINAT.length;
export const DOGRULAMA_SAYISI = DOGRULAMA_NOKTALARI_KOORDINAT.length;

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

export function noktaKoordinati(mod: string, noktaId: string): Koordinat | null {
    const no = Number(noktaId.slice(3));
    if (!Number.isInteger(no) || no < 1) return null;
    if (mod === 'REFERANS') return no <= REFERANS_SAYISI ? referansKoordinati(no - 1) : null;
    if (mod === 'TEST') return TEST_NOKTALARI_KOORDINAT[no - 1] ?? null;
    if (mod === 'DOGRULAMA') return DOGRULAMA_NOKTALARI_KOORDINAT[no - 1] ?? null;
    return null;
}

const sinirla = (rssi: number) => Math.max(MIN_RSSI, Math.min(MAX_RSSI, rssi));

export function teorikRssiVektoru(x: number, y: number): number[] {
    return BEACON_KOORDINATLARI.map((b) => {
        const d = Math.max(1, Math.hypot(b.x - x, b.y - y));
        return sinirla(Number((-58 - 22 * Math.log10(d)).toFixed(1)));
    });
}

export function simuleRssiVektoru(x: number, y: number, sigma = 2): number[] {
    return teorikRssiVektoru(x, y).map((r) => {
        const u1 = Math.random() || 1e-9;
        const u2 = Math.random();
        const gauss = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        return sinirla(Math.round(r + gauss * sigma));
    });
}

export const ORNEK_RADYO_HARITASI: ReferansNoktasi[] = Array.from({ length: REFERANS_SAYISI }, (_, i) => {
    const { x, y } = referansKoordinati(i);
    return {
        id: `RP_${String(i + 1).padStart(2, '0')}`,
        x,
        y,
        rssiVektoru: teorikRssiVektoru(x, y),
    };
});

export function olcumlerdenRadyoHaritasi(
    satirlar: { mod: string; noktaId: string; rssi: Record<string, number> }[]
): ReferansNoktasi[] {
    const gruplar = new Map<string, number[][]>();

    for (const s of satirlar) {
        if (s.mod !== 'REFERANS') continue;

        const g = gruplar.get(s.noktaId) ?? Array.from({ length: BEACON_SAYISI }, () => []);

        for (let i = 0; i < BEACON_SAYISI; i++) {
            const r = s.rssi[`B${i + 1}`];
            if (typeof r === 'number' && Number.isFinite(r) && r > MIN_RSSI && r <= MAX_RSSI) {
                g[i].push(r);
            }
        }

        gruplar.set(s.noktaId, g);
    }

    const medyan = (degerler: number[]): number => {
        if (degerler.length === 0) return MIN_RSSI;
        const sirali = [...degerler].sort((a, b) => a - b);
        const orta = Math.floor(sirali.length / 2);
        if (sirali.length % 2 === 0) {
            return Number(((sirali[orta - 1] + sirali[orta]) / 2).toFixed(1));
        }
        return Number(sirali[orta].toFixed(1));
    };

    return Array.from(gruplar.entries())
        .sort(([a], [b]) => Number(a.slice(3)) - Number(b.slice(3)))
        .map(([id, beaconVerileri]) => {
            const { x, y } = referansKoordinati(Number(id.slice(3)) - 1);
            return {
                id,
                x,
                y,
                rssiVektoru: beaconVerileri.map(medyan),
            };
        });
}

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