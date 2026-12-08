import { MIN_RSSI, noktaKoordinati } from '../data/koridorHaritasi';
import { KayitSatiri } from './kalicilik';

const UTF8_BOM = '\uFEFF';

export function csvIcerigiUret(kayitlar: KayitSatiri[], beaconSayisi: number): string {
    const beaconAdlari = Array.from({ length: beaconSayisi }, (_, i) => `B${i + 1}`);

    const baslik = [
        'timestamp', 'mod', 'nokta_id', 'yon', 'oturum', 'ornek_no', 'waypoint',
        'kaynak', 'bayat', 'x_m', 'y_m',
        ...beaconAdlari,
    ].join(',');

    const satirlar = kayitlar.map((k) => {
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

export function csvIcerigiCozumle(hamMetin: string): KayitSatiri[] {
    const temiz = hamMetin.replace(/^\uFEFF/, '').trim();
    const satirlar = temiz.split(/\r?\n/).filter((s) => s.trim().length > 0);
    if (satirlar.length < 2) return [];

    const basliklar = satirlar[0].split(',').map((b) => b.trim());
    const idx = (ad: string) => basliklar.indexOf(ad);

    const iTimestamp = idx('timestamp');
    const iMod = idx('mod');
    const iNoktaId = idx('nokta_id');
    const iYon = idx('yon');
    const iOturum = idx('oturum');
    const iOrnekNo = idx('ornek_no');
    const iWaypoint = idx('waypoint');
    const iKaynak = idx('kaynak');
    const iBayat = idx('bayat');

    const beaconSutunlari = basliklar
        .map((ad, index) => ({ ad, index }))
        .filter((s) => /^B\d+$/.test(s.ad));

    const sonuc: KayitSatiri[] = [];

    for (let i = 1; i < satirlar.length; i++) {
        const sutun = satirlar[i].split(',').map((s) => s.trim());
        if (sutun.length < 7) continue;

        const rssi: Record<string, number> = {};
        for (const b of beaconSutunlari) {
            const val = Number(sutun[b.index]);
            rssi[b.ad] = Number.isFinite(val) ? val : MIN_RSSI;
        }

        const kaynakHam = iKaynak >= 0 ? sutun[iKaynak] : '';
        const bayatHam = iBayat >= 0 ? sutun[iBayat] : '';

        sonuc.push({
            timestamp: sutun[iTimestamp] || new Date().toISOString(),
            mod: (sutun[iMod] as KayitSatiri['mod']) || 'REFERANS',
            noktaId: sutun[iNoktaId] || 'RP_01',
            yon: sutun[iYon] || '0°',
            oturum: Number(sutun[iOturum]) || 1,
            ornekNo: Number(sutun[iOrnekNo]) || 1,
            waypoint: iWaypoint >= 0 ? sutun[iWaypoint] : '-',
            rssi,
            kaynak: kaynakHam === 'IOS' || kaynakHam === 'SIM' ? kaynakHam : undefined,
            bayat: bayatHam === '' ? undefined : bayatHam === '1',
        });
    }

    return sonuc;
}