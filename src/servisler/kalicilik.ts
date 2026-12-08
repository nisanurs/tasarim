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
    kaynak?: 'IOS' | 'SIM';
    bayat?: boolean;
}

export interface YuklemeSonucu {
    satirlar: KayitSatiri[];
    bozukDosyaSayisi: number;
}

const KLASOR_ADI = 'aeroguide_olcumler';
const WEB_ANAHTARI = 'aeroguide_olcumler_v1';

export function olcumAnahtari(k: Pick<KayitSatiri, 'mod' | 'noktaId' | 'yon' | 'oturum'>): string {
    return `${k.mod}__${k.noktaId}__${k.yon}__${k.oturum}`.replace(/[^A-Za-z0-9_-]/g, '_');
}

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

function klasor(): Directory {
    const dizin = new Directory(Paths.document, KLASOR_ADI);
    if (!dizin.exists) dizin.create();
    return dizin;
}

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

// Dışarıdan yüklenen (CSV) satırları ölçüm anahtarına göre gruplayıp kalıcı hafızaya yazar
export function topluKayitlariYaz(satirlar: KayitSatiri[]): number {
    const gruplar = new Map<string, KayitSatiri[]>();

    for (const s of satirlar) {
        const anahtar = olcumAnahtari(s);
        const liste = gruplar.get(anahtar) ?? [];
        liste.push(s);
        gruplar.set(anahtar, liste);
    }

    for (const [anahtar, liste] of gruplar.entries()) {
        olcumuKaydet(anahtar, liste);
    }

    return gruplar.size;
}