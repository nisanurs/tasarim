import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Text, View, TouchableOpacity, Platform, StyleSheet, Animated, Easing } from 'react-native';
import { Pedometer, Magnetometer } from 'expo-sensors';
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

// Sensör Füzyonu (BLE + PDR Adım Sayar + Pusula) Sabitleri
const KONUM_GUNCELLEME_MS = 1000;
const ORTALAMA_ADIM_UZUNLUGU_M = 0.68;
const BLE_FUZYON_AGIRLIGI = 0.35;
const SABIT_BLE_DUZELTME_ORANI = 0.08;
const SABIT_KILIT_ESIGI_M = 1.6;
const SNAP_HISTEREZ_M = 0.65;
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

const aciFarkiNormalize = (aci: number): number => {
  const fark = ((aci + 180) % 360 + 360) % 360 - 180;
  return fark === -180 ? 180 : fark;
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

  // Arka planda sessiz çalışan sensör durumları
  const [toplamAdim, setToplamAdim] = useState<number>(0);
  const [pedometreAktif, setPedometreAktif] = useState<boolean>(false);
  const [bagilYonelimAcisi, setBagilYonelimAcisi] = useState<number>(0);

  const hamPusulaAcisiRef = useRef<number>(0);
  const pusulaReferansAcisiRef = useRef<number | null>(null);
  const bagilYonelimRef = useRef<number>(0);
  const bekleyenAdimRef = useRef<number>(0);
  const sonOkunanAdimRef = useRef<number>(0);

  // GPU hızlandırmalı (useNativeDriver: true) akıcı konum animasyonu
  const ikonXAnim = useRef(new Animated.Value(xSol(KORIDOR_ORTA_X) - 16)).current;
  const ikonYAnim = useRef(new Animated.Value(-yAlt(0))).current;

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

  // 1. PUSULA (MAGNETOMETER) — Otomatik kalibrasyonlu, hızlı tepkili
  useEffect(() => {
    if (!aktif) {
      pusulaReferansAcisiRef.current = null;
      return;
    }
    Magnetometer.setUpdateInterval(120);
    const abonelik = Magnetometer.addListener((veri) => {
      let aci = Math.atan2(veri.y, veri.x) * (180 / Math.PI);
      aci = (aci + 360) % 360;

      const fark = aciFarkiNormalize(aci - hamPusulaAcisiRef.current);
      const yumusakHam = (hamPusulaAcisiRef.current + fark * 0.3 + 360) % 360;
      hamPusulaAcisiRef.current = yumusakHam;

      if (pusulaReferansAcisiRef.current === null) {
        pusulaReferansAcisiRef.current = yumusakHam;
      }

      const bagil = (yumusakHam - pusulaReferansAcisiRef.current + 360) % 360;
      bagilYonelimRef.current = bagil;
      setBagilYonelimAcisi(Math.round(bagil));
    });

    return () => abonelik.remove();
  }, [aktif]);

  // 2. ADIM SAYAR (PEDOMETER / PDR)
  useEffect(() => {
    if (!aktif) return;
    let abonelik: { remove: () => void } | null = null;
    sonOkunanAdimRef.current = 0;
    bekleyenAdimRef.current = 0;
    setToplamAdim(0);

    Pedometer.isAvailableAsync()
      .then((uygun) => {
        setPedometreAktif(uygun);
        if (!uygun) return;

        abonelik = Pedometer.watchStepCount((sonuc) => {
          const yeniAdimFarki = Math.max(0, sonuc.steps - sonOkunanAdimRef.current);
          sonOkunanAdimRef.current = sonuc.steps;
          if (yeniAdimFarki > 0) {
            bekleyenAdimRef.current += yeniAdimFarki;
            setToplamAdim(sonuc.steps);
          }
        });
      })
      .catch(() => setPedometreAktif(false));

    return () => {
      if (abonelik) abonelik.remove();
    };
  }, [aktif]);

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

  const ikonuKaydir = useCallback(
    (yeniKonum: { x: number; y: number }) => {
      oncekiKonumRef.current = yeniKonum;
      setTahminiKonum(yeniKonum);

      ikonXAnim.stopAnimation();
      ikonYAnim.stopAnimation();

      Animated.parallel([
        Animated.timing(ikonXAnim, {
          toValue: xSol(yeniKonum.x) - 16,
          duration: 700,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(ikonYAnim, {
          toValue: -yAlt(yeniKonum.y),
          duration: 700,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();

      // Snap-to-Graph
      let enYakin = YURUME_DUGUMLERI[0];
      let enKisaMesafe = Infinity;
      for (const d of YURUME_DUGUMLERI) {
        const mesafe = Math.hypot(yeniKonum.x - d.x, yeniKonum.y - d.y);
        if (mesafe < enKisaMesafe) {
          enKisaMesafe = mesafe;
          enYakin = d;
        }
      }

      const mevcutDugum = DUGUM_SOZLUGU[aktifDugumRef.current] ?? YURUME_DUGUMLERI[0];
      const mevcutMesafe = Math.hypot(yeniKonum.x - mevcutDugum.x, yeniKonum.y - mevcutDugum.y);

      if (enYakin.id !== mevcutDugum.id && enKisaMesafe + SNAP_HISTEREZ_M < mevcutMesafe) {
        aktifDugumRef.current = enYakin.id;
        setAktifDugumId(enYakin.id);
      }
    },
    [ikonXAnim, ikonYAnim]
  );

  // 3. SENSÖR FÜZYONU MOTORU (BLE WKNN + ADIM SAYAR PDR + PUSULA AÇISI)
  const konumuIsle = useCallback(
    (hamVektor: number[]) => {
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

      const bleKonum = wknnKonumBul(filtreliVektor, radyoHaritasiRef.current, 2);
      const bleY = bleKonum ? sinirlaAralik(bleKonum.y, 0, KORIDOR_UZUNLUK) : oncekiKonumRef.current.y;

      const onceki = oncekiKonumRef.current;
      const atilanAdim = bekleyenAdimRef.current;
      bekleyenAdimRef.current = 0;

      const radyan = (bagilYonelimRef.current * Math.PI) / 180;

      if (atilanAdim > 0) {
        const adimMesafesi = atilanAdim * ORTALAMA_ADIM_UZUNLUGU_M;
        const pdrX = onceki.x + adimMesafesi * Math.sin(radyan);
        const pdrY = onceki.y + adimMesafesi * Math.cos(radyan);

        const birlesikY = (1 - BLE_FUZYON_AGIRLIGI) * pdrY + BLE_FUZYON_AGIRLIGI * bleY;
        const birlesikX = pdrX;

        ikonuKaydir({
          x: sinirlaAralik(birlesikX, 0.35, KORIDOR_GENISLIK - 0.35),
          y: sinirlaAralik(birlesikY, 0, KORIDOR_UZUNLUK),
        });
        return;
      }

      if (!pedometreAktif && bleKonum) {
        const yumusakY = onceki.y + 0.4 * (bleY - onceki.y);
        ikonuKaydir({
          x: sinirlaAralik(bleKonum.x, 0.35, KORIDOR_GENISLIK - 0.35),
          y: sinirlaAralik(yumusakY, 0, KORIDOR_UZUNLUK),
        });
        return;
      }

      const bleSapmaY = bleY - onceki.y;
      if (Math.abs(bleSapmaY) > SABIT_KILIT_ESIGI_M) {
        const duzeltilmisY = onceki.y + bleSapmaY * SABIT_BLE_DUZELTME_ORANI;
        ikonuKaydir({
          x: onceki.x,
          y: sinirlaAralik(duzeltilmisY, 0, KORIDOR_UZUNLUK),
        });
      }
    },
    [ikonuKaydir, pedometreAktif]
  );

  // iOS: Sabit 1000ms döngüsü
  useEffect(() => {
    if (!iosMu || !aktif) return;

    const timer = setInterval(() => {
      const havuz = saniyeHavuzuRef.current;
      const medyanVektor = havuz.map((liste, i) => {
        if (liste.length > 0) {
          const med = medyanHesapla(liste);
          havuz[i] = [];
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

  // CANLI HEDEF PUSULASI + SADE YOLCU YÖN TALİMATI
  const yonTalimati = useMemo(() => {
    const hedef = DUGUM_SOZLUGU[hedefId];
    if (!hedef) {
      return { baslik: 'Hedef seçin', detay: '', pusulaAcisi: 0, hizaliMi: false, pusulaGoster: false, durumIkon: '🧭' };
    }

    const kapiAdi = hedef.ad ?? hedefId;

    if (alanDisi) {
      return {
        baslik: 'Koridor alanı dışındasınız',
        detay: 'Lütfen koridor içine geri dönün.',
        pusulaAcisi: 0,
        hizaliMi: false,
        pusulaGoster: false,
        durumIkon: '🚧',
      };
    }

    // Kullanıcının mevcut konumundan seçili kapıya olan bağıl açı:
    // 0° = Tam karşısı (yukarı), -90° = Sol, +90° = Sağ, ±180° = Tam arkası
    const dx = hedef.x - tahminiKonum.x;
    const dy = hedef.y - tahminiKonum.y;
    const hedefAcisi = (Math.atan2(dx, dy) * (180 / Math.PI) + 360) % 360;
    const donusFarki = aciFarkiNormalize(hedefAcisi - bagilYonelimAcisi);
    const hizaliMi = Math.abs(donusFarki) <= 25;

    if (ulasildi) {
      let yonTaraf = 'önünüzde';
      if (Math.abs(donusFarki) > 135) yonTaraf = 'hemen arkanızda';
      else if (donusFarki < -35) yonTaraf = 'solunuzda';
      else if (donusFarki > 35) yonTaraf = 'sağınızda';

      return {
        baslik: 'Hedefe ulaştınız!',
        detay: `${kapiAdi} kapısı ${yonTaraf}.`,
        pusulaAcisi: donusFarki,
        hizaliMi: true,
        pusulaGoster: true,
        durumIkon: '🎉',
      };
    }

    if (!rotaVar) {
      return {
        baslik: 'Rota bulunamadı',
        detay: 'Hedefe giden bir yol hesaplanamadı.',
        pusulaAcisi: 0,
        hizaliMi: false,
        pusulaGoster: false,
        durumIkon: '⚠️',
      };
    }

    const sureSn = Math.round(kalanMesafe / YURUME_HIZI_MS);
    const detayMetni = `${kapiAdi} noktasına ${kalanMesafe.toFixed(0)} m (~${sureSn} sn)`;

    if (Math.abs(donusFarki) >= 135) {
      return {
        baslik: 'Arkanıza dönün',
        detay: detayMetni,
        pusulaAcisi: donusFarki,
        hizaliMi: false,
        pusulaGoster: true,
        durumIkon: '🔄',
      };
    }

    if (donusFarki <= -30) {
      return {
        baslik: 'Sola dönün',
        detay: detayMetni,
        pusulaAcisi: donusFarki,
        hizaliMi: false,
        pusulaGoster: true,
        durumIkon: '⬅️',
      };
    }

    if (donusFarki >= 30) {
      return {
        baslik: 'Sağa dönün',
        detay: detayMetni,
        pusulaAcisi: donusFarki,
        hizaliMi: false,
        pusulaGoster: true,
        durumIkon: '➡️',
      };
    }

    return {
      baslik: 'Doğru yöndesiniz, düz yürüyün',
      detay: detayMetni,
      pusulaAcisi: donusFarki,
      hizaliMi: true,
      pusulaGoster: true,
      durumIkon: '⬆️',
    };
  }, [hedefId, tahminiKonum, bagilYonelimAcisi, ulasildi, alanDisi, rotaVar, kalanMesafe]);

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
        : { metin: 'Navigasyon Aktif', ton: 'basarili' };

  const radarScale = radarAnim.interpolate({ inputRange: [0, 1], outputRange: [0.8, 2.2] });
  const radarOpacity = radarAnim.interpolate({ inputRange: [0, 1], outputRange: [0.65, 0] });

  return (
    <View>
      {/* ÜST NAVİGASYON HUD KARTI + CANLI HEDEF PUSULASI */}
      <View
        style={[
          stil.yonKart,
          yonTalimati.hizaliMi && !alanDisi && stil.yonKartHizali,
          ulasildi && stil.yonKartUlasti,
          alanDisi && stil.yonKartUyari,
        ]}
      >
        <View style={stil.yonUstSatir}>
          <DurumRozeti metin={durumRozeti.metin} ton={durumRozeti.ton} />
          <DurumRozeti
            metin={radyoHaritasiOlculen ? 'Saha Haritası' : 'Teorik Model'}
            ton={radyoHaritasiOlculen ? 'basarili' : 'uyari'}
          />
        </View>

        <View style={stil.yonGovde}>
          {/* Telefona göre gerçek zamanlı hedefe dönen canlı pusula halkası */}
          <View
            style={[
              stil.pusulaHalka,
              yonTalimati.hizaliMi && stil.pusulaHalkaHizali,
            ]}
          >
            {yonTalimati.pusulaGoster ? (
              <View
                style={[
                  stil.pusulaIbresiKapsayici,
                  { transform: [{ rotate: `${yonTalimati.pusulaAcisi}deg` }] },
                ]}
              >
                <View style={[stil.pusulaOkUcu, yonTalimati.hizaliMi && stil.pusulaOkUcuHizali]} />
                <View style={[stil.pusulaOkGovde, yonTalimati.hizaliMi && stil.pusulaOkGovdeHizali]} />
              </View>
            ) : (
              <Text style={stil.yonIkon}>{yonTalimati.durumIkon}</Text>
            )}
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
          <Text style={stil.uyariMetin}>⚠️ Sinyal zayıf, son konum korunuyor.</Text>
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
          <View style={stil.cetvelSutun}>
            {metreIsaretleri.map((m) => (
              <View key={`m_${m}`} style={[stil.cetvelIsaret, { bottom: yAlt(m) - 7 }]}>
                <Text style={stil.cetvelYazi}>{m}m</Text>
                <View style={stil.cetvelCizgi} />
              </View>
            ))}
          </View>

          <View style={stil.koridorKutu}>
            <View style={stil.solSerit} />
            <View style={stil.sagSerit} />

            {metreIsaretleri.map((m) => (
              <View key={`grid_${m}`} style={[stil.yatayIzgara, { bottom: yAlt(m) }]} />
            ))}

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

            {/* Kapılar */}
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

            {/* GPU Hızlandırmalı ve Yönüyle Dönen Kullanıcı Konumu */}
            <Animated.View
              style={[
                stil.kullaniciKapsayici,
                {
                  left: 0,
                  bottom: -16,
                  transform: [{ translateX: ikonXAnim }, { translateY: ikonYAnim }],
                },
              ]}
            >
              <Animated.View
                style={[
                  stil.radarHale,
                  { transform: [{ scale: radarScale }], opacity: radarOpacity },
                ]}
              />
              <View
                style={[
                  stil.kullaniciNokta,
                  alanDisi && { backgroundColor: '#f59e0b' },
                  { transform: [{ rotate: `${bagilYonelimAcisi}deg` }] },
                ]}
              >
                <Text style={stil.kullaniciYonOk}>▲</Text>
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

      {/* TEKNİK AYRINTILAR (Varsayılan olarak kapalı; istenirse açılır) */}
      <View style={ortak.kart}>
        <TouchableOpacity style={ortak.gelismisTetik} onPress={() => setAyrintiAcik((a) => !a)}>
          <Text style={ortak.gelismisYazi}>Teknik ayrıntılar</Text>
          <Text style={ortak.gelismisYazi}>{ayrintiAcik ? '▲' : '▼'}</Text>
        </TouchableOpacity>
        {ayrintiAcik && (
          <View style={{ marginTop: 8 }}>
            <Text style={ortak.etiket}>Tahmini konum & Sensörler</Text>
            <Text style={stil.ayrintiYazi}>
              X: {tahminiKonum.x.toFixed(1)} m · Y: {tahminiKonum.y.toFixed(1)} m · Düğüm: {aktifDugumId}
            </Text>
            <Text style={stil.ayrintiYazi}>
              Pedometre: {pedometreAktif ? `Aktif (${toplamAdim} adım)` : 'Desteklenmiyor'} · Yönelim: {bagilYonelimAcisi}°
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
  yonKartHizali: { backgroundColor: '#0f4c5c', borderColor: '#14b8a6' },
  yonKartUlasti: { backgroundColor: '#14532d', borderColor: '#15803d' },
  yonKartUyari: { backgroundColor: '#78350f', borderColor: '#b45309' },
  yonUstSatir: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  yonGovde: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 14 },

  // Canlı dönen hedef pusulası stilleri
  pusulaHalka: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    borderWidth: 2.5,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pusulaHalkaHizali: {
    borderColor: '#34d399',
    backgroundColor: 'rgba(16, 185, 129, 0.22)',
  },
  pusulaIbresiKapsayici: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pusulaOkUcu: {
    width: 0,
    height: 0,
    borderLeftWidth: 9,
    borderRightWidth: 9,
    borderBottomWidth: 15,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: '#ffffff',
  },
  pusulaOkUcuHizali: {
    borderBottomColor: '#6ee7b7',
  },
  pusulaOkGovde: {
    width: 5,
    height: 13,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
    marginTop: -1,
  },
  pusulaOkGovdeHizali: {
    backgroundColor: '#6ee7b7',
  },

  yonIkon: { fontSize: 28 },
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