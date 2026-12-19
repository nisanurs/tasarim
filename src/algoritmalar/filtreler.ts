import { YOK_RSSI } from './konumlandirma';

export class HareketliOrtalamaFiltresi {
    private pencereBoyutu: number; // hafızada tutulacak son geçerli ölçüm sayısı
    private sonOlcumler: number[] = [];

    constructor(pencereBoyutu: number) {
        // en az 1 kontrolü
        this.pencereBoyutu = Math.max(1, Math.floor(pencereBoyutu));
    }

    guncelle(rssi: number): number {
        if (Number.isFinite(rssi) && rssi > YOK_RSSI) {
            this.sonOlcumler.push(rssi);
            if (this.sonOlcumler.length > this.pencereBoyutu) {
                this.sonOlcumler.shift();
            }
        }
        if (this.sonOlcumler.length === 0) return rssi;

        let toplam = 0;
        for (let i = 0; i < this.sonOlcumler.length; i++) {
            toplam += this.sonOlcumler[i];
        }
        return toplam / this.sonOlcumler.length;
    }

    sifirla(): void {
        this.sonOlcumler = [];
    }
}

export class KalmanFiltresi1B {
    private surecGurultusu: number; // Q: kullanıcının hareketini ve ortam değişimini temsil eder.
    private olcumGurultusu: number; // R: büyüdükçe filtre sensöre daha az güvenir, sinyal daha çok yumuşar.
    private tahmin: number | null = null;
    private hataKovaryansi: number = 1; // Filtrenin kendi tahminine ne kadar güvendiğini tutan belirsizlik puanı.

    constructor(surecGurultusu: number, olcumGurultusu: number) {
        this.surecGurultusu = surecGurultusu;
        this.olcumGurultusu = olcumGurultusu;
    }

    guncelle(olcum: number): number {
        // Geçersiz veya kopuk (-100) ölçümde mevcut tahmini koru, belirsizliği artır
        if (!Number.isFinite(olcum) || olcum <= YOK_RSSI) {
            if (this.tahmin !== null) {
                this.hataKovaryansi += this.surecGurultusu;
                return this.tahmin;
            }
            return olcum;
        }

        if (this.tahmin === null) {
            this.tahmin = olcum;
            return olcum;
        }

        const ongorulenHata = this.hataKovaryansi + this.surecGurultusu;
        const kalmanKazanci = ongorulenHata / (ongorulenHata + this.olcumGurultusu);
        this.tahmin = this.tahmin + kalmanKazanci * (olcum - this.tahmin);
        this.hataKovaryansi = (1 - kalmanKazanci) * ongorulenHata;

        return this.tahmin;
    }

    // Beacon sinyali kaybolup geri geldiğinde bayat tahminle devam etmemek için
    sifirla(): void {
        this.tahmin = null;
        this.hataKovaryansi = 1;
    }
}

/*
 * DOSYA ÖZETİ: filtreler.ts (Sinyal Gürültü Giderme Katmanı)
 * - HareketliOrtalamaFiltresi: son N geçerli ölçümün aritmetik ortalaması alınır.
 * - KalmanFiltresi1B: önceki tahmin ile yeni ölçümü Q ve R katsayılarıyla ağırlıklandırır.
 * - Ham RSSI, konumlandırmaya girmeden önce bu sınıflardan geçirilir. Tezde filtresiz veri,
 *   hareketli ortalama ve Kalman'ın konum hatasına etkisi bu sınıflarla kıyaslanır.
 */