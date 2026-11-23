import React, { useState, useEffect, useRef } from 'react';
import { Text, View, TouchableOpacity, Platform } from 'react-native';
import { KalmanFiltresi1B } from '../algoritmalar/filtreler';
import { wknnKonumBul, Koordinat } from '../algoritmalar/konumlandirma';
import { enYakinDugumuBul, dijkstraRotaBul, GrafDugumu } from '../algoritmalar/rota';
import {
  KORIDOR_DUGUMLERI,
  KORIDOR_KENARLARI,
  HEDEF_KAPILAR,
  ORNEK_RADYO_HARITASI,
  MIN_RSSI,
  simuleRssiVektoru,
} from '../data/koridorHaritasi';
import { styles } from '../styles/Appstil';

interface CanliNavigasyonProps {
  canliRssiMap: Record<string, number>;
}

const BEACON_SAYISI = 8;
const SIM_ISINMA_ADIMI = 5; // Web'de Kalman filtresinin yeni konuma oturması için
const SNAP_HISTEREZ_M = 0.75; // Düğüm değiştirmek için gereken minimum yakınlık farkı
const KONUM_YUMUSATMA = 0.5; // 0..1 (1 = yumuşatma yok)

export function CanliNavigasyonEkrani({ canliRssiMap }: CanliNavigasyonProps) {
  const [hedefId, setHedefId] = useState<string>('D19');
  const [simuleY, setSimuleY] = useState<number>(0);

  const kalmanFiltreleriRef = useRef<KalmanFiltresi1B[]>(
    Array.from({ length: BEACON_SAYISI }, () => new KalmanFiltresi1B(0.1, 4))
  );
  const yumusakKonumRef = useRef<Koordinat | null>(null);
  const aktifDugumRef = useRef<GrafDugumu | null>(null);

  const [tahminiKonum, setTahminiKonum] = useState<Koordinat>({ x: 3, y: 0 });
  const [aktifDugumId, setAktifDugumId] = useState<string>('D1');
  const [rotaYolu, setRotaYolu] = useState<string[]>([]);
  const [kalanMesafe, setKalanMesafe] = useState<number>(0);

  // Sinyal yoksa (-100) filtreyi besleme; eski durumu temizle ki bayat değer kalmasın.
  const filtrele = (ham: number[]): number[] =>
    ham.map((rssi, idx) => {
      if (rssi <= MIN_RSSI) {
        kalmanFiltreleriRef.current[idx] = new KalmanFiltresi1B(0.1, 4);
        return MIN_RSSI;
      }
      return kalmanFiltreleriRef.current[idx].guncelle(rssi);
    });

  // --- Efekt 1: Sinyal -> Kalman -> WKNN -> Snap-to-Graph (hedeften BAĞIMSIZ) ---
  useEffect(() => {
    let filtreli: number[];

    if (Platform.OS === 'ios') {
      const ham = Array.from({ length: BEACON_SAYISI }, (_, i) => canliRssiMap[`B${i + 1}`] ?? MIN_RSSI);
      filtreli = filtrele(ham);
    } else {
      filtreli = [];
      for (let t = 0; t < SIM_ISINMA_ADIMI; t++) {
        filtreli = filtrele(simuleRssiVektoru(3, simuleY));
      }
    }

    const ham = wknnKonumBul(filtreli, ORNEK_RADYO_HARITASI, 4);

    // Konum yumuşatma (EMA)
    const onceki = yumusakKonumRef.current;
    const konum: Koordinat = onceki
      ? {
        x: onceki.x + KONUM_YUMUSATMA * (ham.x - onceki.x),
        y: onceki.y + KONUM_YUMUSATMA * (ham.y - onceki.y),
      }
      : ham;
    yumusakKonumRef.current = konum;
    setTahminiKonum(konum);

    // Snap-to-graph + histerezis (iki düğüm arasında titremeyi önler)
    const enYakin = enYakinDugumuBul(konum, KORIDOR_DUGUMLERI);
    const mevcut = aktifDugumRef.current;
    let secilen = enYakin;
    if (mevcut && mevcut.id !== enYakin.id) {
      const dMevcut = Math.hypot(mevcut.x - konum.x, mevcut.y - konum.y);
      const dYeni = Math.hypot(enYakin.x - konum.x, enYakin.y - konum.y);
      if (dMevcut - dYeni <= SNAP_HISTEREZ_M) secilen = mevcut;
    }
    aktifDugumRef.current = secilen;
    setAktifDugumId(secilen.id);
  }, [canliRssiMap, simuleY]);

  // --- Efekt 2: Rota (filtreyi yeniden beslemez; sadece düğüm/hedef değişince) ---
  useEffect(() => {
    const rota = dijkstraRotaBul(aktifDugumId, hedefId, KORIDOR_DUGUMLERI, KORIDOR_KENARLARI);
    setRotaYolu(rota.yol);
    setKalanMesafe(rota.toplamMesafe);
  }, [aktifDugumId, hedefId]);

  const hedefDugum = KORIDOR_DUGUMLERI.find((d) => d.id === hedefId);
  const aktifDugum = KORIDOR_DUGUMLERI.find((d) => d.id === aktifDugumId);
  const hedefeUlasildi = aktifDugumId === hedefId;

  const yonTalimati = () => {
    if (!hedefDugum || !aktifDugum) return 'Hedef seçin';
    if (hedefeUlasildi) return `🎉 Hedefe Ulaştınız: ${hedefDugum.ad ?? hedefDugum.id}`;
    return hedefDugum.y > aktifDugum.y
      ? `⬆️ Koridor boyunca ileri yürüyün (${kalanMesafe}m kaldı)`
      : `⬇️ Koridor boyunca geri dönün (${kalanMesafe}m kaldı)`;
  };

  return (
    <View>
      {/* 1. HEDEF SEÇİMİ */}
      <View style={styles.kart}>
        <Text style={styles.etiket}>1. Hedef Biniş Kapısı / Nokta Seçin</Text>
        <View style={styles.satir}>
          {HEDEF_KAPILAR.map((kapi) => (
            <TouchableOpacity
              key={kapi.id}
              style={[styles.secimButon, hedefId === kapi.id && styles.secimButonAktif]}
              onPress={() => setHedefId(kapi.id)}
            >
              <Text style={[styles.secimYazi, hedefId === kapi.id && styles.secimYaziAktif]}>{kapi.ad}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* 2. CANLI YÖNLENDİRME */}
      <View style={[styles.kart, { borderColor: hedefeUlasildi ? '#16a34a' : '#2563eb', borderWidth: 2 }]}>
        <Text
          style={{ fontSize: 18, fontWeight: 'bold', color: hedefeUlasildi ? '#16a34a' : '#1e3a8a', marginBottom: 8 }}
        >
          {yonTalimati()}
        </Text>
        <Text style={styles.etiket}>
          Tahmini Konum: X = {tahminiKonum.x.toFixed(1)}m, Y = {tahminiKonum.y.toFixed(1)}m • En Yakın Düğüm:{' '}
          {aktifDugumId}
        </Text>
        <Text style={[styles.etiket, { marginTop: 4, color: '#475569' }]}>
          İzlenecek Rota: {rotaYolu.join(' → ')}
        </Text>
      </View>

      {/* 3. SİMÜLASYON KONTROLÜ (iOS dışı platformlar) */}
      {Platform.OS !== 'ios' && (
        <View style={styles.kart}>
          <Text style={styles.etiket}>
            Test Yürüyüş Simülatörü (Gerçek Konum: Y = {simuleY}m • Hata: {Math.abs(tahminiKonum.y - simuleY).toFixed(1)}m)
          </Text>
          <View style={styles.noktaKontrol}>
            <TouchableOpacity style={styles.okButon} onPress={() => setSimuleY((y) => Math.max(0, y - 3))}>
              <Text style={styles.okYazi}>◀ 3m Geri Git</Text>
            </TouchableOpacity>
            <Text style={styles.aktifNoktaYazi}>{simuleY} m</Text>
            <TouchableOpacity style={styles.okButon} onPress={() => setSimuleY((y) => Math.min(69, y + 3))}>
              <Text style={styles.okYazi}>3m İleri Git ▶</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 4. CANLI KORİDOR HARİTASI */}
      <View style={styles.kart}>
        <Text style={styles.etiket}>Canlı Koridor Haritası (6m × 72m)</Text>
        <View style={styles.beaconGrid}>
          {KORIDOR_DUGUMLERI.map((dugum) => {
            const kullaniciBurada = dugum.id === aktifDugumId;
            const hedefBurada = dugum.id === hedefId;
            const rotaUzerinde = rotaYolu.includes(dugum.id);

            let arkaPlan = '#f1f5f9';
            let yaziRengi = '#334155';
            if (rotaUzerinde) {
              arkaPlan = '#dbeafe';
              yaziRengi = '#1d4ed8';
            }
            if (hedefBurada) {
              arkaPlan = '#16a34a';
              yaziRengi = '#ffffff';
            }
            if (kullaniciBurada) {
              arkaPlan = '#2563eb';
              yaziRengi = '#ffffff';
            }

            return (
              <View
                key={dugum.id}
                style={[styles.beaconKutu, { backgroundColor: arkaPlan, borderColor: kullaniciBurada ? '#1e40af' : '#cbd5e1' }]}
              >
                <Text style={[styles.beaconAd, { color: yaziRengi }]}>
                  {kullaniciBurada ? '📍 SEN' : hedefBurada ? '🏁 HEDEF' : dugum.id}
                </Text>
                <Text style={[styles.beaconDeger, { color: yaziRengi, fontSize: 11 }]}>{dugum.y}m</Text>
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}