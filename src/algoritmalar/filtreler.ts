export class HareketliOrtalamaFiltresi {
    private pencereBoyutu: number;
    private sonOlcumler: number[] = [];

    constructor(pencereBoyutu: number) {
        // 0 veya negatif pencere NaN üretirdi; en az 1 olmalı
        this.pencereBoyutu = Math.max(1, Math.floor(pencereBoyutu));
    }

    guncelle(rssi: number): number {
        // Geçersiz (NaN/Infinity) ölçüm ortalamayı bozmasın
        if (Number.isFinite(rssi)) {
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
        // Geçersiz ölçümde mevcut tahmini koru
        if (!Number.isFinite(olcum)) return this.tahmin ?? olcum;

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
 * - HareketliOrtalamaFiltresi: son N ölçümün aritmetik ortalaması (basit, düşük maliyetli).
 * - KalmanFiltresi1B: önceki tahmin ile yeni ölçümü Q ve R katsayılarıyla ağırlıklandırır.
 * - Ham RSSI, konumlandırmaya girmeden önce bu sınıflardan geçirilir. Tezde filtresiz veri,
 *   hareketli ortalama ve Kalman'ın konum hatasına etkisi bu sınıflarla kıyaslanır.
 */