import { TarayiciDurumu, TarayiciHatasi, tarayiciMevcut } from '../../modules/expo-ibeacon-scanner';

export interface DurumMesaji {
    metin: string;
    kritik: boolean;
}

// Native durum ve hata bilgisinden kullanıcıya gösterilecek mesajları üretir
export function durumMesajlariUret(durum: TarayiciDurumu | null, hata: TarayiciHatasi | null): DurumMesaji[] {
    const liste: DurumMesaji[] = [];

    if (!tarayiciMevcut) {
        liste.push({
            kritik: true,
            metin: 'Beacon modülü yüklenemedi. Expo Go desteklenmez; development build (expo run:ios) kullanın.',
        });
    }

    if (durum) {
        if (durum.konumIzni === 'reddedildi') {
            liste.push({ kritik: true, metin: "Konum izni reddedildi. Ayarlar > AeroGuide > Konum'dan izin verin." });
        } else if (durum.konumIzni === 'kisitli') {
            liste.push({ kritik: true, metin: 'Konum erişimi kısıtlı (Ekran Süresi veya cihaz yönetimi). Beacon taranamaz.' });
        } else if (durum.konumIzni === 'belirlenmedi') {
            liste.push({ kritik: false, metin: 'Konum izni bekleniyor. İzin penceresinde "Uygulamayı Kullanırken İzin Ver" seçin.' });
        }

        if (durum.konumIzni !== 'reddedildi' && durum.konumIzni !== 'kisitli' && !durum.tamKonum) {
            liste.push({ kritik: false, metin: "Kesin Konum kapalı. Ayarlar'dan 'Kesin Konum'u açın; aksi halde beacon sinyali güvenilmez." });
        }

        if (durum.bluetooth === 'kapali') {
            liste.push({ kritik: true, metin: 'Bluetooth kapalı. Beacon sinyali alınamaz.' });
        } else if (durum.bluetooth === 'izinsiz') {
            liste.push({ kritik: true, metin: "Bluetooth izni verilmedi. Ayarlar > AeroGuide > Bluetooth'tan izin verin." });
        } else if (durum.bluetooth === 'desteklenmiyor') {
            liste.push({ kritik: true, metin: 'Bu cihaz Bluetooth LE desteklemiyor.' });
        }
    }

    // İzin ve yaklaşık konum zaten yukarıda ele alındı; tekrar göstermemek için ayıklanır
    if (hata && hata.kod !== 'IZIN_YOK' && hata.kod !== 'YAKLASIK_KONUM') {
        liste.push({ kritik: true, metin: hata.mesaj });
    }

    return liste;
}