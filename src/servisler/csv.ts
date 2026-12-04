import { MIN_RSSI, referansKoordinati } from '../data/koridorHaritasi';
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
        let x = '';
        let y = '';
        if (k.mod === 'REFERANS') {
            const no = Number(k.noktaId.slice(3)); // "RP_07" -> 7
            if (Number.isInteger(no) && no >= 1) {
                const koordinat = referansKoordinati(no - 1);
                x = String(koordinat.x);
                y = String(koordinat.y);
            }
        }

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