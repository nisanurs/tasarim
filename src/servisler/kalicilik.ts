import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

export type OlcumModu = 'REFERANS' | 'TEST' | 'DOGRULAMA' | 'YURUME';

export interface KayitSatiri {
    timestamp: string;
    mod: OlcumModu;
    noktaId: string;
    yon: string;
    oturum: number;
    ornekNo: number;
    waypoint: string;
    rssi: Record<string, number>;
    kaynak?: 'IOS' | 'SIM'; // Verinin kaynağı: gerçek iBeacon taraması veya simülasyon
    bayat?: boolean;        // true: o saniye taze beacon olayı yoktu (tüm değerler -100)
}

export interface YuklemeSonucu {
    satirlar: KayitSatiri[];
    bozukDosyaSayisi: number;
}

const KLASOR_ADI = 'aeroguide_olcumler';
const WEB_ANAHTARI = 'aeroguide_olcumler_v1';

// Bir ölçümü (mod + nokta + yön + oturum) benzersiz tanımlayan dosya adı anahtarı
export function olcumAnahtari(k: Pick<KayitSatiri, 'mod' | 'noktaId' | 'yon' | 'oturum'>): string {
    return `${k.mod}__${k.noktaId}__${k.yon}__${k.oturum}`.replace(/[^A-Za-z0-9_-]/g, '_');
}

// ---------------------------------------------------------------------------
// Web (simülasyon): localStorage
// ---------------------------------------------------------------------------
function webOku(): Record<string, KayitSatiri[]> {
    try {
        const ham = (globalThis as any).localStorage?.getItem(WEB_ANAHTARI);
        return ham ? JSON.parse(ham) : {};
    } catch {
        return {};
    }
}

function webYaz(veri: Record<string, KayitSatiri[]>): void {
    (globalThis as any).localStorage?.setItem(WEB_ANAHTARI, JSON.stringify(veri));
}

// ---------------------------------------------------------------------------
// iOS / Android: ölçüm başına bir JSON dosyası
// ---------------------------------------------------------------------------
function klasor(): Directory {
    const dizin = new Directory(Paths.document, KLASOR_ADI);
    if (!dizin.exists) dizin.create();
    return dizin;
}

// Bir ölçümün tüm satırlarını (üzerine yazarak) kaydeder. Hata fırlatabilir; çağıran yakalamalı.
export function olcumuKaydet(anahtar: string, satirlar: KayitSatiri[]): void {
    if (Platform.OS === 'web') {
        const veri = webOku();
        veri[anahtar] = satirlar;
        webYaz(veri);
        return;
    }
    const dosya = new File(klasor(), `${anahtar}.json`);
    if (!dosya.exists) dosya.create();
    dosya.write(JSON.stringify(satirlar));
}

export function olcumuSil(anahtar: string): void {
    if (Platform.OS === 'web') {
        const veri = webOku();
        delete veri[anahtar];
        webYaz(veri);
        return;
    }
    const dosya = new File(klasor(), `${anahtar}.json`);
    if (dosya.exists) dosya.delete();
}

export function tumunuSil(): void {
    if (Platform.OS === 'web') {
        (globalThis as any).localStorage?.removeItem(WEB_ANAHTARI);
        return;
    }
    const dizin = new Directory(Paths.document, KLASOR_ADI);
    if (dizin.exists) dizin.delete();
}

const satirGecerliMi = (s: any): s is KayitSatiri =>
    s && typeof s.timestamp === 'string' && typeof s.noktaId === 'string' && typeof s.rssi === 'object';

// Açılışta tüm kayıtlı ölçümleri okur. Bozuk dosyalar atlanır ve sayılır.
export async function tumunuYukle(): Promise<YuklemeSonucu> {
    const tumSatirlar: KayitSatiri[] = [];
    let bozuk = 0;

    const diziyiIsle = (icerik: unknown) => {
        if (!Array.isArray(icerik)) {
            bozuk++;
            return;
        }
        for (const s of icerik) if (satirGecerliMi(s)) tumSatirlar.push(s);
    };

    if (Platform.OS === 'web') {
        Object.values(webOku()).forEach(diziyiIsle);
    } else {
        const dizin = new Directory(Paths.document, KLASOR_ADI);
        if (dizin.exists) {
            for (const oge of dizin.list()) {
                if (!(oge instanceof File) || !oge.name.endsWith('.json')) continue;
                try {
                    diziyiIsle(JSON.parse(await oge.text()));
                } catch {
                    bozuk++;
                }
            }
        }
    }

    tumSatirlar.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    return { satirlar: tumSatirlar, bozukDosyaSayisi: bozuk };
}