import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Text, View, TouchableOpacity, Platform, StyleSheet, Animated, Easing } from 'react-native';
import { KalmanFiltresi1B } from '../algoritmalar/filtreler';
import { ReferansNoktasi, wknnKonumBul } from '../algoritmalar/konumlandirma';
import { dijkstraRotaBul, GrafDugumu } from '../algoritmalar/rota';
import {
  BEACON_KOORDINATLARI,
  BEACON_SAYISI,
  KORIDOR_DUGUMLERI,
  KORIDOR_KENARLARI,
  HEDEF_KAPILAR,
  KORIDOR_GENISLIK,
  KORIDOR_UZUNLUK,
  KORIDOR_ORTA_X,
  MIN_RSSI,
  simuleRssiVektoru,
  ORNEK_RADYO_HARITASI,
} from '../data/koridorHaritasi';
import { RENK, styles as ortak } from '../styles/Appstil';
import { DurumRozeti, RozetTonu } from './DurumRozeti';

interface Props {
  canliRssiMap: Record<string, number>;
  aktif?: boolean;
  radyoHaritasi?: ReferansNoktasi[];
  radyoHaritasiOlculen?: boolean;
}

const HARITA_GENISLIK_PX = 216;
const HARITA_YUKSEKLIK_PX = Math.min(460, Math.round((HARITA_GENISLIK_PX * KORIDOR_UZUNLUK) / KORIDOR_GENISLIK));

// Sabit zaman adımlı hareket ve zıplama engelleme sabitleri
const KONUM_GUNCELLEME_MS = 1000; // İkon konumu saniyede 1 kez, o saniyenin ortalamasıyla güncellenir
const MAKS_ADIM_M = 0.85;         // 1 saniyede en fazla 0.85 m hareket edebilir (ışınlanma imkansız)
const KONUM_YUMUSATMA = 0.45;     // Hedefe doğru yumuşak yaklaşma oranı
const YATAY_YUMUSATMA = 0.25;     // Sağa/sola kayma daha sakin
const OLUM_BOLGE_M = 0.25;        // 25 cm altındaki gürültü titremelerinde ikon hiç kıpırdamaz
const SNAP_HISTEREZ_M = 0.70;
const DIS_ALAN_ESIGI_DBM = -85;
const YURUME_HIZI_MS = 1.2;
const SIM_ADIM_M = 3;
const SIM_TIK_MS = 500;

const DUGUM_SOZLUGU: Record<string, GrafDugumu> = Object.fromEntries(
  KORIDOR_DUGUMLERI.map((d) => [d.id, d])
);

const YURUME_DUGUMLERI = KORIDOR_DUGUMLERI.filter((d) => !d.id.startsWith('KAPI_'));

const xSol = (x: number) => (x / KORIDOR_GENISLIK) * HARITA_GENISLIK_PX;
const yAlt = (y: number) => (y / KORIDOR_UZUNLUK) * HARITA_YUKSEKLIK_PX;
const kisaAd = (d: GrafDugumu) => (d.ad ?? d.id).split(' (')[0];
const sinirlaAralik = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const medyanHesapla = (dizi: number[]): number => {
  const sirali = [...dizi].sort((a, b) => a - b);
  const orta = Math.floor(sirali.length / 2);
  return sirali.length % 2 !== 0 ? sirali[orta] : (sirali[orta - 1] + sirali[orta]) / 2;
};

export const CanliNavigasyonEkrani: React.FC<Props> = ({
  canliRssiMap,
  aktif = true,
  radyoHaritasi,
  radyoHaritasiOlculen = false,
}) => {
  const iosMu = Platform.OS === 'ios';

  const [simuleY, setSimuleY] = useState<number>(0);
  const [simuleX, setSimuleX] = useState<number>(KORIDOR_ORTA_X);
  const simuleYRef = useRef<number>(0);
  const simuleXRef = useRef<number>(KORIDOR_ORTA_X);
  const [otomatikYuru, setOtomatikYuru] = useState<boolean>(false);

  const [hedefId, setHedefId] = useState<string>(HEDEF_KAPILAR[1]?.id ?? HEDEF_KAPILAR[0]?.id ?? 'D1');
  const [tahminiKonum, setTahminiKonum] = useState<{ x: number; y: number }>({ x: KORIDOR_ORTA_X, y: 0 });
  const [aktifDugumId, setAktifDugumId] = useState<string>('D1');
  const [sinyalYok, setSinyalYok] = useState<boolean>(false);
  const [alanDisi, setAlanDisi] = useState<boolean>(false);
  const [ayrintiAcik, setAyrintiAcik] = useState<boolean>(false);

  // İkonun harita üzerindeki piksel koordinatlarını animasyonla kaydır (zıplamayı görsel olarak da yok eder)
  const ikonLeftAnim = useRef(new Animated.Value(xSol(KORIDOR_ORTA_X) - 16)).current;
  const ikonBottomAnim = useRef(new Animated.Value(yAlt(0) - 16)).current;

  const radarAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(radarAnim, {
          toValue: 1,
          duration: 1400,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(radarAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [radarAnim]);

  // 1 saniyelik pencere içinde gelen tüm RSSI okumalarını biriktiren havuz
  const saniyeHavuzuRef = useRef<number[][]>(Array.from({ length: BEACON_SAYISI }, () => []));
  const sonRssiMapRef = useRef<Record<string, number>>({});
  const kalmanFiltreleriRef = useRef<KalmanFiltresi1B[]>(
    Array.from({ length: BEACON_SAYISI }, () => new KalmanFiltresi1B(0.2, 4.0))
  );
  const oncekiKonumRef = useRef<{ x: number; y: number }>({ x: KORIDOR_ORTA_X, y: 0 });
  const aktifDugumRef = useRef<string>('D1');

  const radyoHaritasiRef = useRef<ReferansNoktasi[]>(radyoHaritasi ?? ORNEK_RADYO_HARITASI);
  useEffect(() => {
    radyoHaritasiRef.current = radyoHaritasi ?? ORNEK_RADYO_HARITASI;
  }, [radyoHaritasi]);

  const simuleKonumAyarla = useCallback((x: number, y: number) => {
    simuleXRef.current = x;
    simuleYRef.current = y;
    setSimuleX(x);
    setSimuleY(y);
  }, []);

  useEffect(() => {
    if (aktif) {
      kalmanFiltreleriRef.current.forEach((f) => f.sifirla());
      saniyeHavuzuRef.current = Array.from({ length: BEACON_SAYISI }, () => []);
    }
  }, [aktif]);

  // Gelen her BLE olayını sadece havuza ekle; ekrandaki ikonu doğrudan oynatma!
  useEffect(() => {
    if (!iosMu || !aktif) return;
    sonRssiMapRef.current = canliRssiMap;
    for (let i = 0; i < BEACON_SAYISI; i++) {
      const val = canliRssiMap[`B${i + 1}`];
      if (val !== undefined && val > MIN_RSSI) {
        saniyeHavuzuRef.current[i].push(val);
      }
    }
  }, [iosMu, aktif, canliRssiMap]);

  const konumuIsle = useCallback(
    (hamVektor: number[]) => {
      // 1. 1B Kalman Filtresi
      const filtreliVektor = hamVektor.map((r, i) => {
        if (r <= MIN_RSSI) {
          kalmanFiltreleriRef.current[i].sifirla();
          return MIN_RSSI;
        }
        return kalmanFiltreleriRef.current[i].guncelle(r);
      });

      const gecerliSinyaller = filtreliVektor.filter((r) => r > MIN_RSSI);
      const enGucluRssi = gecerliSinyaller.length > 0 ? Math.max(...gecerliSinyaller) : MIN_RSSI;
      setAlanDisi(enGucluRssi < DIS_ALAN_ESIGI_DBM);

      // 2. WKNN (K=2)
      const hamKonum = wknnKonumBul(filtreliVektor, radyoHaritasiRef.current, 2);
      if (!hamKonum) return;

      // 3. Sağa-sola (X) yumuşak kestirim
      let hedefX = KORIDOR_ORTA_X;
      const solDegerler = [filtreliVektor[0], filtreliVektor[2]].filter((v) => v !== undefined && v > MIN_RSSI);
      const sagDeger = filtreliVektor[1];
      if (solDegerler.length > 0 && sagDeger !== undefined && sagDeger > MIN_RSSI) {
        const solMaks = Math.max(...solDegerler);
        const yatayFark = sinirlaAralik(sagDeger - solMaks, -8, 8);
        hedefX = sinirlaAralik(KORIDOR_ORTA_X + yatayFark * 0.12, 0.45, KORIDOR_GENISLIK - 0.45);
      }

      const hedefY = sinirlaAralik(hamKonum.y, 0, KORIDOR_UZUNLUK);

      // 4. EMA + Ölü Bölge + Saniye Başına Maksimum 0.85m Adım Kilidi
      const onceki = oncekiKonumRef.current;
      const istenenY = onceki.y + KONUM_YUMUSATMA * (hedefY - onceki.y);
      const istenenX = onceki.x + YATAY_YUMUSATMA * (hedefX - onceki.x);

      const farkX = istenenX - onceki.x;
      const farkY = istenenY - onceki.y;
      const toplamMesafe = Math.hypot(farkX, farkY);

      if (toplamMesafe < OLUM_BOLGE_M) return;

      const olcek = toplamMesafe > MAKS_ADIM_M ? MAKS_ADIM_M / toplamMesafe : 1;

      const yumusakKonum = {
        x: sinirlaAralik(onceki.x + farkX * olcek, 0.4, KORIDOR_GENISLIK - 0.4),
        y: sinirlaAralik(onceki.y + farkY * olcek, 0, KORIDOR_UZUNLUK),
      };
      oncekiKonumRef.current = yumusakKonum;
      setTahminiKonum(yumusakKonum);

      // İkonu 850ms sürede yeni konuma yağ gibi kaydır
      Animated.parallel([
        Animated.timing(ikonLeftAnim, {
          toValue: xSol(yumusakKonum.x) - 16,
          duration: 850,
          easing: Easing.out(Easing.quad),
          useNativeDriver: false,
        }),
        Animated.timing(ikonBottomAnim, {
          toValue: yAlt(yumusakKonum.y) - 16,
          duration: 850,
          easing: Easing.out(Easing.quad),
          useNativeDriver: false,
        }),
      ]).start();

      // 5. Snap-to-Graph
      let enYakin = YURUME_DUGUMLERI[0];
      let enKisaMesafe = Infinity;
      for (const d of YURUME_DUGUMLERI) {
        const mesafe = Math.hypot(yumusakKonum.x - d.x, yumusakKonum.y - d.y);
        if (mesafe < enKisaMesafe) {
          enKisaMesafe = mesafe;
          enYakin = d;
        }
      }

      const mevcutDugum = DUGUM_SOZLUGU[aktifDugumRef.current] ?? YURUME_DUGUMLERI[0];
      const mevcutMesafe = Math.hypot(yumusakKonum.x - mevcutDugum.x, yumusakKonum.y - mevcutDugum.y);

      if (enYakin.id !== mevcutDugum.id && enKisaMesafe + SNAP_HISTEREZ_M < mevcutMesafe) {
        aktifDugumRef.current = enYakin.id;
        setAktifDugumId(enYakin.id);
      }
    },
    [ikonLeftAnim, ikonBottomAnim]
  );

  // iOS: Sabit 1000ms döngüsü — o 1 saniyede biriken okumaların medyanını alıp ikonu kaydırır
  useEffect(() => {
    if (!iosMu || !aktif) return;

    const timer = setInterval(() => {
      const havuz = saniyeHavuzuRef.current;
      const medyanVektor = havuz.map((liste, i) => {
        if (liste.length > 0) {
          const med = medyanHesapla(liste);
          havuz[i] = []; // Havuzu sıfırla
          return med;
        }
        return sonRssiMapRef.current[`B${i + 1}`] ?? MIN_RSSI;
      });

      if (medyanVektor.every((r) => r <= MIN_RSSI)) {
        setSinyalYok(true);
        kalmanFiltreleriRef.current.forEach((f) => f.sifirla());
        return;
      }
      setSinyalYok(false);
      konumuIsle(medyanVektor);
    }, KONUM_GUNCELLEME_MS);

    return () => clearInterval(timer);
  }, [iosMu, aktif, konumuIsle]);

  // Web simülasyonu
  useEffect(() => {
    if (iosMu || !aktif) return;
    setSinyalYok(false);
    const timer = setInterval(() => {
      konumuIsle(simuleRssiVektoru(simuleXRef.current, simuleYRef.current, 1.0));
    }, SIM_TIK_MS);
    return () => clearInterval(timer);
  }, [iosMu, aktif, konumuIsle]);

  useEffect(() => {
    if (iosMu || !otomatikYuru) return;
    const hedefDugum = DUGUM_SOZLUGU[hedefId];
    if (!hedefDugum) return;

    const timer = setInterval(() => {
      const mevcutY = simuleYRef.current;
      const mevcutX = simuleXRef.current;
      const farkY = hedefDugum.y - mevcutY;
      const farkX = hedefDugum.x - mevcutX;
      if (Math.hypot(farkX, farkY) <= 0.6) {
        simuleKonumAyarla(hedefDugum.x, hedefDugum.y);
        setOtomatikYuru(false);
        return;
      }
      const yeniY = Math.abs(farkY) > 0.4 ? mevcutY + Math.sign(farkY) * 1.2 : hedefDugum.y;
      const yeniX = Math.abs(farkY) <= 0.5 ? mevcutX + Math.sign(farkX) * 0.6 : KORIDOR_ORTA_X;
      simuleKonumAyarla(Number(yeniX.toFixed(2)), Number(yeniY.toFixed(2)));
    }, SIM_TIK_MS);

    return () => clearInterval(timer);
  }, [iosMu, otomatikYuru, hedefId, simuleKonumAyarla]);

  const rota = useMemo(
    () => dijkstraRotaBul(aktifDugumId, hedefId, KORIDOR_DUGUMLERI, KORIDOR_KENARLARI),
    [aktifDugumId, hedefId]
  );
  const rotaYolu = rota.yol;
  const kalanMesafe = rota.toplamMesafe;
  const rotaVar = rotaYolu.length > 0 && Number.isFinite(kalanMesafe);

  const hedefMerkezId = hedefId.replace('KAPI_', '');
  const ulasildi = !alanDisi && (aktifDugumId === hedefMerkezId || aktifDugumId === hedefId);

  const yonTalimati = useMemo(() => {
    const hedef = DUGUM_SOZLUGU[hedefId];
    if (!hedef) return { ikon: '🧭', baslik: 'Hedef seçin', detay: '', ileriMi: true };

    const kapiAdi = hedef.ad ?? hedefId;

    if (alanDisi) {
      return {
        ikon: '🚧',
        baslik: 'Harita alanı dışındasınız',
        detay: 'Koridor sınırına (0–9 m) dönün.',
        ileriMi: false,
      };
    }

    if (ulasildi) {
      const yonTaraf =
        hedef.x < KORIDOR_ORTA_X - 0.3
          ? 'solunuzda'
          : hedef.x > KORIDOR_ORTA_X + 0.3
            ? 'sağınızda'
            : 'önünüzde';
      return {
        ikon: hedef.x < KORIDOR_ORTA_X - 0.3 ? '⬅️' : hedef.x > KORIDOR_ORTA_X + 0.3 ? '➡️' : '🎉',
        baslik: 'Hedefe ulaştınız!',
        detay: `${kapiAdi} kapısı hemen ${yonTaraf}.`,
        ileriMi: true,
      };
    }

    const aktifDugum = DUGUM_SOZLUGU[aktifDugumId];
    const sonrakiDugum = rotaVar ? DUGUM_SOZLUGU[rotaYolu[1]] : undefined;
    if (!aktifDugum || !sonrakiDugum) {
      return { ikon: '⚠️', baslik: 'Rota bulunamadı', detay: 'Hedefe giden bir yol hesaplanamadı.', ileriMi: true };
    }

    const ileriMi = sonrakiDugum.y >= aktifDugum.y;
    const sureSn = Math.round(kalanMesafe / YURUME_HIZI_MS);
    return {
      ikon: ileriMi ? '⬆️' : '⬇️',
      baslik: ileriMi ? 'Koridor boyunca ileri yürüyün' : 'Geri dönüp koridorda ilerleyin',
      detay: `${kapiAdi} noktasına ${kalanMesafe.toFixed(0)} m (~${sureSn} sn)`,
      ileriMi,
    };
  }, [hedefId, aktifDugumId, ulasildi, alanDisi, rotaVar, rotaYolu, kalanMesafe]);

  const rotaSegmentleri = useMemo(() => {
    const segmentler: Array<{
      key: string;
      left: number;
      bottom: number;
      width: number;
      height: number;
      yonOk: string;
    }> = [];
    for (let i = 0; i < rotaYolu.length - 1; i++) {
      const a = DUGUM_SOZLUGU[rotaYolu[i]];
      const b = DUGUM_SOZLUGU[rotaYolu[i + 1]];
      if (!a || !b) continue;

      const x1 = xSol(a.x);
      const y1 = yAlt(a.y);
      const x2 = xSol(b.x);
      const y2 = yAlt(b.y);
      const yatay = Math.abs(x2 - x1) > Math.abs(y2 - y1);
      const yonOk = yatay ? (x2 > x1 ? '›' : '‹') : y2 > y1 ? '▲' : '▼';

      segmentler.push({
        key: `${a.id}-${b.id}`,
        left: Math.min(x1, x2) - 4,
        bottom: Math.min(y1, y2) - 4,
        width: Math.max(8, Math.abs(x2 - x1) + 8),
        height: Math.max(8, Math.abs(y2 - y1) + 8),
        yonOk,
      });
    }
    return segmentler;
  }, [rotaYolu]);

  const metreIsaretleri = useMemo(() => {
    const liste: number[] = [];
    for (let m = 0; m <= KORIDOR_UZUNLUK; m += 3) liste.push(m);
    return liste;
  }, []);

  const hedefDugumu = DUGUM_SOZLUGU[hedefId];
  const sureSn = rotaVar ? Math.round(kalanMesafe / YURUME_HIZI_MS) : 0;
  const ilerlemeYuzde = ulasildi
    ? 100
    : Math.max(8, Math.min(95, Math.round((1 - kalanMesafe / Math.max(KORIDOR_UZUNLUK, 1)) * 100)));

  const durumRozeti: { metin: string; ton: RozetTonu } = sinyalYok
    ? { metin: 'Sinyal Aranıyor', ton: 'uyari' }
    : alanDisi
      ? { metin: 'Alan Dışı', ton: 'uyari' }
      : ulasildi
        ? { metin: 'Hedefe Ulaşıldı', ton: 'basarili' }
        : { metin: 'Canlı Takip Aktif', ton: 'basarili' };

  const radarScale = radarAnim.interpolate({ inputRange: [0, 1], outputRange: [0.8, 2.2] });
  const radarOpacity = radarAnim.interpolate({ inputRange: [0, 1], outputRange: [0.65, 0] });

  return (
    <View>
      {/* ÜST NAVİGASYON HUD KARTI */}
      <View style={[stil.yonKart, ulasildi && stil.yonKartUlasti, alanDisi && stil.yonKartUyari]}>
        <View style={stil.yonUstSatir}>
          <DurumRozeti metin={durumRozeti.metin} ton={durumRozeti.ton} />
          <DurumRozeti
            metin={radyoHaritasiOlculen ? 'Saha Haritası' : 'Teorik Model'}
            ton={radyoHaritasiOlculen ? 'basarili' : 'uyari'}
          />
        </View>

        <View style={stil.yonGovde}>
          <View style={stil.yonIkonKutu}>
            <Text style={stil.yonIkon}>{yonTalimati.ikon}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={stil.yonBaslik}>{yonTalimati.baslik}</Text>
            {yonTalimati.detay !== '' && <Text style={stil.yonDetay}>{yonTalimati.detay}</Text>}
          </View>
        </View>

        <View style={stil.ilerlemeZemin}>
          <View style={[stil.ilerlemeDolgu, { width: `${ilerlemeYuzde}%` }]} />
        </View>
      </View>

      {sinyalYok && (
        <View style={stil.uyariKart}>
          <Text style={stil.uyariMetin}>⚠️ Beacon sinyali algılanamıyor, son konum korunuyor.</Text>
        </View>
      )}

      {/* ÖZET TELEMETRİ KUTULARI */}
      <View style={stil.statSatir}>
        <View style={stil.statKutu}>
          <Text style={stil.statDeger}>{rotaVar && !alanDisi ? `${kalanMesafe.toFixed(0)} m` : '--'}</Text>
          <Text style={stil.statEtiket}>Kalan Mesafe</Text>
        </View>
        <View style={stil.statKutu}>
          <Text style={stil.statDeger}>{rotaVar && !alanDisi ? `~${sureSn} sn` : '--'}</Text>
          <Text style={stil.statEtiket}>Tahmini Süre</Text>
        </View>
        <View style={stil.statKutu}>
          <Text style={stil.statDeger} numberOfLines={1}>
            {hedefDugumu ? kisaAd(hedefDugumu) : '--'}
          </Text>
          <Text style={stil.statEtiket}>Hedef Kapı</Text>
        </View>
      </View>

      {/* İNTERAKTİF TERMİNAL KORİDOR HARİTASI */}
      <View style={ortak.kart}>
        <View style={stil.haritaBaslikSatir}>
          <View>
            <Text style={ortak.kartBaslik}>Terminal Kat Planı</Text>
            <Text style={[ortak.kartAciklama, { marginTop: 2 }]}>
              {KORIDOR_GENISLIK} m × {KORIDOR_UZUNLUK} m · Kapıya dokunarak seçin
            </Text>
          </View>
          <View style={stil.koordinatHap}>
            <Text style={stil.koordinatHapYazi}>
              X:{tahminiKonum.x.toFixed(1)} Y:{tahminiKonum.y.toFixed(1)}m
            </Text>
          </View>
        </View>

        <View style={stil.haritaSahne}>
          {/* Sol Metre Cetveli */}
          <View style={stil.cetvelSutun}>
            {metreIsaretleri.map((m) => (
              <View key={`m_${m}`} style={[stil.cetvelIsaret, { bottom: yAlt(m) - 7 }]}>
                <Text style={stil.cetvelYazi}>{m}m</Text>
                <View style={stil.cetvelCizgi} />
              </View>
            ))}
          </View>

          {/* Ana Koridor Krokisi */}
          <View style={stil.koridorKutu}>
            <View style={stil.solSerit} />
            <View style={stil.sagSerit} />

            {metreIsaretleri.map((m) => (
              <View key={`grid_${m}`} style={[stil.yatayIzgara, { bottom: yAlt(m) }]} />
            ))}

            {/* Orta Yürüme Aksı */}
            <View style={stil.merkezYol}>
              {Array.from({ length: 12 }).map((_, idx) => (
                <View key={`dash_${idx}`} style={stil.yolKesik} />
              ))}
            </View>

            {/* Turkuaz Rota Segmentleri */}
            {!alanDisi &&
              rotaSegmentleri.map((seg) => (
                <View
                  key={seg.key}
                  style={[
                    stil.rotaCizgi,
                    { left: seg.left, bottom: seg.bottom, width: seg.width, height: seg.height },
                  ]}
                >
                  <Text style={stil.rotaOkYazi}>{seg.yonOk}</Text>
                </View>
              ))}

            {/* Rota Ara Düğümleri */}
            {!alanDisi &&
              rotaYolu.map((dId) => {
                const d = DUGUM_SOZLUGU[dId];
                if (!d || d.id.startsWith('KAPI_')) return null;
                return (
                  <View
                    key={`rd_${dId}`}
                    style={[stil.rotaDurak, { left: xSol(d.x) - 4, bottom: yAlt(d.y) - 4 }]}
                  />
                );
              })}

            {/* BLE Beacon Vericileri */}
            {BEACON_KOORDINATLARI.map((b, idx) => (
              <View
                key={`beacon_${idx}`}
                style={[stil.beaconNokta, { left: xSol(b.x) - 10, bottom: yAlt(b.y) - 10 }]}
              >
                <Text style={stil.beaconEtiket}>B{idx + 1}</Text>
              </View>
            ))}

            {/* Kapılar: Ana Giriş alt ortada, K1 solda, K2 sağda, K3 solda */}
            {HEDEF_KAPILAR.map((k) => {
              const secili = k.id === hedefId;
              const ortaMi = k.duvar === 'orta';
              const solDuvar = k.duvar === 'sol';
              return (
                <TouchableOpacity
                  key={`kapi_${k.id}`}
                  activeOpacity={0.8}
                  onPress={() => {
                    setHedefId(k.id);
                    setOtomatikYuru(false);
                  }}
                  style={[
                    stil.kapiKart,
                    ortaMi ? stil.kapiOrta : solDuvar ? stil.kapiSol : stil.kapiSag,
                    secili && stil.kapiKartSecili,
                    ortaMi
                      ? { left: HARITA_GENISLIK_PX / 2 - 42, bottom: -13 }
                      : solDuvar
                        ? { left: -24, bottom: yAlt(k.y) - 13 }
                        : { right: -24, bottom: yAlt(k.y) - 13 },
                  ]}
                >
                  <Text style={[stil.kapiIkon, secili && stil.kapiYaziSecili]}>🚪</Text>
                  <Text style={[stil.kapiYazi, secili && stil.kapiYaziSecili]} numberOfLines={1}>
                    {kisaAd(k)}
                  </Text>
                </TouchableOpacity>
              );
            })}

            {/* Animasyonlu Yumuşak Kullanıcı Konumu */}
            <Animated.View
              style={[
                stil.kullaniciKapsayici,
                { left: ikonLeftAnim, bottom: ikonBottomAnim },
              ]}
            >
              <Animated.View
                style={[
                  stil.radarHale,
                  { transform: [{ scale: radarScale }], opacity: radarOpacity },
                ]}
              />
              <View style={[stil.kullaniciNokta, alanDisi && { backgroundColor: '#f59e0b' }]}>
                <Text style={stil.kullaniciYonOk}>{yonTalimati.ileriMi ? '▲' : '▼'}</Text>
              </View>
            </Animated.View>
          </View>
        </View>

        <View style={stil.legendSatir}>
          <View style={stil.legendOge}>
            <View style={[stil.legendNokta, { backgroundColor: RENK.mavi }]} />
            <Text style={stil.legendYazi}>Siz</Text>
          </View>
          <View style={stil.legendOge}>
            <View style={[stil.legendNokta, { backgroundColor: RENK.ana }]} />
            <Text style={stil.legendYazi}>Rota</Text>
          </View>
          <View style={stil.legendOge}>
            <View style={[stil.legendNokta, { backgroundColor: RENK.morAcik }]} />
            <Text style={stil.legendYazi}>Beacon</Text>
          </View>
          <View style={stil.legendOge}>
            <View style={[stil.legendNokta, { backgroundColor: RENK.yesil }]} />
            <Text style={stil.legendYazi}>Seçili Kapı</Text>
          </View>
        </View>
      </View>

      {/* HEDEF KAPI SEÇİM KARTLARI */}
      <View style={ortak.kart}>
        <Text style={ortak.kartBaslik}>Hedef Kapı Seçimi</Text>
        <View style={stil.kapiGrid}>
          {HEDEF_KAPILAR.map((k) => {
            const secili = k.id === hedefId;
            const yonMetin = k.duvar === 'orta' ? '⬇ Giriş' : k.duvar === 'sol' ? '◀ Sol' : 'Sağ ▶';
            return (
              <TouchableOpacity
                key={k.id}
                style={[stil.hedefSecimKart, secili && stil.hedefSecimKartAktif]}
                onPress={() => {
                  setHedefId(k.id);
                  setOtomatikYuru(false);
                }}
              >
                <View style={stil.hedefSecimUst}>
                  <Text style={stil.hedefSecimIkon}>{secili ? '📍' : '🚪'}</Text>
                  <View style={[stil.yonBadge, secili && stil.yonBadgeAktif]}>
                    <Text style={[stil.yonBadgeYazi, secili && stil.yonBadgeYaziAktif]}>{yonMetin}</Text>
                  </View>
                </View>
                <Text style={[stil.hedefSecimAd, secili && stil.hedefSecimAdAktif]} numberOfLines={1}>
                  {k.ad}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* TEKNİK AYRINTILAR */}
      <View style={ortak.kart}>
        <TouchableOpacity style={ortak.gelismisTetik} onPress={() => setAyrintiAcik((a) => !a)}>
          <Text style={ortak.gelismisYazi}>Teknik ayrıntılar</Text>
          <Text style={ortak.gelismisYazi}>{ayrintiAcik ? '▲' : '▼'}</Text>
        </TouchableOpacity>
        {ayrintiAcik && (
          <View style={{ marginTop: 8 }}>
            <Text style={ortak.etiket}>Tahmini konum</Text>
            <Text style={stil.ayrintiYazi}>
              X: {tahminiKonum.x.toFixed(1)} m · Y: {tahminiKonum.y.toFixed(1)} m · Aktif Düğüm: {aktifDugumId}
            </Text>
            <Text style={[ortak.etiket, { marginTop: 12 }]}>Dijkstra Rotası</Text>
            <Text style={stil.ayrintiYazi}>{rotaVar ? rotaYolu.join(' → ') : 'Hesaplanamadı'}</Text>
            <Text style={[ortak.etiket, { marginTop: 12 }]}>Radyo Haritası</Text>
            <Text style={stil.ayrintiYazi}>
              {radyoHaritasiOlculen ? 'Saha ölçümlerinden üretildi' : 'Teorik model (path-loss)'} ·{' '}
              {(radyoHaritasi ?? ORNEK_RADYO_HARITASI).length} referans noktası
            </Text>
          </View>
        )}
      </View>

      {/* WEB / SİMÜLASYON KONTROLLERİ */}
      {!iosMu && (
        <View style={ortak.kart}>
          <Text style={ortak.kartBaslik}>Test modu (simülasyon)</Text>
          <Text style={[ortak.kartAciklama, { marginTop: 4, marginBottom: 12 }]}>
            Konum: X={simuleX.toFixed(1)}m, Y={simuleY.toFixed(1)}m
          </Text>
          <View style={stil.simSatir}>
            <TouchableOpacity
              style={stil.simButon}
              onPress={() => {
                setOtomatikYuru(false);
                simuleKonumAyarla(
                  simuleXRef.current,
                  Math.max(0, Number((simuleYRef.current - SIM_ADIM_M).toFixed(1)))
                );
              }}
            >
              <Text style={stil.simButonYazi}>⬇ Geri (-{SIM_ADIM_M}m)</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={stil.simButon}
              onPress={() => {
                setOtomatikYuru(false);
                simuleKonumAyarla(
                  simuleXRef.current,
                  Math.min(KORIDOR_UZUNLUK, Number((simuleYRef.current + SIM_ADIM_M).toFixed(1)))
                );
              }}
            >
              <Text style={stil.simButonYazi}>⬆ İleri (+{SIM_ADIM_M}m)</Text>
            </TouchableOpacity>
          </View>

          <View style={stil.simSatir}>
            <TouchableOpacity
              style={stil.simButon}
              onPress={() => {
                setOtomatikYuru(false);
                simuleKonumAyarla(0.4, simuleYRef.current);
              }}
            >
              <Text style={stil.simButonYazi}>⬅ Sol Duvar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={stil.simButon}
              onPress={() => {
                setOtomatikYuru(false);
                simuleKonumAyarla(KORIDOR_ORTA_X, simuleYRef.current);
              }}
            >
              <Text style={stil.simButonYazi}>⏺ Orta</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={stil.simButon}
              onPress={() => {
                setOtomatikYuru(false);
                simuleKonumAyarla(KORIDOR_GENISLIK - 0.4, simuleYRef.current);
              }}
            >
              <Text style={stil.simButonYazi}>➡ Sağ Duvar</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[stil.otoButon, otomatikYuru && stil.otoButonAktif]}
            onPress={() => setOtomatikYuru((v) => !v)}
          >
            <Text style={otomatikYuru ? stil.otoButonYaziAcik : stil.otoButonYazi}>
              {otomatikYuru ? '⏹ Yürüyüşü Durdur' : '▶ Seçili Kapıya Otomatik Yürü'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={stil.sifirlaButon}
            onPress={() => {
              setOtomatikYuru(false);
              simuleKonumAyarla(KORIDOR_ORTA_X, 0);
            }}
          >
            <Text style={stil.sifirlaYazi}>↺ Ana Girişe (0 m) Dön</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const stil = StyleSheet.create({
  yonKart: {
    backgroundColor: RENK.mor,
    borderRadius: 20,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#9d174d',
  },
  yonKartUlasti: { backgroundColor: '#14532d', borderColor: '#15803d' },
  yonKartUyari: { backgroundColor: '#78350f', borderColor: '#b45309' },
  yonUstSatir: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  yonGovde: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 14 },
  yonIkonKutu: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  yonIkon: { fontSize: 30 },
  yonBaslik: { fontSize: 18, fontWeight: '800', color: '#ffffff' },
  yonDetay: { fontSize: 13, color: 'rgba(255,255,255,0.88)', marginTop: 3 },
  ilerlemeZemin: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.2)',
    marginTop: 14,
    overflow: 'hidden',
  },
  ilerlemeDolgu: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: '#34d399',
  },

  uyariKart: {
    backgroundColor: RENK.kirmiziZemin,
    padding: 12,
    borderRadius: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(248,113,113,0.4)',
  },
  uyariMetin: { color: RENK.kirmizi, fontSize: 13, fontWeight: '600', textAlign: 'center' },

  statSatir: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  statKutu: {
    flex: 1,
    backgroundColor: RENK.kart,
    borderWidth: 1,
    borderColor: RENK.cizgi,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  statDeger: { fontSize: 17, fontWeight: '800', color: RENK.metin },
  statEtiket: { fontSize: 10, fontWeight: '700', color: RENK.metinSoluk, marginTop: 3, textTransform: 'uppercase' },

  haritaBaslikSatir: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  koordinatHap: {
    backgroundColor: RENK.kartUst,
    borderWidth: 1,
    borderColor: RENK.cizgi,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  koordinatHapYazi: { fontSize: 11, fontWeight: '800', color: RENK.ana },

  haritaSahne: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 22,
    paddingRight: 20,
  },
  cetvelSutun: {
    width: 34,
    height: HARITA_YUKSEKLIK_PX,
    position: 'relative',
    marginRight: 6,
  },
  cetvelIsaret: {
    position: 'absolute',
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  cetvelYazi: { fontSize: 10, fontWeight: '700', color: RENK.metinSoluk },
  cetvelCizgi: { width: 6, height: 1.5, backgroundColor: '#475569' },

  koridorKutu: {
    width: HARITA_GENISLIK_PX,
    height: HARITA_YUKSEKLIK_PX,
    backgroundColor: '#0b1324',
    borderWidth: 2.5,
    borderColor: '#3b5284',
    borderRadius: 14,
    position: 'relative',
  },
  solSerit: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 32,
    backgroundColor: 'rgba(30, 45, 77, 0.35)',
    borderTopLeftRadius: 11,
    borderBottomLeftRadius: 11,
  },
  sagSerit: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 32,
    backgroundColor: 'rgba(30, 45, 77, 0.35)',
    borderTopRightRadius: 11,
    borderBottomRightRadius: 11,
  },
  yatayIzgara: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(148, 163, 184, 0.12)',
  },
  merkezYol: {
    position: 'absolute',
    left: HARITA_GENISLIK_PX / 2 - 1,
    top: 8,
    bottom: 24,
    width: 2,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  yolKesik: {
    width: 2,
    height: 10,
    backgroundColor: 'rgba(148, 163, 184, 0.28)',
    borderRadius: 1,
  },

  rotaCizgi: {
    position: 'absolute',
    backgroundColor: RENK.ana,
    borderRadius: 5,
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rotaOkYazi: {
    color: '#032b27',
    fontSize: 8,
    fontWeight: '900',
  },
  rotaDurak: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#99f6e4',
    borderWidth: 1.5,
    borderColor: '#0f766e',
    zIndex: 3,
  },

  beaconNokta: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(168, 85, 247, 0.28)',
    borderWidth: 1.5,
    borderColor: RENK.morAcik,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 4,
  },
  beaconEtiket: { color: '#f3e8ff', fontSize: 8, fontWeight: '900' },

  kapiKart: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#1e293b',
    borderWidth: 1.5,
    borderColor: '#475569',
    zIndex: 5,
    maxWidth: 94,
  },
  kapiSol: { borderLeftWidth: 3, borderLeftColor: '#38bdf8' },
  kapiSag: { borderRightWidth: 3, borderRightColor: '#38bdf8' },
  kapiOrta: { borderBottomWidth: 3, borderBottomColor: '#38bdf8' },
  kapiKartSecili: {
    backgroundColor: RENK.yesil,
    borderColor: '#16a34a',
    borderLeftColor: '#dcfce7',
    borderRightColor: '#dcfce7',
    borderBottomColor: '#dcfce7',
  },
  kapiIkon: { fontSize: 10 },
  kapiYazi: { fontSize: 9, fontWeight: '800', color: '#f1f5f9' },
  kapiYaziSecili: { color: '#052e16' },

  kullaniciKapsayici: {
    position: 'absolute',
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 7,
  },
  radarHale: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: RENK.mavi,
  },
  kullaniciNokta: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: RENK.mavi,
    borderWidth: 2.5,
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kullaniciYonOk: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '900',
  },

  legendSatir: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 14,
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: RENK.cizgi,
  },
  legendOge: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendNokta: { width: 9, height: 9, borderRadius: 4.5 },
  legendYazi: { fontSize: 11, color: RENK.metinSoluk, fontWeight: '700' },

  kapiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  hedefSecimKart: {
    width: '48.5%',
    backgroundColor: RENK.kartUst,
    borderWidth: 1.5,
    borderColor: RENK.cizgi,
    borderRadius: 14,
    padding: 12,
  },
  hedefSecimKartAktif: {
    backgroundColor: 'rgba(34, 197, 94, 0.16)',
    borderColor: RENK.yesil,
  },
  hedefSecimUst: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  hedefSecimIkon: { fontSize: 18 },
  yonBadge: {
    backgroundColor: '#1e293b',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  yonBadgeAktif: { backgroundColor: RENK.yesil },
  yonBadgeYazi: { fontSize: 10, fontWeight: '800', color: '#94a3b8' },
  yonBadgeYaziAktif: { color: '#052e16' },
  hedefSecimAd: { fontSize: 13, fontWeight: '800', color: RENK.metin },
  hedefSecimAdAktif: { color: '#86efac' },

  ayrintiYazi: { fontSize: 13, color: RENK.metin, lineHeight: 19 },

  simSatir: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  simButon: {
    flex: 1,
    backgroundColor: RENK.kartUst,
    borderWidth: 1,
    borderColor: RENK.cizgi,
    padding: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  simButonYazi: { fontWeight: '700', color: RENK.metin, fontSize: 13 },
  otoButon: { backgroundColor: RENK.ana, padding: 13, borderRadius: 12, alignItems: 'center', marginBottom: 6 },
  otoButonAktif: { backgroundColor: '#dc2626' },
  otoButonYazi: { color: '#032b27', fontWeight: '800', fontSize: 13 },
  otoButonYaziAcik: { color: '#ffffff', fontWeight: '800', fontSize: 13 },
  sifirlaButon: { padding: 10, alignItems: 'center' },
  sifirlaYazi: { color: RENK.metinSoluk, fontSize: 12, fontWeight: '600' },
});