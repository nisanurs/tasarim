import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Text, View, TouchableOpacity, Platform, StyleSheet, Animated, Easing } from 'react-native';
import { Pedometer, Magnetometer, Accelerometer } from 'expo-sensors';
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

let KonumModulu: any = null;
try {
  KonumModulu = require('expo-location');
} catch {
  KonumModulu = null;
}

interface Props {
  canliRssiMap: Record<string, number>;
  aktif?: boolean;
  radyoHaritasi?: ReferansNoktasi[];
  radyoHaritasiOlculen?: boolean;
}

const GELISTIRICI_MODU = false;
// Koridorun gerçek manyetik kuzey açısı (0m -> 9m yönü) ölçülürse buraya yazılabilir;
// null bırakılırsa ilk adımda hedef kapı yönüne göre akıllı kalibrasyon yapılır.
const KORIDOR_YONELIMI_DERECE: number | null = null;

const HARITA_GENISLIK_PX = 216;
const HARITA_YUKSEKLIK_PX = Math.min(460, Math.round((HARITA_GENISLIK_PX * KORIDOR_UZUNLUK) / KORIDOR_GENISLIK));

// Sensör Füzyonu Sabitleri (Dengeli / Düşük Gecikme)
const KONUM_GUNCELLEME_MS = 750;      // 1000 -> 750 ms (daha sık güncelleme)
const ORTALAMA_ADIM_UZUNLUGU_M = 0.68;
const BLE_YUMUSATMA_ALFA = 0.55;      // 0.35 -> 0.55 (ölü bandı aşınca hızlı yakalar)
const BLE_FUZYON_AGIRLIGI = 0.45;     // 0.40 -> 0.45 (yürürken BLE düzeltmesini dengeler)
const BLE_BAYATLIK_MS = 3500;
const BLE_DURGUN_OLU_BANT_M = 0.70;   // Dururken titretmez, yürürken kilitlemez
const ILK_KONUM_ORNEK_SAYISI = 3;
const WKNN_K = 4;
const BLE_X_GUVENILIR = false;
const ADIM_DOGRULAMA_PENCERESI_MS = 4000;
const ADIM_DOGRULAMA_MIN = 1;
const YURUME_ZAMAN_ASIMI_MS = 2500;
const MERKEZE_CEKIM_ORANI = 0.04;
const KORIDOR_BOYU_SIN_ESIGI = 0.40;
const PUSULA_YUMUSATMA = 0.25;
const PUSULA_GUNCELLEME_ESIGI_DERECE = 2;
const SNAP_HISTEREZ_M = 0.55;
const DIS_ALAN_ESIGI_DBM = -88;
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

interface Vektor3 {
  x: number;
  y: number;
  z: number;
}

const vektorCarpim = (a: Vektor3, b: Vektor3): Vektor3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

const vektorNoktaCarpim = (a: Vektor3, b: Vektor3): number => a.x * b.x + a.y * b.y + a.z * b.z;

const egimDuzeltmeliAci = (ivme: Vektor3, manyetik: Vektor3): number | null => {
  const ivmeBuyuklugu = Math.hypot(ivme.x, ivme.y, ivme.z);
  if (ivmeBuyuklugu < 0.3) return null;

  const yukari: Vektor3 = { x: -ivme.x / ivmeBuyuklugu, y: -ivme.y / ivmeBuyuklugu, z: -ivme.z / ivmeBuyuklugu };
  const douRaw = vektorCarpim(manyetik, yukari);
  const douBuyuklugu = Math.hypot(douRaw.x, douRaw.y, douRaw.z);
  if (douBuyuklugu < 1e-6) return null;

  const dogu: Vektor3 = { x: douRaw.x / douBuyuklugu, y: douRaw.y / douBuyuklugu, z: douRaw.z / douBuyuklugu };
  const kuzey = vektorCarpim(yukari, dogu);

  const yatayMi = Math.abs(ivme.z / ivmeBuyuklugu) > 0.75;
  const ileri: Vektor3 = yatayMi ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: -1 };

  const aci = Math.atan2(vektorNoktaCarpim(ileri, dogu), vektorNoktaCarpim(ileri, kuzey)) * (180 / Math.PI);
  return (aci + 360) % 360;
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
  const hedefIdRef = useRef<string>(hedefId);
  useEffect(() => {
    hedefIdRef.current = hedefId;
  }, [hedefId]);

  const [tahminiKonum, setTahminiKonum] = useState<{ x: number; y: number }>({ x: KORIDOR_ORTA_X, y: 0 });
  const [aktifDugumId, setAktifDugumId] = useState<string>('D1');
  const [konumHazir, setKonumHazir] = useState<boolean>(false);
  const [sinyalYok, setSinyalYok] = useState<boolean>(false);
  const [alanDisi, setAlanDisi] = useState<boolean>(false);
  const [ayrintiAcik, setAyrintiAcik] = useState<boolean>(false);

  const [toplamAdim, setToplamAdim] = useState<number>(0);
  const [pedometreAktif, setPedometreAktif] = useState<boolean>(false);
  const [mutlakPusulaAcisi, setMutlakPusulaAcisi] = useState<number>(0);
  const [pusulaKaynagi, setPusulaKaynagi] = useState<string>('-');

  const [bagilYonelimAcisi, setBagilYonelimAcisi] = useState<number>(0);

  const hamPusulaAcisiRef = useRef<number>(0);
  const pusulaHazirRef = useRef<boolean>(false);
  const pusulaReferansAcisiRef = useRef<number | null>(KORIDOR_YONELIMI_DERECE);
  const yurumeReferansiAlindiRef = useRef<boolean>(false);
  const bagilYonelimRef = useRef<number>(0);
  const sonGosterilenYonelimRef = useRef<number>(0);

  const sonOkunanAdimRef = useRef<number>(0);
  const adimHavuzuRef = useRef<Array<{ zaman: number; adet: number }>>([]);
  const yurumeAktifRef = useRef<boolean>(false);
  const sonAdimZamaniRef = useRef<number>(0);

  const ilkKonumAlindiRef = useRef<boolean>(false);
  const ilkAdaylarRef = useRef<Array<{ x: number; y: number }>>([]);
  const bleSonKonumRef = useRef<{ x: number; y: number; zaman: number } | null>(null);
  const bleGecmisiRef = useRef<Array<{ y: number; zaman: number }>>([]);
  const alanDisiRef = useRef<boolean>(false);

  const ikonXAnim = useRef(new Animated.Value(xSol(KORIDOR_ORTA_X) - 16)).current;
  const ikonYAnim = useRef(new Animated.Value(-yAlt(0))).current;

  const ibreAnim = useRef(new Animated.Value(0)).current;
  const ibreSurekliAciRef = useRef<number>(0);

  const radarAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const dongu = Animated.loop(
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
    dongu.start();
    return () => dongu.stop();
  }, [radarAnim]);

  const saniyeHavuzuRef = useRef<number[][]>(Array.from({ length: BEACON_SAYISI }, () => []));
  const sonRssiMapRef = useRef<Record<string, number>>({});
  const sonRssiZamanRef = useRef<Record<string, number>>({});
  const kalmanFiltreleriRef = useRef<KalmanFiltresi1B[]>(
    Array.from({ length: BEACON_SAYISI }, () => new KalmanFiltresi1B(0.45, 2.2))
  );
  const oncekiKonumRef = useRef<{ x: number; y: number }>({ x: KORIDOR_ORTA_X, y: 0 });
  const aktifDugumRef = useRef<string>('D1');

  const radyoHaritasiRef = useRef<ReferansNoktasi[]>(radyoHaritasi ?? ORNEK_RADYO_HARITASI);
  useEffect(() => {
    radyoHaritasiRef.current = radyoHaritasi ?? ORNEK_RADYO_HARITASI;
  }, [radyoHaritasi]);

  // ---------------------------------------------------------------- Yönelim (pusula)
  const yonelimGuncelle = useCallback((mutlakAci: number) => {
    const fark = aciFarkiNormalize(mutlakAci - hamPusulaAcisiRef.current);
    const yumusak = pusulaHazirRef.current
      ? (hamPusulaAcisiRef.current + fark * PUSULA_YUMUSATMA + 360) % 360
      : mutlakAci;
    hamPusulaAcisiRef.current = yumusak;
    pusulaHazirRef.current = true;

    if (pusulaReferansAcisiRef.current === null) {
      pusulaReferansAcisiRef.current = yumusak;
    }

    const bagil = (yumusak - pusulaReferansAcisiRef.current + 360) % 360;
    bagilYonelimRef.current = bagil;

    if (Math.abs(aciFarkiNormalize(bagil - sonGosterilenYonelimRef.current)) >= PUSULA_GUNCELLEME_ESIGI_DERECE) {
      sonGosterilenYonelimRef.current = bagil;
      setBagilYonelimAcisi(bagil);
    }
    if (GELISTIRICI_MODU) setMutlakPusulaAcisi(Math.round(yumusak));
  }, []);

  useEffect(() => {
    if (!iosMu || !aktif) return;

    let iptal = false;
    let konumAboneligi: { remove: () => void } | null = null;
    const yedekAbonelikler: Array<{ remove: () => void }> = [];

    const yedekPusulayiBaslat = () => {
      if (iptal) return;
      setPusulaKaynagi('yedek (ivme + manyetometre)');
      let ivme: Vektor3 | null = null;
      let manyetik: Vektor3 | null = null;

      Accelerometer.setUpdateInterval(100);
      Magnetometer.setUpdateInterval(100);

      yedekAbonelikler.push(
        Accelerometer.addListener((v) => {
          ivme = ivme
            ? { x: ivme.x + 0.2 * (v.x - ivme.x), y: ivme.y + 0.2 * (v.y - ivme.y), z: ivme.z + 0.2 * (v.z - ivme.z) }
            : { x: v.x, y: v.y, z: v.z };
        })
      );
      yedekAbonelikler.push(
        Magnetometer.addListener((v) => {
          manyetik = manyetik
            ? { x: manyetik.x + 0.2 * (v.x - manyetik.x), y: manyetik.y + 0.2 * (v.y - manyetik.y), z: manyetik.z + 0.2 * (v.z - manyetik.z) }
            : { x: v.x, y: v.y, z: v.z };
          if (!ivme || !manyetik) return;
          const aci = egimDuzeltmeliAci(ivme, manyetik);
          if (aci !== null) yonelimGuncelle(aci);
        })
      );
    };

    (async () => {
      try {
        if (!KonumModulu) throw new Error('expo-location yok');
        const izin = await KonumModulu.requestForegroundPermissionsAsync();
        if (izin.status !== 'granted') throw new Error('konum izni yok');

        const abonelik = await KonumModulu.watchHeadingAsync((yonelim: { magHeading: number; trueHeading: number }) => {
          const aci = yonelim.magHeading >= 0 ? yonelim.magHeading : yonelim.trueHeading;
          if (aci >= 0) yonelimGuncelle(aci);
        });
        if (iptal) {
          abonelik.remove();
        } else {
          konumAboneligi = abonelik;
          setPusulaKaynagi('expo-location (eğim düzeltmeli)');
        }
      } catch {
        yedekPusulayiBaslat();
      }
    })();

    return () => {
      iptal = true;
      konumAboneligi?.remove();
      yedekAbonelikler.forEach((a) => a.remove());
    };
  }, [iosMu, aktif, yonelimGuncelle]);

  // ---------------------------------------------------------------- İkon animasyonu ve düğüm eşleme
  const ikonuKaydir = useCallback(
    (yeniKonum: { x: number; y: number }) => {
      oncekiKonumRef.current = yeniKonum;
      setTahminiKonum(yeniKonum);

      ikonXAnim.stopAnimation();
      ikonYAnim.stopAnimation();

      Animated.parallel([
        Animated.timing(ikonXAnim, {
          toValue: xSol(yeniKonum.x) - 16,
          duration: 300,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(ikonYAnim, {
          toValue: -yAlt(yeniKonum.y),
          duration: 300,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();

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

  // ---------------------------------------------------------------- Adım (PDR) + Pusula + BLE Füzyonu
  const adimiUygula = useCallback(
    (adet: number) => {
      if (adet <= 0) return;

      const onceki = oncekiKonumRef.current;
      const mesafe = adet * ORTALAMA_ADIM_UZUNLUGU_M;
      const radyan = (bagilYonelimRef.current * Math.PI) / 180;

      const pdrX = onceki.x + mesafe * Math.sin(radyan);
      let pdrY = onceki.y + mesafe * Math.cos(radyan);

      const ble = bleSonKonumRef.current;
      const bleTaze = ble !== null && Date.now() - ble.zaman <= BLE_BAYATLIK_MS && !alanDisiRef.current;

      // Çapraz yürürken vücut gölgelemesinin doğru çalışan pusulayı ters çevirmesini önle:
      const duzYuruyorMu = Math.abs(Math.sin(radyan)) < 0.45;
      const gecmis = bleGecmisiRef.current;
      if (duzYuruyorMu && bleTaze && ble && gecmis.length >= 2) {
        const ilkBle = gecmis[0];
        const bleFarkY = ble.y - ilkBle.y;
        const pdrFarkY = pdrY - onceki.y;
        if (Math.abs(bleFarkY) >= 2.8 && Math.sign(bleFarkY) !== Math.sign(pdrFarkY)) {
          if (pusulaReferansAcisiRef.current !== null) {
            pusulaReferansAcisiRef.current = (pusulaReferansAcisiRef.current + 180) % 360;
            const yeniBagil = (bagilYonelimRef.current + 180) % 360;
            bagilYonelimRef.current = yeniBagil;
            sonGosterilenYonelimRef.current = yeniBagil;
            setBagilYonelimAcisi(yeniBagil);
          }
          pdrY = onceki.y - mesafe * Math.cos(radyan);
        }
      }

      const birlesikY = bleTaze && ble ? (1 - BLE_FUZYON_AGIRLIGI) * pdrY + BLE_FUZYON_AGIRLIGI * ble.y : pdrY;
      let birlesikX = pdrX;

      if (Math.abs(Math.sin(radyan)) < KORIDOR_BOYU_SIN_ESIGI) {
        birlesikX += Math.min(1, MERKEZE_CEKIM_ORANI * adet) * (KORIDOR_ORTA_X - birlesikX);
      }

      ilkKonumAlindiRef.current = true;
      setKonumHazir(true);
      ikonuKaydir({
        x: sinirlaAralik(birlesikX, 0.35, KORIDOR_GENISLIK - 0.35),
        y: sinirlaAralik(birlesikY, 0, KORIDOR_UZUNLUK),
      });
    },
    [ikonuKaydir]
  );

  const adimOlayi = useCallback(
    (artis: number) => {
      const simdi = Date.now();

      if (yurumeAktifRef.current && simdi - sonAdimZamaniRef.current <= YURUME_ZAMAN_ASIMI_MS) {
        sonAdimZamaniRef.current = simdi;
        adimiUygula(artis);
        return;
      }

      yurumeAktifRef.current = false;
      adimHavuzuRef.current = adimHavuzuRef.current.filter((o) => simdi - o.zaman <= ADIM_DOGRULAMA_PENCERESI_MS);
      adimHavuzuRef.current.push({ zaman: simdi, adet: artis });
      const toplam = adimHavuzuRef.current.reduce((t, o) => t + o.adet, 0);
      if (toplam < ADIM_DOGRULAMA_MIN) return;

      yurumeAktifRef.current = true;
      sonAdimZamaniRef.current = simdi;
      adimHavuzuRef.current = [];

      // Akıllı Başlangıç Yönü Kalibrasyonu:
      // Sabit pusula açısı verilmemişse, mevcut konum ile seçili hedefin Y yönüne bakarak 0° veya 180° seçer.
      if (KORIDOR_YONELIMI_DERECE === null && !yurumeReferansiAlindiRef.current && pusulaHazirRef.current) {
        yurumeReferansiAlindiRef.current = true;
        const mevcutY = oncekiKonumRef.current.y;
        const hedefDugum = DUGUM_SOZLUGU[hedefIdRef.current];
        const hedefGeriMi = hedefDugum ? hedefDugum.y < mevcutY - 0.5 : mevcutY > KORIDOR_UZUNLUK - 2.5;
        const baslangicAcisi = hedefGeriMi ? 180 : 0;
        pusulaReferansAcisiRef.current = (hamPusulaAcisiRef.current - baslangicAcisi + 360) % 360;
        bagilYonelimRef.current = baslangicAcisi;
        sonGosterilenYonelimRef.current = baslangicAcisi;
        setBagilYonelimAcisi(baslangicAcisi);
      }

      adimiUygula(toplam);
    },
    [adimiUygula]
  );

  useEffect(() => {
    if (!iosMu || !aktif) return;

    let iptal = false;
    let abonelik: { remove: () => void } | null = null;
    sonOkunanAdimRef.current = 0;
    adimHavuzuRef.current = [];
    yurumeAktifRef.current = false;
    setToplamAdim(0);

    (async () => {
      try {
        const uygun = await Pedometer.isAvailableAsync();
        if (iptal) return;
        setPedometreAktif(uygun);
        if (!uygun) return;

        try {
          await Pedometer.requestPermissionsAsync();
        } catch { }
        if (iptal) return;

        abonelik = Pedometer.watchStepCount((sonuc) => {
          const artis = Math.max(0, sonuc.steps - sonOkunanAdimRef.current);
          sonOkunanAdimRef.current = sonuc.steps;
          if (artis <= 0) return;
          if (GELISTIRICI_MODU) setToplamAdim(sonuc.steps);
          adimOlayi(artis);
        });
      } catch {
        setPedometreAktif(false);
      }
    })();

    return () => {
      iptal = true;
      abonelik?.remove();
    };
  }, [iosMu, aktif, adimOlayi]);

  // ---------------------------------------------------------------- BLE hattı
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
    const simdi = Date.now();
    sonRssiMapRef.current = canliRssiMap;
    for (let i = 0; i < BEACON_SAYISI; i++) {
      const anahtar = `B${i + 1}`;
      const deger = canliRssiMap[anahtar];
      if (deger !== undefined && deger > MIN_RSSI) {
        saniyeHavuzuRef.current[i].push(deger);
        sonRssiZamanRef.current[anahtar] = simdi;
      }
    }
  }, [iosMu, aktif, canliRssiMap]);

  const konumuIsle = useCallback(
    (hamVektor: number[]) => {
      // Tek saniyelik kopuk pakette (-100) Kalman geçmişi sıfırlanmaz;
      // filtreler.ts içindeki koruma mevcut tahmini korur, WKNN ise MIN_RSSI değerini atlar.
      const filtreliVektor = hamVektor.map((r, i) => {
        if (r <= MIN_RSSI) {
          kalmanFiltreleriRef.current[i].guncelle(MIN_RSSI);
          return MIN_RSSI;
        }
        return kalmanFiltreleriRef.current[i].guncelle(r);
      });

      const gecerliSinyaller = filtreliVektor.filter((r) => r > MIN_RSSI);
      const enGucluRssi = gecerliSinyaller.length > 0 ? Math.max(...gecerliSinyaller) : MIN_RSSI;
      const disarida = enGucluRssi < DIS_ALAN_ESIGI_DBM;
      alanDisiRef.current = disarida;
      setAlanDisi(disarida);

      const ham = wknnKonumBul(filtreliVektor, radyoHaritasiRef.current, WKNN_K);
      if (!ham) return;

      const simdi = Date.now();
      const bleKonum = {
        x: BLE_X_GUVENILIR ? sinirlaAralik(ham.x, 0.35, KORIDOR_GENISLIK - 0.35) : KORIDOR_ORTA_X,
        y: sinirlaAralik(ham.y, 0, KORIDOR_UZUNLUK),
      };
      bleSonKonumRef.current = { ...bleKonum, zaman: simdi };

      bleGecmisiRef.current.push({ y: bleKonum.y, zaman: simdi });
      bleGecmisiRef.current = bleGecmisiRef.current.filter((g) => simdi - g.zaman <= 4000);

      // 1) İlk 3 ölçümde hızlı medyan ile hemen başlangıç konumuna otur
      if (!ilkKonumAlindiRef.current) {
        ilkAdaylarRef.current.push(bleKonum);
        if (ilkAdaylarRef.current.length < ILK_KONUM_ORNEK_SAYISI) {
          ikonuKaydir(bleKonum);
          return;
        }
        const adaylar = ilkAdaylarRef.current;
        const ilkKonum = {
          x: medyanHesapla(adaylar.map((a) => a.x)),
          y: medyanHesapla(adaylar.map((a) => a.y)),
        };
        ilkAdaylarRef.current = [];
        ilkKonumAlindiRef.current = true;
        setKonumHazir(true);
        ikonuKaydir(ilkKonum);
        return;
      }

      // 2) Pedometre aktifse konumu adımlar sürer; durgunken ölü bant (0.70m) üstündeki farklar yumuşatılır
      if (yurumeAktifRef.current && simdi - sonAdimZamaniRef.current <= YURUME_ZAMAN_ASIMI_MS) {
        return;
      }

      const onceki = oncekiKonumRef.current;
      const sapmaMesafesi = Math.hypot(
        (BLE_X_GUVENILIR ? bleKonum.x : onceki.x) - onceki.x,
        bleKonum.y - onceki.y
      );
      if (sapmaMesafesi < BLE_DURGUN_OLU_BANT_M) {
        return;
      }

      // BLE_X_GUVENILIR=false iken X eksenini zorla ortaya çekme; kullanıcının mevcut X konumunu koru.
      ikonuKaydir({
        x: BLE_X_GUVENILIR ? onceki.x + BLE_YUMUSATMA_ALFA * (bleKonum.x - onceki.x) : onceki.x,
        y: onceki.y + BLE_YUMUSATMA_ALFA * (bleKonum.y - onceki.y),
      });
    },
    [ikonuKaydir]
  );

  useEffect(() => {
    if (!iosMu || !aktif) return;

    const zamanlayici = setInterval(() => {
      const simdi = Date.now();
      const havuz = saniyeHavuzuRef.current;
      const medyanVektor = havuz.map((liste, i) => {
        const anahtar = `B${i + 1}`;
        if (liste.length > 0) {
          const med = medyanHesapla(liste);
          havuz[i] = [];
          return med;
        }
        const sonZaman = sonRssiZamanRef.current[anahtar] ?? 0;
        if (simdi - sonZaman <= BLE_BAYATLIK_MS) {
          return sonRssiMapRef.current[anahtar] ?? MIN_RSSI;
        }
        return MIN_RSSI;
      });

      if (medyanVektor.every((r) => r <= MIN_RSSI)) {
        setSinyalYok(true);
        kalmanFiltreleriRef.current.forEach((f) => f.sifirla());
        return;
      }
      setSinyalYok(false);
      konumuIsle(medyanVektor);
    }, KONUM_GUNCELLEME_MS);

    return () => clearInterval(zamanlayici);
  }, [iosMu, aktif, konumuIsle]);

  useEffect(() => {
    if (iosMu || !aktif) return;
    setSinyalYok(false);
    const zamanlayici = setInterval(() => {
      konumuIsle(simuleRssiVektoru(simuleXRef.current, simuleYRef.current, 1.0));
    }, SIM_TIK_MS);
    return () => clearInterval(zamanlayici);
  }, [iosMu, aktif, konumuIsle]);

  useEffect(() => {
    if (iosMu || !otomatikYuru) return;
    const hedefDugum = DUGUM_SOZLUGU[hedefId];
    if (!hedefDugum) return;

    const zamanlayici = setInterval(() => {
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

    return () => clearInterval(zamanlayici);
  }, [iosMu, otomatikYuru, hedefId, simuleKonumAyarla]);

  // ---------------------------------------------------------------- Rota ve yön talimatı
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
      baslik: 'Düz yürüyün',
      detay: detayMetni,
      pusulaAcisi: donusFarki,
      hizaliMi: true,
      pusulaGoster: true,
      durumIkon: '⬆️',
    };
  }, [hedefId, tahminiKonum, bagilYonelimAcisi, ulasildi, alanDisi, rotaVar, kalanMesafe]);

  useEffect(() => {
    const mevcut = ibreSurekliAciRef.current;
    const yeni = mevcut + aciFarkiNormalize(yonTalimati.pusulaAcisi - mevcut);
    ibreSurekliAciRef.current = yeni;
    Animated.timing(ibreAnim, {
      toValue: yeni,
      duration: 150,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [yonTalimati.pusulaAcisi, ibreAnim]);

  const ibreDonusu = ibreAnim.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'] });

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
    : !konumHazir
      ? { metin: 'Konum Aranıyor', ton: 'uyari' }
      : alanDisi
        ? { metin: 'Alan Dışı', ton: 'uyari' }
        : ulasildi
          ? { metin: 'Hedefe Ulaşıldı', ton: 'basarili' }
          : { metin: 'Navigasyon Aktif', ton: 'basarili' };

  const radarScale = radarAnim.interpolate({ inputRange: [0, 1], outputRange: [0.8, 2.2] });
  const radarOpacity = radarAnim.interpolate({ inputRange: [0, 1], outputRange: [0.65, 0] });

  return (
    <View>
      {/* ÜST YÖN KARTI (HUD) */}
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
          {GELISTIRICI_MODU && (
            <DurumRozeti
              metin={radyoHaritasiOlculen ? 'Saha Haritası' : 'Teorik Model'}
              ton={radyoHaritasiOlculen ? 'basarili' : 'uyari'}
            />
          )}
        </View>

        <View style={stil.yonGovde}>
          <View style={[stil.pusulaHalka, yonTalimati.hizaliMi && stil.pusulaHalkaHizali]}>
            {yonTalimati.pusulaGoster ? (
              <Animated.View style={[stil.pusulaIbresiKapsayici, { transform: [{ rotate: ibreDonusu }] }]}>
                <View style={[stil.pusulaOkUcu, yonTalimati.hizaliMi && stil.pusulaOkUcuHizali]} />
                <View style={[stil.pusulaOkGovde, yonTalimati.hizaliMi && stil.pusulaOkGovdeHizali]} />
              </Animated.View>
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

      {/* ÖZET KUTULARI */}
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
          <Text numberOfLines={1} style={stil.statDeger}>
            {hedefDugumu ? kisaAd(hedefDugumu) : '--'}
          </Text>
          <Text style={stil.statEtiket}>Hedef Kapı</Text>
        </View>
      </View>

      {/* KAT PLANI */}
      <View style={ortak.kart}>
        <View style={stil.haritaBaslikSatir}>
          <View>
            <Text style={ortak.kartBaslik}>Terminal Kat Planı</Text>
            <Text style={[ortak.kartAciklama, { marginTop: 2 }]}>
              {KORIDOR_GENISLIK} m × {KORIDOR_UZUNLUK} m · Kapıya dokunarak seçin
            </Text>
          </View>
          {GELISTIRICI_MODU && (
            <View style={stil.koordinatHap}>
              <Text style={stil.koordinatHapYazi}>
                X:{tahminiKonum.x.toFixed(1)} Y:{tahminiKonum.y.toFixed(1)}m
              </Text>
            </View>
          )}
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

            {BEACON_KOORDINATLARI.map((b, idx) => (
              <View
                key={`beacon_${idx}`}
                style={[stil.beaconNokta, { left: xSol(b.x) - 10, bottom: yAlt(b.y) - 10 }]}
              >
                <Text style={stil.beaconEtiket}>B{idx + 1}</Text>
              </View>
            ))}

            {HEDEF_KAPILAR.map((k) => {
              const secili = k.id === hedefId;
              const ortaMi = k.duvar === 'orta';
              const solDuvar = k.duvar === 'sol';
              return (
                <TouchableOpacity
                  activeOpacity={0.8}
                  key={`kapi_${k.id}`}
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
                  <Text numberOfLines={1} style={[stil.kapiYazi, secili && stil.kapiYaziSecili]}>
                    {kisaAd(k)}
                  </Text>
                </TouchableOpacity>
              );
            })}

            {/* KULLANICI KONUMU */}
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
                style={[stil.radarHale, { opacity: radarOpacity, transform: [{ scale: radarScale }] }]}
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

      {/* HEDEF KAPI SEÇİMİ */}
      <View style={ortak.kart}>
        <Text style={ortak.kartBaslik}>Hedef Kapı Seçimi</Text>
        <View style={stil.kapiGrid}>
          {HEDEF_KAPILAR.map((k) => {
            const secili = k.id === hedefId;
            const yonMetin = k.duvar === 'orta' ? '⬇ Giriş' : k.duvar === 'sol' ? '◀ Sol' : 'Sağ ▶';
            return (
              <TouchableOpacity
                key={k.id}
                onPress={() => {
                  setHedefId(k.id);
                  setOtomatikYuru(false);
                }}
                style={[stil.hedefSecimKart, secili && stil.hedefSecimKartAktif]}
              >
                <View style={stil.hedefSecimUst}>
                  <Text style={stil.hedefSecimIkon}>{secili ? '📍' : '🚪'}</Text>
                  <View style={[stil.yonBadge, secili && stil.yonBadgeAktif]}>
                    <Text style={[stil.yonBadgeYazi, secili && stil.yonBadgeYaziAktif]}>{yonMetin}</Text>
                  </View>
                </View>
                <Text numberOfLines={1} style={[stil.hedefSecimAd, secili && stil.hedefSecimAdAktif]}>
                  {k.ad}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* TEKNİK AYRINTILAR */}
      {GELISTIRICI_MODU && (
        <View style={ortak.kart}>
          <TouchableOpacity style={ortak.gelismisTetik} onPress={() => setAyrintiAcik((a) => !a)}>
            <Text style={ortak.gelismisYazi}>Teknik ayrıntılar</Text>
            <Text style={ortak.gelismisYazi}>{ayrintiAcik ? '▲' : '▼'}</Text>
          </TouchableOpacity>
          {ayrintiAcik && (
            <View style={{ marginTop: 8 }}>
              <Text style={ortak.etiket}>Tahmini konum ve sensörler</Text>
              <Text style={stil.ayrintiYazi}>
                X: {tahminiKonum.x.toFixed(1)} m · Y: {tahminiKonum.y.toFixed(1)} m · Düğüm: {aktifDugumId}
              </Text>
              <Text style={stil.ayrintiYazi}>
                Pedometre: {pedometreAktif ? `Aktif (${toplamAdim} adım)` : 'Desteklenmiyor'}
              </Text>
              <Text style={stil.ayrintiYazi}>
                Mutlak pusula: {mutlakPusulaAcisi}° · Bağıl yönelim: {Math.round(bagilYonelimAcisi)}° · Kaynak: {pusulaKaynagi}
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
      )}

      {/* SİMÜLASYON (yalnızca iOS dışı) */}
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