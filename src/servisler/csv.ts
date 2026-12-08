import { MIN_RSSI, noktaKoordinati } from '../data/koridorHaritasi';
import { KayitSatiri } from './kalicilik';

// Excel'in UTF-8'i doğru tanıması için dosya başına BOM eklenir
const UTF8_BOM = '\uFEFF';

export function csvIcerigiUret(kayitlar: KayitSatiri[], beaconSayisi: number): string {
    const beaconAdlari = Array.from({ length: beaconSayisi }, (_, i) => `B${i + 1}`);

    const baslik = [
        'timestamp', 'mod', 'nokta_id', 'yon', 'oturum', 'ornek_no', 'waypoint',
        'kaynak', 'bayat', 'x_m', 'y_m',
        ...beaconAdlari,
    ].join(',');

    const satirlar = kayitlar.map((k) => {
        // REFERANS, TEST ve DOGRULAMA noktalarının koordinatı ayar dosyasından gelir; YURUME için boş
        const koordinat = noktaKoordinati(k.mod, k.noktaId);
        const x = koordinat ? String(koordinat.x) : '';
        const y = koordinat ? String(koordinat.y) : '';

        const rssiDegerleri = beaconAdlari.map((ad) => k.rssi[ad] ?? MIN_RSSI);
        const bayat = k.bayat === undefined ? '' : k.bayat ? 1 : 0;

        return [
            k.timestamp, k.mod, k.noktaId, k.yon, k.oturum, k.ornekNo, k.waypoint,
            k.kaynak ?? '', bayat, x, y,
            ...rssiDegerleri,
        ].join(',');
    });

    return UTF8_BOM + baslik + '\n' + satirlar.join('\n') + '\n';
}