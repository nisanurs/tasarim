import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import {
    startScanning,
    stopScanning,
    durumuAl,
    addBeaconListener,
    addDurumListener,
    addHataListener,
    tarayiciMevcut,
    TarayiciDurumu,
    TarayiciHatasi,
    Abonelik,
} from '../../modules/expo-ibeacon-scanner';
import { KalmanFiltresi1B, HareketliOrtalamaFiltresi } from '../algoritmalar/filtreler';
import { MIN_RSSI } from '../data/koridorHaritasi';

// CoreLocation ranging ~1 sn'de bir olay üretir (beacon görünmese de boş liste ile).
// Bu süre boyunca hiç olay gelmezse ranging takılmış demektir.
const BAYAT_ESIK_MS = 3000;

export interface B3FiltreSonucu {
    ham: number;
    ma: number;
    kalman: number;
}

export interface RssiOkuma {
    rssi: Record<string, number>;
    bayat: boolean; // true: taze beacon olayı yok, tüm değerler MIN_RSSI
}

const B3_BOS: B3FiltreSonucu = { ham: MIN_RSSI, ma: MIN_RSSI, kalman: MIN_RSSI };

const bosRssiUret = (beaconSayisi: number): Record<string, number> =>
    Object.fromEntries(Array.from({ length: beaconSayisi }, (_, i) => [`B${i + 1}`, MIN_RSSI]));

export function useBeaconTarama(beaconUuid: string, beaconSayisi: number) {
    const iosMu = Platform.OS === 'ios';

    const [anlikRssi, setAnlikRssi] = useState<Record<string, number>>({});
    const [tarayiciDurumu, setTarayiciDurumu] = useState<TarayiciDurumu | null>(null);
    const [tarayiciHatasi, setTarayiciHatasi] = useState<TarayiciHatasi | null>(null);
    const [b3FiltreSonucu, setB3FiltreSonucu] = useState<B3FiltreSonucu>(B3_BOS);

    const kalmanB3Ref = useRef(new KalmanFiltresi1B(0.1, 4));
    const hareketliOrtB3Ref = useRef(new HareketliOrtalamaFiltresi(5));

    const canliRssiRef = useRef<Record<string, number>>(bosRssiUret(beaconSayisi));
    const sonOlayZamaniRef = useRef<number>(Date.now());
    const bayatRef = useRef<boolean>(false);

    const b3Guncelle = useCallback((hamB3: number | undefined) => {
        if (hamB3 === undefined || hamB3 <= MIN_RSSI) return;
        const ma = hareketliOrtB3Ref.current.guncelle(hamB3);
        const kalman = kalmanB3Ref.current.guncelle(hamB3);
        setB3FiltreSonucu({ ham: hamB3, ma: Number(ma.toFixed(1)), kalman: Number(kalman.toFixed(1)) });
    }, []);

    // Sinyal kesildiğinde veya arka plandan dönüşte: bayat değerler ve filtre geçmişi temizlenir
    const sinyaliSifirla = useCallback(() => {
        canliRssiRef.current = bosRssiUret(beaconSayisi);
        setAnlikRssi(bosRssiUret(beaconSayisi));
        kalmanB3Ref.current.sifirla();
        hareketliOrtB3Ref.current.sifirla();
        setB3FiltreSonucu(B3_BOS);
    }, [beaconSayisi]);

    // iOS dışı (simülasyon): kayıt döngüsü kendi ürettiği değeri ekrana yazar
    const simuleRssiYaz = useCallback(
        (rssi: Record<string, number>) => {
            setAnlikRssi(rssi);
            b3Guncelle(rssi.B3);
        },
        [b3Guncelle]
    );

    // iOS: gerçek tarama. Son olay bayatsa tüm beacon'lar "yok" döner,
    // böylece eski değer taze örnek gibi kaydedilmez.
    const rssiOku = useCallback((): RssiOkuma => {
        if (bayatRef.current || Date.now() - sonOlayZamaniRef.current > BAYAT_ESIK_MS) {
            return { rssi: bosRssiUret(beaconSayisi), bayat: true };
        }
        return { rssi: { ...canliRssiRef.current }, bayat: false };
    }, [beaconSayisi]);

    // iOS: gerçek iBeacon taraması + durum/hata olayları
    useEffect(() => {
        if (!iosMu) return;

        if (!tarayiciMevcut) {
            setTarayiciHatasi({ kod: 'MODUL_YOK', mesaj: 'Beacon modülü yüklenemedi.' });
            return;
        }

        sonOlayZamaniRef.current = Date.now();
        bayatRef.current = false;

        const abonelikler: Abonelik[] = [
            addBeaconListener(({ beacons, zaman }) => {
                sonOlayZamaniRef.current = Number.isFinite(zaman) ? zaman : Date.now();
                bayatRef.current = false;
                setTarayiciHatasi((h) => (h ? null : h)); // ranging canlı: eski hata artık geçerli değil

                const guncel = bosRssiUret(beaconSayisi);
                beacons.forEach((b) => {
                    // Native zaten rssi === 0 olanları eler; yine de geçerli değerler negatiftir
                    if (b.minor >= 1 && b.minor <= beaconSayisi && b.rssi < 0) {
                        guncel[`B${b.minor}`] = Math.max(MIN_RSSI, b.rssi);
                    }
                });
                canliRssiRef.current = guncel;
                setAnlikRssi(guncel);
                b3Guncelle(guncel.B3);
            }),
            addDurumListener(setTarayiciDurumu),
            addHataListener(setTarayiciHatasi),
        ];

        if (!startScanning(beaconUuid)) {
            setTarayiciHatasi({ kod: 'BASLATMA_HATASI', mesaj: 'Beacon taraması başlatılamadı. Konum/Bluetooth izinlerini kontrol edin.' });
        }

        const ilkDurum = durumuAl();
        if (ilkDurum) setTarayiciDurumu(ilkDurum);

        // Olay akışı durursa (ranging takıldı) eski RSSI'yı "güncel" göstermeyi bırak
        const bayatKontrol = setInterval(() => {
            if (!bayatRef.current && Date.now() - sonOlayZamaniRef.current > BAYAT_ESIK_MS) {
                bayatRef.current = true;
                sinyaliSifirla();
            }
        }, 1000);

        return () => {
            clearInterval(bayatKontrol);
            abonelikler.forEach((a) => a.remove());
            stopScanning();
        };
    }, [iosMu, beaconUuid, beaconSayisi, b3Guncelle, sinyaliSifirla]);

    // Arka plandan dönüşte durum yenilenir, bayat değerler temizlenir
    useEffect(() => {
        if (!iosMu || !tarayiciMevcut) return;
        const abone = AppState.addEventListener('change', (durum) => {
            if (durum !== 'active') return;
            sonOlayZamaniRef.current = Date.now();
            bayatRef.current = false;
            sinyaliSifirla();
            const d = durumuAl();
            if (d) setTarayiciDurumu(d);
        });
        return () => abone.remove();
    }, [iosMu, sinyaliSifirla]);

    return { anlikRssi, tarayiciDurumu, tarayiciHatasi, b3FiltreSonucu, rssiOku, simuleRssiYaz };
}