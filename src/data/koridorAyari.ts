
// Tüm ölçüler METRE cinsindendir. x: koridor genişliği yönü (0 = sol duvar),
// y: koridor uzunluğu yönü (0 = koridorun başlangıcı / giriş).
// =============================================================================

export const KORIDOR_GENISLIK = 4; // metre
export const KORIDOR_UZUNLUK = 24; // metre

// Beacon'lar. SIRA = minor numarası: ilk eleman minor 1 (B1), ikinci minor 2 (B2) ...
// Beacon'ların minor değerleri 1'den başlayıp ardışık olmalıdır.
export const BEACON_KOORDINATLARI = [
    { id: 'B1', x: 0.5, y: 2 },
    { id: 'B2', x: 3.5, y: 12 },
    { id: 'B3', x: 0.5, y: 22 },
];
export const BEACON_SAYISI = BEACON_KOORDINATLARI.length;

// Veri toplama ekranında "yeterli beacon görünüyor" eşiği (bunun altında uyarı çıkar)
export const MIN_GORUNEN_BEACON = 2;

// Referans noktaları (parmak izi ızgarası).
// Sütunların x konumları ve satırlar arası mesafe. Satır sayısı koridor uzunluğundan türetilir.
export const RP_SUTUN_X: number[] = [1.0, 2.0, 3.0];
export const RP_SATIR_ARALIK_M = 2;

// Koridor grafı: her DUGUM_ARALIK_M metrede bir merkez düğümü (y = 0, aralık, 2*aralık, ...)
export const DUGUM_ARALIK_M = 2;

// Hedef olarak seçilebilecek kapı / noktalar. dugumNo: grafta kaçıncı düğüm (1'den başlar).
// Düğüm y konumu = (dugumNo - 1) * DUGUM_ARALIK_M. En az 2 kapı tanımlayın.
export const KAPI_TANIMLARI: { dugumNo: number; ad: string }[] = [
    { dugumNo: 1, ad: 'Ana Giriş' },
    { dugumNo: 5, ad: 'Kapı K1' },
    { dugumNo: 9, ad: 'Danışma' },
    { dugumNo: 13, ad: 'Kapı K2' },
];

// Test ve doğrulama noktalarının sahadaki koordinatları (nokta sayısı = liste uzunluğu).
// TP_01 listenin 1. elemanı, TP_02 2. elemanı ... Bu koordinatlar CSV'deki x_m / y_m sütunlarına yazılır.
export const TEST_NOKTALARI_KOORDINAT: { x: number; y: number }[] = [
    { x: 2.0, y: 3 },
    { x: 2.0, y: 7 },
    { x: 2.0, y: 11 },
    { x: 2.0, y: 15 },
    { x: 2.0, y: 19 },
    { x: 2.0, y: 23 },
];
export const DOGRULAMA_NOKTALARI_KOORDINAT: { x: number; y: number }[] = [
    { x: 1.5, y: 5 },
    { x: 2.5, y: 10 },
    { x: 1.5, y: 14 },
    { x: 2.5, y: 20 },
];

// Yürüme parkuru: toplam uzunluk ve ara nokta aralığı (uzunluk aralığa tam bölünmeli)
export const YURUME_UZUNLUK_M = 20;
export const WAYPOINT_ARALIK_M = 4;