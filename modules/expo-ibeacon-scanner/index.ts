import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export type KonumIzni =
    | 'belirlenmedi'
    | 'kisitli'
    | 'reddedildi'
    | 'uygulamaKullanirken'
    | 'her_zaman'
    | 'bilinmiyor';

export type BluetoothDurumu = 'acik' | 'kapali' | 'izinsiz' | 'desteklenmiyor' | 'bilinmiyor';

// Native'den gelen kodlar + JS tarafında üretilen kodlar (MODUL_YOK, BASLATMA_HATASI)
export type HataKodu =
    | 'GECERSIZ_UUID'
    | 'IZIN_YOK'
    | 'YAKLASIK_KONUM'
    | 'RANGING_YOK'
    | 'RANGING_HATASI'
    | 'MODUL_YOK'
    | 'BASLATMA_HATASI';

export interface BeaconOkuma {
    major: number;
    minor: number;
    rssi: number;
    yakinlik: number; // 0 bilinmiyor, 1 çok yakın, 2 yakın, 3 uzak
}

export interface BeaconOlayi {
    beacons: BeaconOkuma[];
    zaman: number; // ms epoch (native tarafta üretilir)
}

export interface TarayiciDurumu {
    konumIzni: KonumIzni;
    tamKonum: boolean;
    bluetooth: BluetoothDurumu;
    taramaAktif: boolean;
}

export interface TarayiciHatasi {
    kod: HataKodu;
    mesaj: string;
}

export interface Abonelik {
    remove: () => void;
}

interface NativeTarayici {
    startScanning(uuid: string): void;
    stopScanning(): void;
    durumuAl(): TarayiciDurumu;
    addListener(olayAdi: string, dinleyici: (olay: any) => void): Abonelik;
}

// requireNativeModule modül yoksa (Expo Go, hatalı build) fırlatıp uygulamayı açılışta çökertir.
// requireOptionalNativeModule bunun yerine null döner.
const NativeModule: NativeTarayici | null =
    Platform.OS === 'ios' ? requireOptionalNativeModule<NativeTarayici>('ExpoIbeaconScanner') : null;

export const tarayiciMevcut: boolean = NativeModule !== null;

const BOS_ABONELIK: Abonelik = { remove: () => { } };

function olayDinle<T>(olayAdi: string, dinleyici: (olay: T) => void): Abonelik {
    if (!NativeModule) return BOS_ABONELIK;
    try {
        return NativeModule.addListener(olayAdi, dinleyici);
    } catch {
        return BOS_ABONELIK;
    }
}

// Başarılı çağrıda true döner; modül yoksa veya native çağrı fırlatırsa false
export function startScanning(uuid: string): boolean {
    if (!NativeModule) return false;
    try {
        NativeModule.startScanning(uuid);
        return true;
    } catch {
        return false;
    }
}

export function stopScanning(): void {
    if (!NativeModule) return;
    try {
        NativeModule.stopScanning();
    } catch {
        // Kapanış sırasında hata uygulamayı düşürmemeli
    }
}

// Anlık izin / Bluetooth / tarama durumu (senkron). Modül yoksa null.
export function durumuAl(): TarayiciDurumu | null {
    if (!NativeModule) return null;
    try {
        return NativeModule.durumuAl();
    } catch {
        return null;
    }
}

export function addBeaconListener(dinleyici: (olay: BeaconOlayi) => void): Abonelik {
    return olayDinle<BeaconOlayi>('onBeaconsDetected', dinleyici);
}

export function addDurumListener(dinleyici: (durum: TarayiciDurumu) => void): Abonelik {
    return olayDinle<TarayiciDurumu>('onDurumDegisti', dinleyici);
}

export function addHataListener(dinleyici: (hata: TarayiciHatasi) => void): Abonelik {
    return olayDinle<TarayiciHatasi>('onHata', dinleyici);
}