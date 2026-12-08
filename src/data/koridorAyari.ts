// =============================================================================
// KORİDOR AYARLARI
// -----------------------------------------------------------------------------
// Tüm ölçüler METRE cinsindendir. x: koridor genişliği yönü (0 = sol duvar),
// y: koridor uzunluğu yönü (0 = koridorun başlangıcı / giriş).
// Saha: 60 cm'lik kare mermerlerle 6 karo (3,6 m) en x 15 karo (9,0 m) boy.
// Bu dosya başka dosya içe aktarmaz; yalnızca sayılar ve listeler içerir.
// =============================================================================

export const KORIDOR_GENISLIK = 3.6; // metre (6 karo)
export const KORIDOR_UZUNLUK = 9.0; // metre (15 karo)

// Beacon'lar. SIRA = minor numarası: ilk eleman minor 1 (B1), ikinci minor 2 (B2) ...
// Beacon'ların minor değerleri 1'den başlayıp ardışık olmalıdır.
export const BEACON_KOORDINATLARI = [
    { id: 'B1', x: 0.6, y: 1.2 },
    { id: 'B2', x: 3.0, y: 4.8 },
    { id: 'B3', x: 0.6, y: 8.4 },
];
export const BEACON_SAYISI = BEACON_KOORDINATLARI.length;

// Veri toplama ekranında "yeterli beacon görünüyor" eşiği (bunun altında uyarı çıkar)
export const MIN_GORUNEN_BEACON = 2;

// Referans noktaları (parmak izi ızgarası): tek sütun, koridorun tam ortası (x = 1,8 m).
// Satırlar her 1,8 m'de bir: RP_01 (y=0), RP_02 (1,8), RP_03 (3,6), RP_04 (5,4), RP_05 (7,2), RP_06 (9,0).
export const RP_SUTUN_X: number[] = [1.8];
export const RP_SATIR_ARALIK_M = 1.8;

// Koridor grafı: her DUGUM_ARALIK_M metrede bir merkez düğümü (y = 0, 3, 6, 9)
export const DUGUM_ARALIK_M = 3;

// Hedef olarak seçilebilecek kapı / noktalar. dugumNo: grafta kaçıncı düğüm (1'den başlar).
// Düğüm y konumu = (dugumNo - 1) * DUGUM_ARALIK_M.
// Not: kapıların hangi duvarda olduğu (K1 sol, K2 sağ, K3 sol) grafta tutulmaz; graf yalnızca
// koridor ortasındaki düğümleri içerir.
export const KAPI_TANIMLARI: { dugumNo: number; ad: string }[] = [
    { dugumNo: 1, ad: 'Ana Giriş' }, // y = 0 m
    { dugumNo: 2, ad: 'Kapı K1' }, // y = 3 m (sol duvar)
    { dugumNo: 3, ad: 'Kapı K2' }, // y = 6 m (sağ duvar)
    { dugumNo: 4, ad: 'Kapı K3' }, // y = 9 m (sol duvar)
];

// Test ve doğrulama noktalarının sahadaki koordinatları (nokta sayısı = liste uzunluğu).
// TP_01 listenin 1. elemanı, TP_02 2. elemanı ... Bu koordinatlar CSV'deki x_m / y_m sütunlarına yazılır.
export const TEST_NOKTALARI_KOORDINAT: { x: number; y: number }[] = [
    { x: 1.8, y: 1.2 }, // TP_01
    { x: 1.8, y: 4.8 }, // TP_02
    { x: 1.8, y: 8.4 }, // TP_03
];
export const DOGRULAMA_NOKTALARI_KOORDINAT: { x: number; y: number }[] = [
    { x: 1.2, y: 2.4 }, // VP_01
    { x: 2.4, y: 6.6 }, // VP_02
];

// Yürüme parkuru: toplam uzunluk ve ara nokta aralığı (uzunluk aralığa tam bölünmeli).
// Koridor 9 m olduğu için parkur koridorun tamamı; ara noktalar 0, 3, 6, 9 m.
export const YURUME_UZUNLUK_M = 9;
export const WAYPOINT_ARALIK_M = 3;