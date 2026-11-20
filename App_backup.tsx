import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  SafeAreaView,
  Alert,
  Platform,
} from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { startScanning, stopScanning, addBeaconListener } from './modules/expo-ibeacon-scanner';

type OlcumModu = 'REFERANS' | 'TEST' | 'DOGRULAMA' | 'YURUME';

interface KayitSatiri {
  timestamp: string;
  mod: OlcumModu;
  noktaId: string;
  yon: string;
  oturum: number;
  ornekNo: number;
  waypoint: string;
  rssi: Record<string, number>; // B1..B8
}

const BEACON_UUID = 'E2C56DB5-DFFB-48D2-B060-D0F5A71096E0';
const REFERANS_NOKTALARI = Array.from({ length: 54 }, (_, i) => `RP_${String(i + 1).padStart(2, '0')}`);
const TEST_NOKTALARI = Array.from({ length: 24 }, (_, i) => `TP_${String(i + 1).padStart(2, '0')}`);
const DOGRULAMA_NOKTALARI = Array.from({ length: 10 }, (_, i) => `VP_${String(i + 1).padStart(2, '0')}`);
const YONLER = ['0°', '90°', '180°', '270°'];

export default function App() {
  const [mod, setMod] = useState<OlcumModu>('REFERANS');
  const [seciliNoktaIndex, setSeciliNoktaIndex] = useState<number>(0);
  const [yon, setYon] = useState<string>('0°');
  const [oturum, setOturum] = useState<number>(1);
  const [kayitAktif, setKayitAktif] = useState<boolean>(false);
  const [ornekSayaci, setOrnekSayaci] = useState<number>(0);
  const [anlikRssi, setAnlikRssi] = useState<Record<string, number>>({});
  const [kayitlar, setKayitlar] = useState<KayitSatiri[]>([]);
  const [waypointSayaci, setWaypointSayaci] = useState<number>(1);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const canliIosRssiRef = useRef<Record<string, number>>({
    B1: -100, B2: -100, B3: -100, B4: -100, B5: -100, B6: -100, B7: -100, B8: -100,
  });

  // Gerçek iPhone 11 (iOS Native Build) üzerinde CoreLocation dinleyicisini başlat
  useEffect(() => {
    if (Platform.OS !== 'ios') return;

    startScanning(BEACON_UUID);
    const sub = addBeaconListener(({ beacons }) => {
      const guncel: Record<string, number> = {
        B1: -100, B2: -100, B3: -100, B4: -100, B5: -100, B6: -100, B7: -100, B8: -100,
      };
      beacons.forEach((b) => {
        if (b.minor >= 1 && b.minor <= 8) {
          guncel[`B${b.minor}`] = b.rssi;
        }
      });
      canliIosRssiRef.current = guncel;
      setAnlikRssi(guncel);
    });

    return () => {
      sub.remove();
      stopScanning();
    };
  }, []);

  const aktifNoktaListesi =
    mod === 'REFERANS'
      ? REFERANS_NOKTALARI
      : mod === 'TEST'
      ? TEST_NOKTALARI
      : DOGRULAMA_NOKTALARI;

  const aktifNoktaAdi = mod === 'YURUME' ? 'YURUME_PARKURU_60M' : aktifNoktaListesi[seciliNoktaIndex] || 'RP_01';

  // iOS'ta gerçek CoreLocation verisini, Web/Laptop'ta simülasyon verisini döndürür
  const rssiOku = (): Record<string, number> => {
    if (Platform.OS === 'ios') {
      return { ...canliIosRssiRef.current };
    }

    const yeniDegerler: Record<string, number> = {};
    for (let i = 1; i <= 8; i++) {
      const beaconKonumOrani = (i - 1) * 7;
      const uzaklikFarki = Math.abs(seciliNoktaIndex - beaconKonumOrani);
      const bazRssi = -58 - uzaklikFarki * 1.4;
      const gurultu = Math.round((Math.random() - 0.5) * 6);
      yeniDegerler[`B${i}`] = Math.max(-100, Math.min(-45, Math.round(bazRssi + gurultu)));
    }
    return yeniDegerler;
  };

  useEffect(() => {
    if (kayitAktif) {
      timerRef.current = setInterval(() => {
        const okunan = rssiOku();
        if (Platform.OS !== 'ios') {
          setAnlikRssi(okunan);
        }

        setOrnekSayaci((prev) => {
          const sonraki = prev + 1;
          const yeniSatir: KayitSatiri = {
            timestamp: new Date().toISOString(),
            mod,
            noktaId: aktifNoktaAdi,
            yon: mod === 'REFERANS' ? yon : '0°',
            oturum,
            ornekNo: sonraki,
            waypoint: '-',
            rssi: okunan,
          };
          setKayitlar((eski) => [...eski, yeniSatir]);

          if (mod !== 'YURUME' && sonraki >= 30) {
            setKayitAktif(false);
            if (timerRef.current) clearInterval(timerRef.current);
          }
          return sonraki;
        });
      }, 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [kayitAktif, mod, aktifNoktaAdi, yon, oturum]);

  const kaydiBaslatDurdur = () => {
    if (!kayitAktif) {
      setOrnekSayaci(0);
      setWaypointSayaci(1);
    }
    setKayitAktif(!kayitAktif);
  };

  const waypointIsaretle = () => {
    const okunan = rssiOku();
    const yeniSatir: KayitSatiri = {
      timestamp: new Date().toISOString(),
      mod: 'YURUME',
      noktaId: 'YURUME_PARKURU_60M',
      yon: '0°',
      oturum,
      ornekNo: ornekSayaci,
      waypoint: `WP_${String(waypointSayaci).padStart(2, '0')} (${(waypointSayaci - 1) * 6}m)`,
      rssi: okunan,
    };
    setKayitlar((eski) => [...eski, yeniSatir]);
    setWaypointSayaci((w) => w + 1);
  };

  const csvDisaAktar = async () => {
    if (kayitlar.length === 0) {
      Alert.alert('Uyarı', 'Henüz kaydedilmiş bir ölçüm verisi yok.');
      return;
    }

    const baslik = 'timestamp,mod,nokta_id,yon,oturum,ornek_no,waypoint,B1,B2,B3,B4,B5,B6,B7,B8\n';
    const satirlar = kayitlar
      .map((k) => {
        const bDegerleri = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => k.rssi[`B${i}`] ?? -100).join(',');
        return `${k.timestamp},${k.mod},${k.noktaId},${k.yon},${k.oturum},${k.ornekNo},${k.waypoint},${bDegerleri}`;
      })
      .join('\n');

    const csvIcerik = baslik + satirlar;

    if (Platform.OS === 'web') {
      const blob = new Blob([csvIcerik], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `aeroguide_rssi_${Date.now()}.csv`;
      a.click();
      return;
    }

    const dosya = new File(Paths.document, `aeroguide_rssi_${Date.now()}.csv`);
    dosya.create();
    dosya.write(csvIcerik);
    await Sharing.shareAsync(dosya.uri);
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.baslik}>AeroGuide RSSI Veri Toplama</Text>
        <Text style={styles.altBaslik}>
          6m × 72m Koridor • 8 Beacon • {Platform.OS === 'ios' ? 'iOS CoreLocation Modu' : 'Web Simülasyon Modu'}
        </Text>

        {/* 1. MOD SEÇİMİ */}
        <View style={styles.kart}>
          <Text style={styles.etiket}>1. Ölçüm Modu Seçin</Text>
          <View style={styles.satir}>
            {(['REFERANS', 'TEST', 'DOGRULAMA', 'YURUME'] as OlcumModu[]).map((m) => (
              <TouchableOpacity
                key={m}
                style={[styles.secimButon, mod === m && styles.secimButonAktif]}
                onPress={() => {
                  setKayitAktif(false);
                  setMod(m);
                  setSeciliNoktaIndex(0);
                  setOrnekSayaci(0);
                }}
              >
                <Text style={[styles.secimYazi, mod === m && styles.secimYaziAktif]}>{m}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* 2. NOKTA VE YÖN SEÇİMİ */}
        {mod !== 'YURUME' && (
          <View style={styles.kart}>
            <Text style={styles.etiket}>2. Nokta Seçimi ({aktifNoktaListesi.length} Nokta)</Text>
            <View style={styles.noktaKontrol}>
              <TouchableOpacity
                style={styles.okButon}
                onPress={() => setSeciliNoktaIndex((i) => Math.max(0, i - 1))}
              >
                <Text style={styles.okYazi}>◀ Önceki</Text>
              </TouchableOpacity>
              <Text style={styles.aktifNoktaYazi}>{aktifNoktaAdi}</Text>
              <TouchableOpacity
                style={styles.okButon}
                onPress={() => setSeciliNoktaIndex((i) => Math.min(aktifNoktaListesi.length - 1, i + 1))}
              >
                <Text style={styles.okYazi}>Sonraki ▶</Text>
              </TouchableOpacity>
            </View>

            {mod === 'REFERANS' ? (
              <>
                <Text style={[styles.etiket, { marginTop: 12 }]}>Ölçüm Yönü (4 Yön × 30 Örnek)</Text>
                <View style={styles.satir}>
                  {YONLER.map((y) => (
                    <TouchableOpacity
                      key={y}
                      style={[styles.secimButon, yon === y && styles.secimButonAktif]}
                      onPress={() => setYon(y)}
                    >
                      <Text style={[styles.secimYazi, yon === y && styles.secimYaziAktif]}>{y}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            ) : (
              <>
                <Text style={[styles.etiket, { marginTop: 12 }]}>Oturum Numarası</Text>
                <View style={styles.satir}>
                  {[1, 2, 3].map((o) => (
                    <TouchableOpacity
                      key={o}
                      style={[styles.secimButon, oturum === o && styles.secimButonAktif]}
                      onPress={() => setOturum(o)}
                    >
                      <Text style={[styles.secimYazi, oturum === o && styles.secimYaziAktif]}>Oturum {o}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
          </View>
        )}

        {/* 3. KAYIT VE SAYAÇ */}
        <View style={styles.kart}>
          <Text style={styles.sayacYazi}>
            {mod === 'YURUME' ? `Süre / Örnek: ${ornekSayaci} sn` : `Örnek Sayacı: ${ornekSayaci} / 30`}
          </Text>

          <TouchableOpacity
            style={[styles.anaButon, kayitAktif ? styles.durdurButon : styles.baslatButon]}
            onPress={kaydiBaslatDurdur}
          >
            <Text style={styles.anaButonYazi}>
              {kayitAktif ? '⏹ Kaydı Durdur' : '▶ Ölçümü Başlat'}
            </Text>
          </TouchableOpacity>

          {mod === 'YURUME' && kayitAktif && (
            <TouchableOpacity style={styles.waypointButon} onPress={waypointIsaretle}>
              <Text style={styles.anaButonYazi}>
                📍 Ara Noktaya Bastım (WP_{String(waypointSayaci).padStart(2, '0')} - {(waypointSayaci - 1) * 6}m)
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* 4. CANLI BEACON RSSI EKRANI */}
        <View style={styles.kart}>
          <Text style={styles.etiket}>Canlı Beacon Sinyalleri (dBm)</Text>
          <View style={styles.beaconGrid}>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
              <View key={i} style={styles.beaconKutu}>
                <Text style={styles.beaconAd}>B{i}</Text>
                <Text style={styles.beaconDeger}>{anlikRssi[`B${i}`] ?? '--'} dBm</Text>
              </View>
            ))}
          </View>
        </View>

        {/* 5. DIŞA AKTARMA */}
        <View style={styles.kart}>
          <Text style={styles.etiket}>Toplam Kaydedilen Satır: {kayitlar.length}</Text>
          <TouchableOpacity style={styles.exportButon} onPress={csvDisaAktar}>
            <Text style={styles.anaButonYazi}>📥 Verileri CSV Olarak İndir / Paylaş</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  scroll: { padding: 16, maxWidth: 600, width: '100%', alignSelf: 'center' },
  baslik: { fontSize: 22, fontWeight: 'bold', color: '#0f172a', textAlign: 'center' },
  altBaslik: { fontSize: 13, color: '#475569', textAlign: 'center', marginBottom: 16 },
  kart: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 12, elevation: 2 },
  etiket: { fontSize: 14, fontWeight: '600', color: '#334155', marginBottom: 8 },
  satir: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  secimButon: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#e2e8f0' },
  secimButonAktif: { backgroundColor: '#2563eb' },
  secimYazi: { fontSize: 13, fontWeight: '600', color: '#1e293b' },
  secimYaziAktif: { color: '#fff' },
  noktaKontrol: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  okButon: { backgroundColor: '#e2e8f0', padding: 10, borderRadius: 8 },
  okYazi: { fontWeight: '600', color: '#0f172a' },
  aktifNoktaYazi: { fontSize: 20, fontWeight: 'bold', color: '#2563eb' },
  sayacYazi: { fontSize: 18, fontWeight: 'bold', textAlign: 'center', marginBottom: 12, color: '#0f172a' },
  anaButon: { padding: 14, borderRadius: 10, alignItems: 'center' },
  baslatButon: { backgroundColor: '#16a34a' },
  durdurButon: { backgroundColor: '#dc2626' },
  waypointButon: { backgroundColor: '#0284c7', padding: 14, borderRadius: 10, alignItems: 'center', marginTop: 10 },
  exportButon: { backgroundColor: '#7c3aed', padding: 14, borderRadius: 10, alignItems: 'center' },
  anaButonYazi: { color: '#fff', fontWeight: 'bold', fontSize: 15 },
  beaconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' },
  beaconKutu: { width: '23%', backgroundColor: '#f8fafc', padding: 8, borderRadius: 8, alignItems: 'center', borderWidth: 1, borderColor: '#cbd5e1' },
  beaconAd: { fontWeight: 'bold', color: '#0f172a' },
  beaconDeger: { fontSize: 12, color: '#dc2626', fontWeight: '600', marginTop: 2 },
});