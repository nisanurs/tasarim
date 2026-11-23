import React, { useState, useEffect, useRef } from 'react';
import { Text, View, TouchableOpacity, ScrollView, SafeAreaView, Alert, Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { startScanning, stopScanning, addBeaconListener } from './modules/expo-ibeacon-scanner';
import { KalmanFiltresi1B, HareketliOrtalamaFiltresi } from './src/algoritmalar/filtreler';
import { CanliFiltreKarti } from './src/components/CanliFiltreKarti';
import { CanliNavigasyonEkrani } from './src/components/CanliNavigasyonEkrani';
import { referansKoordinati, simuleRssiVektoru, MIN_RSSI } from './src/data/koridorHaritasi';
import { styles } from './src/styles/Appstil';

type OlcumModu = 'REFERANS' | 'TEST' | 'DOGRULAMA' | 'YURUME';

interface KayitSatiri {
  timestamp: string;
  mod: OlcumModu;
  noktaId: string;
  yon: string;
  oturum: number;
  ornekNo: number;
  waypoint: string;
  rssi: Record<string, number>;
}

const BEACON_UUID = 'E2C56DB5-DFFB-48D2-B060-D0F5A71096E0';
const BEACON_SAYISI = 8;
const ORNEK_HEDEFI = 30;
const YURUME_UZUNLUK_M = 60;
const WAYPOINT_ARALIK_M = 6;
const MAX_WAYPOINT = YURUME_UZUNLUK_M / WAYPOINT_ARALIK_M + 1; // WP_01 (0m) ... WP_11 (60m)

const REFERANS_NOKTALARI = Array.from({ length: 54 }, (_, i) => `RP_${String(i + 1).padStart(2, '0')}`);
const TEST_NOKTALARI = Array.from({ length: 24 }, (_, i) => `TP_${String(i + 1).padStart(2, '0')}`);
const DOGRULAMA_NOKTALARI = Array.from({ length: 10 }, (_, i) => `VP_${String(i + 1).padStart(2, '0')}`);
const YONLER = ['0°', '90°', '180°', '270°'];

const bosRssi = (): Record<string, number> =>
  Object.fromEntries(Array.from({ length: BEACON_SAYISI }, (_, i) => [`B${i + 1}`, MIN_RSSI]));

// Alert.alert web'de çalışmaz; platforma uygun uyarı/onay yardımcıları
const bilgiVer = (baslik: string, mesaj: string) => {
  if (Platform.OS === 'web') (globalThis as any).alert(`${baslik}\n\n${mesaj}`);
  else Alert.alert(baslik, mesaj);
};

const onayIste = (baslik: string, mesaj: string): Promise<boolean> => {
  if (Platform.OS === 'web') return Promise.resolve((globalThis as any).confirm(`${baslik}\n\n${mesaj}`));
  return new Promise((resolve) =>
    Alert.alert(
      baslik,
      mesaj,
      [
        { text: 'İptal', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Evet', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    )
  );
};

export default function App() {
  const [aktifEkran, setAktifEkran] = useState<'NAVIGASYON' | 'VERI'>('NAVIGASYON');

  const [mod, setMod] = useState<OlcumModu>('REFERANS');
  const [seciliNoktaIndex, setSeciliNoktaIndex] = useState<number>(0);
  const [yon, setYon] = useState<string>('0°');
  const [oturum, setOturum] = useState<number>(1);
  const [kayitAktif, setKayitAktif] = useState<boolean>(false);
  const [ornekSayaci, setOrnekSayaci] = useState<number>(0);
  const [anlikRssi, setAnlikRssi] = useState<Record<string, number>>({});
  const [kayitlar, setKayitlar] = useState<KayitSatiri[]>([]);
  const [waypointSayaci, setWaypointSayaci] = useState<number>(1);

  const kalmanB3Ref = useRef(new KalmanFiltresi1B(0.1, 4));
  const hareketliOrtB3Ref = useRef(new HareketliOrtalamaFiltresi(5));
  const [b3FiltreSonucu, setB3FiltreSonucu] = useState({ ham: MIN_RSSI, ma: MIN_RSSI, kalman: MIN_RSSI });

  const canliIosRssiRef = useRef<Record<string, number>>(bosRssi());
  const ornekRef = useRef<number>(0); // Sayaç: state güncelleyicisi içinde yan etki oluşmasın diye ref
  const waypointRef = useRef<number>(1);

  const aktifNoktaListesi =
    mod === 'REFERANS' ? REFERANS_NOKTALARI : mod === 'TEST' ? TEST_NOKTALARI : DOGRULAMA_NOKTALARI;
  const aktifNoktaAdi = mod === 'YURUME' ? 'YURUME_PARKURU_60M' : aktifNoktaListesi[seciliNoktaIndex] ?? aktifNoktaListesi[0];
  const efektifYon = mod === 'REFERANS' ? yon : '0°';

  // Zamanlayıcının her zaman GÜNCEL ayarları görmesi için (stale closure çözümü)
  const ayarRef = useRef({ mod, noktaId: aktifNoktaAdi, yon: efektifYon, oturum, seciliNoktaIndex });
  ayarRef.current = { mod, noktaId: aktifNoktaAdi, yon: efektifYon, oturum, seciliNoktaIndex };

  const b3FiltreleriGuncelle = (hamB3: number) => {
    if (hamB3 <= MIN_RSSI) return;
    const maDeger = hareketliOrtB3Ref.current.guncelle(hamB3);
    const kalmanDeger = kalmanB3Ref.current.guncelle(hamB3);
    setB3FiltreSonucu({ ham: hamB3, ma: Number(maDeger.toFixed(1)), kalman: Number(kalmanDeger.toFixed(1)) });
  };

  // iOS: gerçek iBeacon taraması
  useEffect(() => {
    if (Platform.OS !== 'ios') return;

    let sub: { remove: () => void } | null = null;
    try {
      startScanning(BEACON_UUID);
      sub = addBeaconListener(({ beacons }) => {
        const guncel = bosRssi();
        beacons.forEach((b) => {
          if (b.minor >= 1 && b.minor <= BEACON_SAYISI) guncel[`B${b.minor}`] = b.rssi;
        });
        canliIosRssiRef.current = guncel;
        setAnlikRssi(guncel);
        b3FiltreleriGuncelle(guncel.B3);
      });
    } catch (e) {
      bilgiVer('Tarama Hatası', 'Beacon taraması başlatılamadı. Konum/Bluetooth izinlerini kontrol edin.');
    }

    return () => {
      sub?.remove();
      stopScanning();
    };
  }, []);

  // iOS dışı: seçili noktaya göre tutarlı simülasyon (radyo haritasıyla aynı geometri)
  const rssiOku = (): Record<string, number> => {
    if (Platform.OS === 'ios') return { ...canliIosRssiRef.current };

    const a = ayarRef.current;
    let x = 3;
    let y = 0;
    if (a.mod === 'REFERANS') {
      const k = referansKoordinati(a.seciliNoktaIndex);
      x = k.x;
      y = k.y;
    } else if (a.mod === 'TEST') {
      y = a.seciliNoktaIndex * 3;
    } else if (a.mod === 'DOGRULAMA') {
      y = a.seciliNoktaIndex * 7 + 1.5;
    } else {
      y = Math.min(YURUME_UZUNLUK_M, ornekRef.current * 1.2); // ~1.2 m/s yürüyüş
    }
    return Object.fromEntries(simuleRssiVektoru(x, y).map((r, i) => [`B${i + 1}`, r]));
  };

  // Kayıt döngüsü: yalnızca kayitAktif değişince kurulur; sayaç ref'te tutulur
  useEffect(() => {
    if (!kayitAktif) return;

    const timer = setInterval(() => {
      const a = ayarRef.current;
      const okunan = rssiOku();
      if (Platform.OS !== 'ios') {
        setAnlikRssi(okunan);
        b3FiltreleriGuncelle(okunan.B3);
      }

      ornekRef.current += 1;
      const n = ornekRef.current;
      setOrnekSayaci(n);

      const yeniSatir: KayitSatiri = {
        timestamp: new Date().toISOString(),
        mod: a.mod,
        noktaId: a.noktaId,
        yon: a.yon,
        oturum: a.oturum,
        ornekNo: n,
        waypoint: '-',
        rssi: okunan,
      };
      setKayitlar((eski) => [...eski, yeniSatir]);

      if (a.mod !== 'YURUME' && n >= ORNEK_HEDEFI) setKayitAktif(false);
    }, 1000);

    return () => clearInterval(timer);
  }, [kayitAktif]);

  const kaydiBaslatDurdur = async () => {
    if (kayitAktif) {
      setKayitAktif(false);
      return;
    }

    const ayniOlcum = (k: KayitSatiri) =>
      k.mod === mod && k.noktaId === aktifNoktaAdi && k.yon === efektifYon && k.oturum === oturum;

    if (kayitlar.some(ayniOlcum)) {
      const onay = await onayIste(
        'Bu ölçüm zaten var',
        `${aktifNoktaAdi} / ${efektifYon} / Oturum ${oturum} için kayıt mevcut. Eski kayıtlar silinip yeniden ölçülsün mü?`
      );
      if (!onay) return;
      setKayitlar((eski) => eski.filter((k) => !ayniOlcum(k)));
    }

    ornekRef.current = 0;
    waypointRef.current = 1;
    setOrnekSayaci(0);
    setWaypointSayaci(1);
    setKayitAktif(true);
  };

  const waypointIsaretle = () => {
    if (waypointRef.current > MAX_WAYPOINT) {
      bilgiVer('Parkur Tamamlandı', `En fazla ${MAX_WAYPOINT} ara nokta işaretlenebilir.`);
      return;
    }
    const wp = waypointRef.current;
    const yeniSatir: KayitSatiri = {
      timestamp: new Date().toISOString(),
      mod: 'YURUME',
      noktaId: 'YURUME_PARKURU_60M',
      yon: '0°',
      oturum,
      ornekNo: ornekRef.current,
      waypoint: `WP_${String(wp).padStart(2, '0')} (${(wp - 1) * WAYPOINT_ARALIK_M}m)`,
      rssi: rssiOku(),
    };
    setKayitlar((eski) => [...eski, yeniSatir]);
    waypointRef.current = wp + 1;
    setWaypointSayaci(wp + 1);
  };

  const verileriTemizle = async () => {
    if (kayitlar.length === 0) return;
    if (await onayIste('Tüm Veriler Silinsin mi?', `${kayitlar.length} satır kalıcı olarak silinecek. CSV'yi dışa aktardınız mı?`)) {
      setKayitlar([]);
      setOrnekSayaci(0);
      ornekRef.current = 0;
    }
  };

  const csvDisaAktar = async () => {
    if (kayitlar.length === 0) {
      bilgiVer('Uyarı', 'Henüz kaydedilmiş bir ölçüm verisi yok.');
      return;
    }

    const baslik = 'timestamp,mod,nokta_id,yon,oturum,ornek_no,waypoint,B1,B2,B3,B4,B5,B6,B7,B8\n';
    const satirlar = kayitlar
      .map((k) => {
        const bDegerleri = Array.from({ length: BEACON_SAYISI }, (_, i) => k.rssi[`B${i + 1}`] ?? MIN_RSSI).join(',');
        return `${k.timestamp},${k.mod},${k.noktaId},${k.yon},${k.oturum},${k.ornekNo},${k.waypoint},${bDegerleri}`;
      })
      .join('\n');
    const csvIcerik = baslik + satirlar + '\n';
    const dosyaAdi = `aeroguide_rssi_${Date.now()}.csv`;

    try {
      if (Platform.OS === 'web') {
        const blob = new Blob([csvIcerik], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = dosyaAdi;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }

      const dosya = new File(Paths.document, dosyaAdi);
      dosya.create();
      dosya.write(csvIcerik);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(dosya.uri);
      } else {
        bilgiVer('Kaydedildi', `Dosya şuraya kaydedildi:\n${dosya.uri}`);
      }
    } catch (e) {
      bilgiVer('Dışa Aktarma Hatası', String(e));
    }
  };

  const pasif = kayitAktif && { opacity: 0.4 };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.baslik}>AeroGuide İç Mekan Navigasyon</Text>
        <Text style={styles.altBaslik}>
          6m × 72m Koridor • 8 Beacon • {Platform.OS === 'ios' ? 'iOS CoreLocation Modu' : 'Simülasyon Modu'}
        </Text>

        {/* ÜST EKRAN SEKMELERİ */}
        <View style={[styles.satir, { marginBottom: 14 }]}>
          <TouchableOpacity
            disabled={kayitAktif}
            style={[styles.secimButon, aktifEkran === 'NAVIGASYON' && styles.secimButonAktif, pasif]}
            onPress={() => setAktifEkran('NAVIGASYON')}
          >
            <Text style={[styles.secimYazi, aktifEkran === 'NAVIGASYON' && styles.secimYaziAktif]}>🧭 Canlı Navigasyon</Text>
          </TouchableOpacity>
          <TouchableOpacity
            disabled={kayitAktif}
            style={[styles.secimButon, aktifEkran === 'VERI' && styles.secimButonAktif, pasif]}
            onPress={() => setAktifEkran('VERI')}
          >
            <Text style={[styles.secimYazi, aktifEkran === 'VERI' && styles.secimYaziAktif]}>📡 Veri Toplama</Text>
          </TouchableOpacity>
        </View>

        {aktifEkran === 'NAVIGASYON' ? (
          <CanliNavigasyonEkrani canliRssiMap={anlikRssi} />
        ) : (
          <>
            {/* 1. MOD SEÇİMİ */}
            <View style={styles.kart}>
              <Text style={styles.etiket}>1. Ölçüm Modu Seçin</Text>
              <View style={styles.satir}>
                {(['REFERANS', 'TEST', 'DOGRULAMA', 'YURUME'] as OlcumModu[]).map((m) => (
                  <TouchableOpacity
                    key={m}
                    disabled={kayitAktif}
                    style={[styles.secimButon, mod === m && styles.secimButonAktif, pasif]}
                    onPress={() => {
                      setMod(m);
                      setSeciliNoktaIndex(0);
                      setOrnekSayaci(0);
                      ornekRef.current = 0;
                    }}
                  >
                    <Text style={[styles.secimYazi, mod === m && styles.secimYaziAktif]}>{m}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* 2. NOKTA SEÇİMİ */}
            {mod !== 'YURUME' && (
              <View style={styles.kart}>
                <Text style={styles.etiket}>2. Nokta Seçimi ({aktifNoktaListesi.length} Nokta)</Text>
                <View style={styles.noktaKontrol}>
                  <TouchableOpacity
                    disabled={kayitAktif}
                    style={[styles.okButon, pasif]}
                    onPress={() => setSeciliNoktaIndex((i) => Math.max(0, i - 1))}
                  >
                    <Text style={styles.okYazi}>◀ Önceki</Text>
                  </TouchableOpacity>
                  <Text style={styles.aktifNoktaYazi}>{aktifNoktaAdi}</Text>
                  <TouchableOpacity
                    disabled={kayitAktif}
                    style={[styles.okButon, pasif]}
                    onPress={() => setSeciliNoktaIndex((i) => Math.min(aktifNoktaListesi.length - 1, i + 1))}
                  >
                    <Text style={styles.okYazi}>Sonraki ▶</Text>
                  </TouchableOpacity>
                </View>

                {mod === 'REFERANS' && (
                  <>
                    <Text style={[styles.etiket, { marginTop: 12 }]}>Ölçüm Yönü (4 Yön × {ORNEK_HEDEFI} Örnek)</Text>
                    <View style={styles.satir}>
                      {YONLER.map((y) => (
                        <TouchableOpacity
                          key={y}
                          disabled={kayitAktif}
                          style={[styles.secimButon, yon === y && styles.secimButonAktif, pasif]}
                          onPress={() => setYon(y)}
                        >
                          <Text style={[styles.secimYazi, yon === y && styles.secimYaziAktif]}>{y}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                )}
              </View>
            )}

            {/* OTURUM SEÇİMİ (tüm modlar için) */}
            <View style={styles.kart}>
              <Text style={styles.etiket}>Oturum Numarası</Text>
              <View style={styles.satir}>
                {[1, 2, 3].map((o) => (
                  <TouchableOpacity
                    key={o}
                    disabled={kayitAktif}
                    style={[styles.secimButon, oturum === o && styles.secimButonAktif, pasif]}
                    onPress={() => setOturum(o)}
                  >
                    <Text style={[styles.secimYazi, oturum === o && styles.secimYaziAktif]}>Oturum {o}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* 3. KAYIT VE SAYAÇ */}
            <View style={styles.kart}>
              <Text style={styles.sayacYazi}>
                {mod === 'YURUME' ? `Süre / Örnek: ${ornekSayaci} sn` : `Örnek Sayacı: ${ornekSayaci} / ${ORNEK_HEDEFI}`}
              </Text>

              <TouchableOpacity
                style={[styles.anaButon, kayitAktif ? styles.durdurButon : styles.baslatButon]}
                onPress={kaydiBaslatDurdur}
              >
                <Text style={styles.anaButonYazi}>{kayitAktif ? '⏹ Kaydı Durdur' : '▶ Ölçümü Başlat'}</Text>
              </TouchableOpacity>

              {mod === 'YURUME' && kayitAktif && (
                <TouchableOpacity style={styles.waypointButon} onPress={waypointIsaretle}>
                  <Text style={styles.anaButonYazi}>
                    📍 Ara Noktaya Bastım (WP_{String(waypointSayaci).padStart(2, '0')} -{' '}
                    {(waypointSayaci - 1) * WAYPOINT_ARALIK_M}m)
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {/* CANLI FİLTRE TEST KARTI */}
            <CanliFiltreKarti
              beaconAdi="B3 (Minor 3)"
              ham={b3FiltreSonucu.ham}
              ma={b3FiltreSonucu.ma}
              kalman={b3FiltreSonucu.kalman}
            />

            {/* 4. CANLI BEACON RSSI */}
            <View style={styles.kart}>
              <Text style={styles.etiket}>Canlı Beacon Sinyalleri (dBm)</Text>
              <View style={styles.beaconGrid}>
                {Array.from({ length: BEACON_SAYISI }, (_, k) => k + 1).map((i) => (
                  <View key={i} style={[styles.beaconKutu, i === 3 && { borderColor: '#16a34a', borderWidth: 2 }]}>
                    <Text style={styles.beaconAd}>B{i}</Text>
                    <Text style={styles.beaconDeger}>{anlikRssi[`B${i}`] ?? '--'} dBm</Text>
                  </View>
                ))}
              </View>
            </View>

            {/* 5. DIŞA AKTARMA */}
            <View style={styles.kart}>
              <Text style={styles.etiket}>Toplam Kaydedilen Satır: {kayitlar.length}</Text>
              <TouchableOpacity disabled={kayitAktif} style={[styles.exportButon, pasif]} onPress={csvDisaAktar}>
                <Text style={styles.anaButonYazi}>📥 Verileri CSV Olarak İndir / Paylaş</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={kayitAktif}
                style={[styles.exportButon, { backgroundColor: '#dc2626', marginTop: 8 }, pasif]}
                onPress={verileriTemizle}
              >
                <Text style={styles.anaButonYazi}>🗑 Tüm Verileri Temizle</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}