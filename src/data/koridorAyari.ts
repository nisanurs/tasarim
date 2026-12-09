// =============================================================================
// KORİDOR AYARLARI
// =============================================================================

export const KORIDOR_GENISLIK = 3.6; // metre (6 karo)
export const KORIDOR_UZUNLUK = 9.0; // metre (15 karo)

export const BEACON_KOORDINATLARI = [
    { id: 'B1', x: 0.6, y: 1.2 },
    { id: 'B2', x: 3.0, y: 4.8 },
    { id: 'B3', x: 0.6, y: 8.4 },
];
export const BEACON_SAYISI = BEACON_KOORDINATLARI.length;

export const MIN_GORUNEN_BEACON = 2;

export const RP_SUTUN_X: number[] = [1.8];
export const RP_SATIR_ARALIK_M = 1.8;

export const DUGUM_ARALIK_M = 3;

export type KapiDuvari = 'orta' | 'sol' | 'sag';

export const KAPI_TANIMLARI: { dugumNo: number; ad: string; duvar: KapiDuvari }[] = [
    { dugumNo: 1, ad: 'Ana Giriş', duvar: 'orta' }, // y = 0 m (alt orta)
    { dugumNo: 2, ad: 'Kapı K1', duvar: 'sol' },    // y = 3 m (sol duvar)
    { dugumNo: 3, ad: 'Kapı K2', duvar: 'sag' },    // y = 6 m (sağ duvar)
    { dugumNo: 4, ad: 'Kapı K3', duvar: 'sol' },    // y = 9 m (sol duvar)
];

export const TEST_NOKTALARI_KOORDINAT: { x: number; y: number }[] = [
    { x: 1.8, y: 1.2 }, // TP_01
    { x: 1.8, y: 4.8 }, // TP_02
    { x: 1.8, y: 8.4 }, // TP_03
];
export const DOGRULAMA_NOKTALARI_KOORDINAT: { x: number; y: number }[] = [
    { x: 1.2, y: 2.4 }, // VP_01
    { x: 2.4, y: 6.6 }, // VP_02
];

export const YURUME_UZUNLUK_M = 9;
export const WAYPOINT_ARALIK_M = 3;