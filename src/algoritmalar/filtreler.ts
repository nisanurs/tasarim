export class HareketliOrtalamaFiltresi {
    private pencereBoyutu: number;
    private sonOlcumler: number[] = [];

    constructor(pencereBoyutu: number) {
        this.pencereBoyutu = pencereBoyutu;
    }

    guncelle(rssi: number): number {
        this.sonOlcumler.push(rssi);
        if (this.sonOlcumler.length > this.pencereBoyutu) {
            this.sonOlcumler.shift();
        }
        let toplam = 0;
        for (let i = 0; i < this.sonOlcumler.length; i++) {
            toplam = toplam + this.sonOlcumler[i];
        }
        return toplam / this.sonOlcumler.length;
    }
}

export class KalmanFiltresi1B {
    private surecGurultusu: number; //Kullanıcının hareket hızını ve ortam değişimini temsil eder.
    private olcumGurultusu: number; //Bu sayı büyüdükçe filtre sensöre daha az güvenir ve sinyali daha çok yumuşatır.
    private tahmin: number | null = null;
    private hataKovaryansi: number = 1; //Filtrenin kendi tahminine ne kadar güvendiğini (veya ne kadar yanılma payı gördüğünü) tutan belirsizlik puanıdır. Başlangıçta 1 veriyoruz; ölçümler geldikçe algoritma bunu kendi kendine günceller.

    constructor(surecGurultusu: number, olcumGurultusu: number) {
        this.surecGurultusu = surecGurultusu;
        this.olcumGurultusu = olcumGurultusu;
    }

    guncelle(olcum: number): number {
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
}


/*
 * DOSYA ÖZETİ: filtreler.ts (Sinyal Gürültü Giderme ve Yumuşatma Katmanı)
 * ----------------------------------------------------------------------
 * 1. Amaç: BLE beacon'lardan gelen ham RSSI sinyalleri kapalı ortamdaki yansımalar
 *    ve insan hareketleri nedeniyle sürekli dalgalanır. Bu dosya sinyalleri kararlı hale getirir.
 
 * 2. Hareketli Ortalama Filtresi: Son N adet ölçümü hafızada tutar ve aritmetik ortalamasını
 *    alarak ani sıçramaları törpüler (basit ve düşük işlem maliyetli bir yaklaşımdır).
 
 * 3. 1B Kalman Filtresi: Sistemin önceki tahminini ve yeni gelen ölçümü gürültü katsayılarıyla
 *    (Q ve R) ağırlıklandırarak en gerçekçi sinyal değerini dinamik olarak tahmin eder.
 
 * 4. Veri Akışı: Donanımdan okunan ham RSSI değerleri konumlandırma algoritmasına girmeden
 *    önce mutlaka bu sınıflardan geçirilir.
 
 * 5. Deneysel Rolü: Tez çalışmasında filtresiz ham veri ile Hareketli Ortalama ve Kalman
 *    filtrelerinin konum hatası üzerindeki iyileştirme etkisi bu sınıflarla kıyaslanır.
 */


