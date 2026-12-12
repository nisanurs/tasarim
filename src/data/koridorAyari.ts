export const KORIDOR_GENISLIK = 3.6; // metre (6 karo)
export const KORIDOR_UZUNLUK = 9.0; // metre (15 karo)

export const BEACON_KOORDINATLARI = [
    { id: 'B1', x: 1.8, y: 1.2 }, // 3. karo, 2. karo
    { id: 'B2', x: 1.8, y: 4.8 }, // 3. karo, 8. karo
    { id: 'B3', x: 1.8, y: 8.4 }, // 3. karo, 14. karo
];

export const ORTALAMA_ADIM_UZUNLUGU_M = 0.68; // 1 adımın ortalama metre karşılığı
export const BLE_AGIRLIK_KATSAYISI = 0.35;    // Adım atıldığında %65 PDR + %35 BLE harmanı

export const BEACON_SAYISI = BEACON_KOORDINATLARI.length;
export const MIN_GORUNEN_BEACON = 2;

// 4 Sol (0.6m) + 4 Orta (1.8m) + 4 Sağ (3.0m) = 12 Referans Noktası
export const RP_SUTUN_X: number[] = [0.6, 1.8, 3.0];
export const RP_SATIR_ARALIK_M = 3;

export const DUGUM_ARALIK_M = 3;

export type KapiDuvari = 'orta' | 'sol' | 'sag';

export const KAPI_TANIMLARI: { dugumNo: number; ad: string; duvar: KapiDuvari }[] = [
    { dugumNo: 1, ad: 'Ana Giriş', duvar: 'orta' }, // y = 0 m (alt orta)
    { dugumNo: 2, ad: 'Kapı K1', duvar: 'sol' },    // y = 3 m (sol duvar)
    { dugumNo: 3, ad: 'Kapı K2', duvar: 'sag' },    // y = 6 m (sağ duvar)
    { dugumNo: 4, ad: 'Kapı K3', duvar: 'sol' },    // y = 9 m (sol duvar)
];

// Sol (1.2m), Orta (1.8m) ve Sağ (2.4m) dengeli 4 Test Noktası
export const TEST_NOKTALARI_KOORDINAT: { x: number; y: number }[] = [
    { x: 1.2, y: 1.8 }, // TP_01 (2. karo, 3. karo - Ön-Sol)
    { x: 1.8, y: 4.2 }, // TP_02 (3. karo, 7. karo - Orta)
    { x: 2.4, y: 5.4 }, // TP_03 (4. karo, 9. karo - Orta-Sağ)
    { x: 1.2, y: 7.2 }, // TP_04 (2. karo, 12. karo - Arka-Sol)
];

// Sol (0.9m) ve Sağ (2.7m) tarafları temsil eden 2 Doğrulama Noktası
export const DOGRULAMA_NOKTALARI_KOORDINAT: { x: number; y: number }[] = [
    { x: 0.9, y: 2.4 }, // VP_01 (Sol tarafı temsil eder - 1.5 karo, 4. karo)
    { x: 2.7, y: 6.6 }, // VP_02 (Sağ tarafı temsil eder - 4.5 karo, 11. karo)
];

export const YURUME_UZUNLUK_M = 9;
export const WAYPOINT_ARALIK_M = 3;