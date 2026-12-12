import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Text, View, TouchableOpacity, ScrollView, Platform, AppState, Vibration, TextInput } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useBeaconTarama } from './src/hooks/useBeaconTarama';
import { CanliFiltreKarti } from './src/components/CanliFiltreKarti';
import { CanliNavigasyonEkrani } from './src/components/CanliNavigasyonEkrani';
import { DurumRozeti, RozetTonu } from './src/components/DurumRozeti';
import {
  AYAR_UYARILARI,
  BEACON_SAYISI,
  DOGRULAMA_SAYISI,
  KORIDOR_ORTA_X,
  MIN_GORUNEN_BEACON,
  MIN_RSSI,
  REFERANS_SAYISI,
  TEST_SAYISI,
  WAYPOINT_ARALIK_M,
  YURUME_UZUNLUK_M,
  dogrulamaKoordinati,
  olcumlerdenRadyoHaritasi,
  referansKoordinati,
  simuleRssiVektoru,
  testKoordinati,
} from './src/data/koridorHaritasi';
import {
  KayitSatiri,
  OlcumModu,
  olcumAnahtari,
  olcumuKaydet,
  olcumuSil,
  topluKayitlariYaz,
  tumunuSil,
  tumunuYukle,
} from './src/servisler/kalicilik';
import { csvIcerigiCozumle, csvIcerigiUret } from './src/servisler/csv';
import { bilgiVer, onayIste } from './src/yardimcilar/dialog';
import { DurumMesaji, durumMesajlariUret } from './src/yardimcilar/durumMesajlari';
import { tarayiciMevcut } from './modules/expo-ibeacon-scanner';
import { styles, RENK } from './src/styles/Appstil';

interface OlcumAyari {
  mod: OlcumModu;
  noktaId: string;
  yon: string;
  oturum: number;
  seciliNoktaIndex: number;
}

const BEACON_UUID = 'E2C56DB5-DFFB-48D2-B060-D0F5A71096E0';
const ORNEK_HEDEFI = 15; // Her yönde 15 örnek -> Çift yönde nokta başı toplam 30 örnek (N=30) medyanı
const MAX_WAYPOINT = YURUME_UZUNLUK_M / WAYPOINT_ARALIK_M + 1;
const YURUME_NOKTA_ID = `YURUME_PARKURU_${YURUME_UZUNLUK_M}M`;
const EKRAN_AC_KALSIN_ETIKETI = 'aeroguide-olcum';

const REFERANS_NOKTALARI = Array.from({ length: REFERANS_SAYISI }, (_, i) => `RP_${String(i + 1).padStart(2, '0')}`);
const TEST_NOKTALARI = Array.from({ length: TEST_SAYISI }, (_, i) => `TP_${String(i + 1).padStart(2, '0')}`);
const DOGRULAMA_NOKTALARI = Array.from({ length: DOGRULAMA_SAYISI }, (_, i) => `VP_${String(i + 1).padStart(2, '0')}`);

// Çift yönlü ölçüm protokolü: 0° (+Y İleri) ve 180° (-Y Geri)
const YONLER = ['0°', '180°'];
const YON_ETIKETLERI: Record<string, string> = {
  '0°': '0° (+Y İleri)',
  '180°': '180° (-Y Geri)',
};

const OTURUMLAR = [1, 2];

const MOD_ETIKETLERI: Record<OlcumModu, string> = {
  REFERANS: 'Referans',
  TEST: 'Test',
  DOGRULAMA: 'Doğrulama',
  YURUME: 'Yürüme',
};
const MOD_ACIKLAMALARI: Record<OlcumModu, string> = {
  REFERANS: '12 sabit referans noktasında çift yönlü (+Y ileri ve -Y geri) ölçüm alır. Radyo haritasını oluşturur.',
  TEST: 'Test noktalarında ölçüm alır. Konumlandırma doğruluğunu sınamak için kullanılır.',
  DOGRULAMA: 'Doğrulama noktalarında ölçüm alır. Sonuçları bağımsız olarak kontrol etmek içindir.',
  YURUME: `${YURUME_UZUNLUK_M} m uzunluğundaki parkuru yürürken ölçüm alır; her ${WAYPOINT_ARALIK_M} m'de bir ara noktayı işaretlersiniz.`,
};

const rssiYuzde = (r?: number) => (r === undefined || r <= MIN_RSSI ? 0 : Math.max(0, Math.min(100, ((r + 100) / 55) * 100)));
const rssiRenk = (r?: number) => (r === undefined || r <= MIN_RSSI ? RENK.cizgi : r > -65 ? RENK.yesil : r > -80 ? RENK.turuncu : RENK.kirmizi);
const rssiKalite = (r?: number) => (r === undefined || r <= MIN_RSSI ? 'Yok' : r > -65 ? 'Güçlü' : r > -80 ? 'Orta' : 'Zayıf');

function Uygulama() {
  const insets = useSafeAreaInsets();
  const iosMu = Platform.OS === 'ios';

  const [aktifEkran, setAktifEkran] = useState<'NAVIGASYON' | 'VERI'>('NAVIGASYON');

  const [mod, setMod] = useState<OlcumModu>('REFERANS');
  const [seciliNoktaIndex, setSeciliNoktaIndex] = useState<number>(0);
  const [yon, setYon] = useState<string>('0°');
  const [oturum, setOturum] = useState<number>(1);
  const [kayitAktif, setKayitAktif] = useState<boolean>(false);
  const [ornekSayaci, setOrnekSayaci] = useState<number>(0);
  const [bayatSayaci, setBayatSayaci] = useState<number>(0);
  const [sonMesaj, setSonMesaj] = useState<string | null>(null);
  const [kayitlar, setKayitlar] = useState<KayitSatiri[]>([]);
  const [waypointSayaci, setWaypointSayaci] = useState<number>(1);

  const [gelismisAcik, setGelismisAcik] = useState<boolean>(false);
  const [csvYuklemeAcik, setCsvYuklemeAcik] = useState<boolean>(false);
  const [csvMetin, setCsvMetin] = useState<string>('');

  const [verilerYuklendi, setVerilerYuklendi] = useState<boolean>(false);
  const [depolamaHatasi, setDepolamaHatasi] = useState<string | null>(null);

  const { anlikRssi, tarayiciDurumu, tarayiciHatasi, b3FiltreSonucu, rssiOku: iosRssiOku, simuleRssiYaz } =
    useBeaconTarama(BEACON_UUID, BEACON_SAYISI);

  const ornekRef = useRef<number>(0);
  const waypointRef = useRef<number>(1);
  const islemdeRef = useRef<boolean>(false);

  const kayitlarRef = useRef<KayitSatiri[]>([]);
  const kayitAktifRef = useRef<boolean>(false);
  const arkaPlanUyarisiRef = useRef<boolean>(false);

  const aktifNoktaListesi =
    mod === 'REFERANS' ? REFERANS_NOKTALARI : mod === 'TEST' ? TEST_NOKTALARI : DOGRULAMA_NOKTALARI;
  const aktifNoktaAdi = mod === 'YURUME' ? YURUME_NOKTA_ID : aktifNoktaListesi[seciliNoktaIndex] ?? aktifNoktaListesi[0];
  const efektifYon = mod === 'REFERANS' ? yon : '0°';

  const aktifKoordinat = useMemo(() => {
    if (mod === 'REFERANS') return referansKoordinati(seciliNoktaIndex);
    if (mod === 'TEST') return testKoordinati(seciliNoktaIndex);
    if (mod === 'DOGRULAMA') return dogrulamaKoordinati(seciliNoktaIndex);
    return null;
  }, [mod, seciliNoktaIndex]);

  const ayarRef = useRef<OlcumAyari>({ mod, noktaId: aktifNoktaAdi, yon: efektifYon, oturum, seciliNoktaIndex });
  useEffect(() => {
    ayarRef.current = { mod, noktaId: aktifNoktaAdi, yon: efektifYon, oturum, seciliNoktaIndex };
    kayitAktifRef.current = kayitAktif;
  });

  const { tamamlananOlcum, mevcutSatirSayisi } = useMemo(() => {
    const sayac = new Map<string, number>();
    for (const k of kayitlar) {
      if (k.oturum !== oturum || k.mod !== mod || k.waypoint !== '-') continue;
      const anahtar = olcumAnahtari(k);
      sayac.set(anahtar, (sayac.get(anahtar) ?? 0) + 1);
    }
    let tamam = 0;
    sayac.forEach((n) => {
      if (n >= ORNEK_HEDEFI) tamam++;
    });
    const seciliAnahtar = olcumAnahtari({ mod, noktaId: aktifNoktaAdi, yon: efektifYon, oturum });
    return { tamamlananOlcum: tamam, mevcutSatirSayisi: sayac.get(seciliAnahtar) ?? 0 };
  }, [kayitlar, oturum, mod, aktifNoktaAdi, efektifYon]);

  const toplamOlcum = mod === 'REFERANS' ? REFERANS_NOKTALARI.length * YONLER.length : aktifNoktaListesi.length;

  const { radyoHaritasi, radyoHaritasiOlculen } = useMemo(() => {
    const satirlar = kayitlar.filter(
      (k) =>
        k.mod === 'REFERANS' &&
        k.kaynak !== 'SIM' &&
        !k.bayat &&
        Number(k.noktaId.slice(3)) >= 1 &&
        Number(k.noktaId.slice(3)) <= REFERANS_SAYISI
    );
    const olculen = olcumlerdenRadyoHaritasi(satirlar);
    return olculen.length === REFERANS_SAYISI
      ? { radyoHaritasi: olculen, radyoHaritasiOlculen: true }
      : { radyoHaritasi: undefined, radyoHaritasiOlculen: false };
  }, [kayitlar]);

  const satirEkle = (satir: KayitSatiri) => {
    kayitlarRef.current = [...kayitlarRef.current, satir];
    setKayitlar(kayitlarRef.current);

    const anahtar = olcumAnahtari(satir);
    try {
      olcumuKaydet(anahtar, kayitlarRef.current.filter((k) => olcumAnahtari(k) === anahtar));
      setDepolamaHatasi((h) => (h ? null : h));
    } catch (e) {
      setDepolamaHatasi(`Ölçüm diske yazılamadı (${String(e)}). Depolama alanını kontrol edin; veriyi CSV olarak dışa aktarın.`);
    }
  };

  const olcumuTamamenSil = (hedef: Pick<KayitSatiri, 'mod' | 'noktaId' | 'yon' | 'oturum'>) => {
    const anahtar = olcumAnahtari(hedef);
    kayitlarRef.current = kayitlarRef.current.filter((k) => olcumAnahtari(k) !== anahtar);
    setKayitlar(kayitlarRef.current);
    try {
      olcumuSil(anahtar);
    } catch (e) {
      setDepolamaHatasi(`Eski ölçüm diskten silinemedi (${String(e)}).`);
    }
  };

  useEffect(() => {
    let iptal = false;
    (async () => {
      try {
        const { satirlar, bozukDosyaSayisi } = await tumunuYukle();
        if (iptal) return;
        if (satirlar.length > 0) {
          kayitlarRef.current = [...satirlar, ...kayitlarRef.current];
          setKayitlar(kayitlarRef.current);
        }
        setVerilerYuklendi(true);
        if (satirlar.length > 0 || bozukDosyaSayisi > 0) {
          bilgiVer(
            'Kayıtlı Veriler Yüklendi',
            `${satirlar.length} satır önceki oturumdan geri yüklendi.` +
            (bozukDosyaSayisi > 0 ? `\n${bozukDosyaSayisi} bozuk ölçüm dosyası atlandı (uygulama ölçüm sırasında kapanmış olabilir).` : '')
          );
        }
      } catch (e) {
        if (iptal) return;
        setVerilerYuklendi(true);
        setDepolamaHatasi(`Kayıtlı veriler okunamadı (${String(e)}).`);
      }
    })();
    return () => {
      iptal = true;
    };
  }, []);

  useEffect(() => {
    if (!kayitAktif) return;
    activateKeepAwakeAsync(EKRAN_AC_KALSIN_ETIKETI).catch(() => { });
    return () => {
      Promise.resolve(deactivateKeepAwake(EKRAN_AC_KALSIN_ETIKETI)).catch(() => { });
    };
  }, [kayitAktif]);

  useEffect(() => {
    const abone = AppState.addEventListener('change', (durum) => {
      if (durum === 'background') {
        if (kayitAktifRef.current) {
          setKayitAktif(false);
          arkaPlanUyarisiRef.current = true;
        }
        return;
      }
      if (durum === 'active' && arkaPlanUyarisiRef.current) {
        arkaPlanUyarisiRef.current = false;
        bilgiVer(
          'Kayıt Durduruldu',
          'Uygulama arka plana geçtiği için ölçüm yarıda kesildi. Yarım kalan satırlar diskte duruyor; bu ölçümü yeniden başlatın (eski satırlar silinmek üzere onay istenecek).'
        );
      }
    });
    return () => abone.remove();
  }, []);

  const rssiOku = (): { rssi: Record<string, number>; bayat: boolean } => {
    if (iosMu) return iosRssiOku();

    const a = ayarRef.current;
    let x = KORIDOR_ORTA_X;
    let y = 0;
    if (a.mod === 'REFERANS') {
      const k = referansKoordinati(a.seciliNoktaIndex);
      x = k.x;
      y = k.y;
    } else if (a.mod === 'TEST') {
      const k = testKoordinati(a.seciliNoktaIndex);
      x = k.x;
      y = k.y;
    } else if (a.mod === 'DOGRULAMA') {
      const k = dogrulamaKoordinati(a.seciliNoktaIndex);
      x = k.x;
      y = k.y;
    } else {
      y = Math.min(YURUME_UZUNLUK_M, ornekRef.current * 1.2);
    }
    return {
      rssi: Object.fromEntries(simuleRssiVektoru(x, y).map((r, i) => [`B${i + 1}`, r])),
      bayat: false,
    };
  };

  const sonrakiOlcumeGec = (a: OlcumAyari) => {
    if (a.mod === 'REFERANS') {
      const yonIndeksi = YONLER.indexOf(a.yon);
      if (yonIndeksi >= 0 && yonIndeksi < YONLER.length - 1) {
        setYon(YONLER[yonIndeksi + 1]);
      } else {
        setYon(YONLER[0]);
        setSeciliNoktaIndex((i) => Math.min(REFERANS_NOKTALARI.length - 1, i + 1));
      }
    } else if (a.mod === 'TEST') {
      setSeciliNoktaIndex((i) => Math.min(TEST_NOKTALARI.length - 1, i + 1));
    } else if (a.mod === 'DOGRULAMA') {
      setSeciliNoktaIndex((i) => Math.min(DOGRULAMA_NOKTALARI.length - 1, i + 1));
    }
    setSonMesaj(
      `✓ ${a.noktaId}${a.mod === 'REFERANS' ? ` (${YON_ETIKETLERI[a.yon] ?? a.yon})` : ''} tamamlandı. Sıradaki ölçüme geçildi.`
    );
    setOrnekSayaci(0);
  };

  useEffect(() => {
    if (!kayitAktif) return;

    const timer = setInterval(() => {
      const a = ayarRef.current;
      const { rssi: okunan, bayat } = rssiOku();
      if (!iosMu) simuleRssiYaz(okunan);

      ornekRef.current += 1;
      const n = ornekRef.current;
      setOrnekSayaci(n);
      if (bayat) setBayatSayaci((s) => s + 1);

      satirEkle({
        timestamp: new Date().toISOString(),
        mod: a.mod,
        noktaId: a.noktaId,
        yon: a.yon,
        oturum: a.oturum,
        ornekNo: n,
        waypoint: '-',
        rssi: okunan,
        kaynak: iosMu ? 'IOS' : 'SIM',
        bayat,
      });

      if (a.mod !== 'YURUME' && n >= ORNEK_HEDEFI) {
        setKayitAktif(false);
        Vibration.vibrate(300);
        sonrakiOlcumeGec(a);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [kayitAktif]);

  const kayitEngeli = (): string | null => {
    if (!verilerYuklendi) return 'Kayıtlı veriler yükleniyor, birkaç saniye bekleyin.';
    if (!iosMu) return null;
    if (!tarayiciMevcut) return 'Beacon modülü yüklenemedi. Development build kullandığınızdan emin olun.';
    if (!tarayiciDurumu) return null;
    if (tarayiciDurumu.konumIzni === 'reddedildi' || tarayiciDurumu.konumIzni === 'kisitli') {
      return "Konum izni yok. Ayarlar > AeroGuide > Konum'dan izin verin.";
    }
    if (tarayiciDurumu.bluetooth === 'kapali' || tarayiciDurumu.bluetooth === 'izinsiz') {
      return 'Bluetooth kapalı veya izinsiz. Ölçümden önce Bluetooth erişimini açın.';
    }
    return null;
  };

  const kaydiBaslatDurdur = async () => {
    if (kayitAktif) {
      setKayitAktif(false);
      return;
    }
    if (islemdeRef.current) return;
    islemdeRef.current = true;

    try {
      const engel = kayitEngeli();
      if (engel) {
        bilgiVer('Ölçüm Başlatılamadı', engel);
        return;
      }

      const hedefOlcum = { mod, noktaId: aktifNoktaAdi, yon: efektifYon, oturum };
      const ayniOlcum = (k: KayitSatiri) =>
        k.mod === mod && k.noktaId === aktifNoktaAdi && k.yon === efektifYon && k.oturum === oturum;

      if (kayitlarRef.current.some(ayniOlcum)) {
        const onay = await onayIste(
          'Bu ölçüm zaten var',
          `${aktifNoktaAdi} / ${YON_ETIKETLERI[efektifYon] ?? efektifYon} / Oturum ${oturum} için kayıt mevcut. Eski kayıtlar silinip yeniden ölçülsün mü?`
        );
        if (!onay) return;
        olcumuTamamenSil(hedefOlcum);
      }

      ornekRef.current = 0;
      waypointRef.current = 1;
      setOrnekSayaci(0);
      setBayatSayaci(0);
      setSonMesaj(null);
      setWaypointSayaci(1);
      setKayitAktif(true);
    } finally {
      islemdeRef.current = false;
    }
  };

  const waypointIsaretle = () => {
    if (waypointRef.current > MAX_WAYPOINT) {
      bilgiVer('Parkur Tamamlandı', `En fazla ${MAX_WAYPOINT} ara nokta işaretlenebilir.`);
      return;
    }
    const wp = waypointRef.current;
    const { rssi, bayat } = rssiOku();
    satirEkle({
      timestamp: new Date().toISOString(),
      mod: 'YURUME',
      noktaId: YURUME_NOKTA_ID,
      yon: '0°',
      oturum,
      ornekNo: ornekRef.current,
      waypoint: `WP_${String(wp).padStart(2, '0')} (${(wp - 1) * WAYPOINT_ARALIK_M}m)`,
      rssi,
      kaynak: iosMu ? 'IOS' : 'SIM',
      bayat,
    });
    waypointRef.current = wp + 1;
    setWaypointSayaci(wp + 1);
  };

  const verileriTemizle = async () => {
    if (kayitlarRef.current.length === 0) return;
    if (
      await onayIste(
        'Tüm Veriler Silinsin mi?',
        `${kayitlarRef.current.length} satır telefondan kalıcı olarak silinecek. CSV'yi dışa aktardınız mı?`
      )
    ) {
      kayitlarRef.current = [];
      setKayitlar([]);
      setOrnekSayaci(0);
      setBayatSayaci(0);
      setSonMesaj(null);
      ornekRef.current = 0;
      try {
        tumunuSil();
      } catch (e) {
        setDepolamaHatasi(`Kayıtlı veriler diskten silinemedi (${String(e)}).`);
      }
    }
  };

  const csvDisaAktar = async () => {
    if (kayitlarRef.current.length === 0) {
      bilgiVer('Uyarı', 'Henüz kaydedilmiş bir ölçüm verisi yok.');
      return;
    }

    const csvIcerik = csvIcerigiUret(kayitlarRef.current, BEACON_SAYISI);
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

  const csvIceAktar = () => {
    const cozumlenen = csvIcerigiCozumle(csvMetin);
    if (cozumlenen.length === 0) {
      bilgiVer('Hata', 'Geçerli CSV satırı bulunamadı. Başlık satırıyla birlikte tüm CSV içeriğini yapıştırdığınızdan emin olun.');
      return;
    }
    try {
      const grupSayisi = topluKayitlariYaz(cozumlenen);
      const birlesik = new Map<string, KayitSatiri>();
      for (const k of kayitlarRef.current) {
        birlesik.set(`${olcumAnahtari(k)}__${k.ornekNo}__${k.timestamp}`, k);
      }
      for (const k of cozumlenen) {
        birlesik.set(`${olcumAnahtari(k)}__${k.ornekNo}__${k.timestamp}`, k);
      }
      kayitlarRef.current = Array.from(birlesik.values()).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      setKayitlar(kayitlarRef.current);
      setCsvMetin('');
      setCsvYuklemeAcik(false);
      bilgiVer('CSV Yüklendi', `${cozumlenen.length} satır (${grupSayisi} ölçüm grubu) başarıyla içe aktarıldı.`);
    } catch (e) {
      bilgiVer('Yükleme Hatası', String(e));
    }
  };

  const pasif = kayitAktif && { opacity: 0.4 };

  const durumMesajlari: DurumMesaji[] = [
    ...AYAR_UYARILARI.map((metin) => ({ kritik: false, metin })),
    ...(iosMu ? durumMesajlariUret(tarayiciDurumu, tarayiciHatasi) : []),
    ...(depolamaHatasi ? [{ kritik: true, metin: depolamaHatasi }] : []),
  ];
  const iosTaramaAktif = iosMu && tarayiciDurumu?.taramaAktif === true;
  const rozetRenk = iosMu ? (iosTaramaAktif ? '#22c55e' : RENK.kirmizi) : RENK.turuncu;
  const rozetMetin = iosMu ? (iosTaramaAktif ? 'Tarama Aktif' : 'Tarama Kapalı') : 'Simülasyon';
  const gorunenBeaconSayisi = Object.values(anlikRssi).filter((r) => r > MIN_RSSI).length;

  const koordEtiket = aktifKoordinat ? ` (X:${aktifKoordinat.x.toFixed(1)}m, Y:${aktifKoordinat.y.toFixed(1)}m)` : '';

  const yonlendirmeMetni =
    aktifEkran === 'NAVIGASYON'
      ? 'Gitmek istediğiniz noktayı seçin. Mavi nokta konumunuzu, turkuaz çizgi izlemeniz gereken rotayı gösterir.'
      : !verilerYuklendi
        ? 'Kayıtlı veriler yükleniyor, birkaç saniye bekleyin.'
        : kayitAktif
          ? mod === 'YURUME'
            ? 'Parkuru yürüyün; her ara noktaya geldiğinizde "Ara Noktaya Bastım" düğmesine basın.'
            : 'Ölçüm sürüyor. Telefonu bel/göğüs hizasında sabit tutun.'
          : mod === 'YURUME'
            ? 'Parkurun başında durun ve "Ölçümü Başlat"a basın.'
            : mod === 'REFERANS'
              ? `${aktifNoktaAdi}${koordEtiket} noktasında durun, ${YON_ETIKETLERI[yon] ?? yon} yönüne dönün ve başlatın.`
              : `${aktifNoktaAdi}${koordEtiket} noktasında durun ve "Ölçümü Başlat"a basın.`;

  const sinyalRozeti: { metin: string; ton: RozetTonu } = !iosMu
    ? { metin: 'Simülasyon verisi', ton: 'bilgi' }
    : !iosTaramaAktif
      ? { metin: 'Tarama kapalı', ton: 'hata' }
      : gorunenBeaconSayisi >= MIN_GORUNEN_BEACON
        ? { metin: `Tarama aktif · ${gorunenBeaconSayisi}/${BEACON_SAYISI} beacon`, ton: 'basarili' }
        : { metin: `Zayıf sinyal · ${gorunenBeaconSayisi}/${BEACON_SAYISI} beacon`, ton: 'uyari' };

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      {/* ÜST BANT */}
      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <View style={styles.headerIc}>
          <View style={{ flex: 1 }}>
            <Text style={styles.baslik}>AeroGuide</Text>
            <Text style={styles.altBaslik}>Kapalı Alan Navigasyonu</Text>
          </View>
          <View style={styles.rozet}>
            <View style={[styles.rozetNokta, { backgroundColor: rozetRenk }]} />
            <Text style={styles.rozetYazi}>{rozetMetin}</Text>
          </View>
        </View>
      </View>

      {/* DURUM BANDI */}
      {durumMesajlari.length > 0 && (
        <View style={styles.durumBandi}>
          {durumMesajlari.map((m) => (
            <Text key={m.metin} style={[styles.uyariYazi, m.kritik && styles.uyariKritik]}>
              {m.metin}
            </Text>
          ))}
        </View>
      )}

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 56 + insets.bottom }]}>
        {/* SEKMELER */}
        <View style={styles.sekmeSerit}>
          <TouchableOpacity
            disabled={kayitAktif}
            style={[styles.sekme, aktifEkran === 'NAVIGASYON' && styles.sekmeAktif, pasif]}
            onPress={() => setAktifEkran('NAVIGASYON')}
          >
            <Text style={[styles.sekmeYazi, aktifEkran === 'NAVIGASYON' && styles.sekmeYaziAktif]}>🧭 Navigasyon</Text>
          </TouchableOpacity>
          <TouchableOpacity
            disabled={kayitAktif}
            style={[styles.sekme, aktifEkran === 'VERI' && styles.sekmeAktif, pasif]}
            onPress={() => setAktifEkran('VERI')}
          >
            <Text style={[styles.sekmeYazi, aktifEkran === 'VERI' && styles.sekmeYaziAktif]}>📡 Veri Toplama</Text>
          </TouchableOpacity>
        </View>

        {/* ŞİMDİ NE YAPMALIYIM */}
        <View style={styles.yonlendirmeKutu}>
          <Text style={styles.yonlendirmeIkon}>💡</Text>
          <Text style={styles.yonlendirmeYazi}>{yonlendirmeMetni}</Text>
        </View>

        <View style={{ display: aktifEkran === 'NAVIGASYON' ? 'flex' : 'none' }}>
          <CanliNavigasyonEkrani
            canliRssiMap={anlikRssi}
            aktif={aktifEkran === 'NAVIGASYON'}
            radyoHaritasi={radyoHaritasi}
            radyoHaritasiOlculen={radyoHaritasiOlculen}
          />
        </View>

        {aktifEkran === 'VERI' && (
          <View style={styles.veriKolon}>
            {/* 1. ÖLÇÜM TÜRÜ */}
            <View style={styles.kart}>
              <View style={styles.kartBaslikSatir}>
                <View style={styles.adimRozet}>
                  <Text style={styles.adimRozetYazi}>1</Text>
                </View>
                <Text style={styles.kartBaslik}>Ne ölçeceksiniz?</Text>
              </View>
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
                      setBayatSayaci(0);
                      setSonMesaj(null);
                      ornekRef.current = 0;
                    }}
                  >
                    <Text style={[styles.secimYazi, mod === m && styles.secimYaziAktif]}>{MOD_ETIKETLERI[m]}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.kartAciklama}>{MOD_ACIKLAMALARI[mod]}</Text>
            </View>

            {/* 2. NOKTA, YÖN VE OTURUM */}
            <View style={styles.kart}>
              <View style={styles.kartBaslikSatir}>
                <View style={styles.adimRozet}>
                  <Text style={styles.adimRozetYazi}>2</Text>
                </View>
                <Text style={styles.kartBaslik}>{mod === 'YURUME' ? 'Oturum' : 'Nokta ve oturum'}</Text>
              </View>

              {mod !== 'YURUME' && (
                <>
                  <View style={styles.noktaKontrol}>
                    <TouchableOpacity
                      disabled={kayitAktif}
                      style={[styles.okButon, pasif]}
                      onPress={() => setSeciliNoktaIndex((i) => Math.max(0, i - 1))}
                    >
                      <Text style={styles.okYazi}>◀ Önceki</Text>
                    </TouchableOpacity>
                    <View style={styles.aktifNoktaKutu}>
                      <Text style={styles.aktifNoktaYazi}>{aktifNoktaAdi}</Text>
                      <Text style={styles.aktifNoktaAlt}>
                        {aktifKoordinat ? `X:${aktifKoordinat.x.toFixed(1)}m · Y:${aktifKoordinat.y.toFixed(1)}m` : ''} ({seciliNoktaIndex + 1}/{aktifNoktaListesi.length})
                      </Text>
                    </View>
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
                      <Text style={[styles.etiket, { marginTop: 14 }]}>Yön (2 yön × {ORNEK_HEDEFI} örnek = nokta başı N=30)</Text>
                      <View style={styles.satir}>
                        {YONLER.map((y) => (
                          <TouchableOpacity
                            key={y}
                            disabled={kayitAktif}
                            style={[styles.secimButon, yon === y && styles.secimButonAktif, pasif]}
                            onPress={() => setYon(y)}
                          >
                            <Text style={[styles.secimYazi, yon === y && styles.secimYaziAktif]}>
                              {YON_ETIKETLERI[y] ?? y}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </>
                  )}

                  {!kayitAktif && mevcutSatirSayisi > 0 && (
                    <Text style={mevcutSatirSayisi >= ORNEK_HEDEFI ? styles.basariYazi : styles.altBilgi}>
                      {mevcutSatirSayisi >= ORNEK_HEDEFI
                        ? `✓ Bu ölçüm tamam (${mevcutSatirSayisi} örnek)`
                        : `Kısmi kayıt var: ${mevcutSatirSayisi} / ${ORNEK_HEDEFI} örnek`}
                    </Text>
                  )}

                  <View style={styles.ayirici} />
                </>
              )}

              <Text style={styles.etiket}>Oturum</Text>
              <View style={styles.satir}>
                {OTURUMLAR.map((o) => (
                  <TouchableOpacity
                    key={o}
                    disabled={kayitAktif}
                    style={[styles.secimButon, oturum === o && styles.secimButonAktif, pasif]}
                    onPress={() => setOturum(o)}
                  >
                    <Text style={[styles.secimYazi, oturum === o && styles.secimYaziAktif]}>
                      {o === 1 ? 'Oturum 1 (Ana Harita)' : 'Oturum 2 (Ek / Doğrulama)'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* SİNYAL DURUMU */}
            <View style={styles.kart}>
              <Text style={styles.kartBaslik}>Beacon sinyali</Text>
              <View style={{ marginTop: 10, marginBottom: 12 }}>
                <DurumRozeti metin={sinyalRozeti.metin} ton={sinyalRozeti.ton} />
              </View>
              {iosMu && iosTaramaAktif && gorunenBeaconSayisi < MIN_GORUNEN_BEACON && (
                <Text style={styles.uyariYazi}>
                  Yalnızca {gorunenBeaconSayisi} beacon görünüyor. Ölçüm kalitesi düşük olabilir; biraz yürüyüp tekrar deneyin.
                </Text>
              )}
              <View style={styles.beaconGrid}>
                {Array.from({ length: BEACON_SAYISI }, (_, k) => k + 1).map((i) => {
                  const r = anlikRssi[`B${i}`];
                  const yok = r === undefined || r <= MIN_RSSI;
                  return (
                    <View key={i} style={[styles.beaconKutu, i === 3 && styles.beaconKutuVurgulu]}>
                      <Text style={styles.beaconAd}>B{i}</Text>
                      <Text style={[styles.beaconKalite, { color: yok ? RENK.metinSoluk : rssiRenk(r) }]}>
                        {rssiKalite(r)}
                      </Text>
                      <Text style={styles.beaconDbm}>{yok ? '--' : `${r} dBm`}</Text>
                      <View style={styles.sinyalCubuk}>
                        <View style={[styles.sinyalDolgu, { width: `${rssiYuzde(r)}%`, backgroundColor: rssiRenk(r) }]} />
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>

            {/* 3. ÖLÇÜMÜ BAŞLAT */}
            <View style={styles.kart}>
              <View style={styles.kartBaslikSatir}>
                <View style={styles.adimRozet}>
                  <Text style={styles.adimRozetYazi}>3</Text>
                </View>
                <Text style={styles.kartBaslik}>Ölçümü başlat</Text>
              </View>

              <Text style={styles.sayacYazi}>
                {mod === 'YURUME' ? `${ornekSayaci} sn` : `${ornekSayaci} / ${ORNEK_HEDEFI}`}
              </Text>
              <Text style={styles.sayacAlt}>{mod === 'YURUME' ? 'geçen süre' : 'örnek toplandı'}</Text>

              {mod !== 'YURUME' && (
                <View style={styles.ilerlemeCubugu}>
                  <View style={[styles.ilerlemeDolgu, { width: `${Math.min(100, (ornekSayaci / ORNEK_HEDEFI) * 100)}%` }]} />
                </View>
              )}

              <TouchableOpacity
                style={[styles.anaButon, kayitAktif ? styles.durdurButon : styles.baslatButon]}
                onPress={kaydiBaslatDurdur}
              >
                <Text style={kayitAktif ? styles.anaButonYazi : styles.koyuButonYazi}>
                  {kayitAktif ? '⏹ Kaydı Durdur' : '▶ Ölçümü Başlat'}
                </Text>
              </TouchableOpacity>

              {mod === 'YURUME' && kayitAktif && (
                <TouchableOpacity style={styles.waypointButon} onPress={waypointIsaretle}>
                  <Text style={styles.anaButonYazi}>
                    📍 Ara Noktaya Bastım (WP_{String(waypointSayaci).padStart(2, '0')} -{' '}
                    {(waypointSayaci - 1) * WAYPOINT_ARALIK_M}m)
                  </Text>
                </TouchableOpacity>
              )}

              {bayatSayaci > 0 && (
                <Text style={[styles.altBilgi, { color: RENK.kirmizi }]}>
                  {bayatSayaci} örnekte beacon sinyali yoktu (CSV'de bayat=1)
                </Text>
              )}
              {sonMesaj && !kayitAktif && <Text style={styles.basariYazi}>{sonMesaj}</Text>}
              {mod !== 'YURUME' && (
                <Text style={styles.altBilgi}>
                  Oturum {oturum} ilerlemesi: {tamamlananOlcum} / {toplamOlcum} ölçüm tamamlandı
                </Text>
              )}
            </View>

            {/* GELİŞMİŞ: FİLTRE KARŞILAŞTIRMA */}
            <View style={styles.kart}>
              <TouchableOpacity style={styles.gelismisTetik} onPress={() => setGelismisAcik((a) => !a)}>
                <Text style={styles.gelismisYazi}>Gelişmiş: filtre karşılaştırması</Text>
                <Text style={styles.gelismisYazi}>{gelismisAcik ? '▲' : '▼'}</Text>
              </TouchableOpacity>
            </View>
            {gelismisAcik && (
              <CanliFiltreKarti
                beaconAdi="B3 (Minor 3)"
                ham={b3FiltreSonucu.ham}
                ma={b3FiltreSonucu.ma}
                kalman={b3FiltreSonucu.kalman}
              />
            )}

            {/* TOPLANAN VERİLER */}
            <View style={styles.kart}>
              <Text style={styles.kartBaslik}>Toplanan veriler</Text>
              <Text style={[styles.kartAciklama, { marginBottom: 12 }]}>
                {kayitlar.length} satır kaydedildi. Veriler telefonda saklanır; CSV olarak paylaşabilir veya dışarıdan yükleyebilirsiniz.
              </Text>
              <TouchableOpacity disabled={kayitAktif} style={[styles.exportButon, pasif]} onPress={csvDisaAktar}>
                <Text style={styles.anaButonYazi}>📥 CSV Olarak İndir / Paylaş</Text>
              </TouchableOpacity>

              <TouchableOpacity
                disabled={kayitAktif}
                style={[styles.anaButon, { backgroundColor: '#1e293b', marginTop: 8 }, pasif]}
                onPress={() => setCsvYuklemeAcik((v) => !v)}
              >
                <Text style={styles.anaButonYazi}>📤 CSV İçeriği Yükle (Yapıştır)</Text>
              </TouchableOpacity>

              {csvYuklemeAcik && (
                <View style={{ marginTop: 10 }}>
                  <TextInput
                    multiline
                    value={csvMetin}
                    onChangeText={setCsvMetin}
                    placeholder="İndirdiğiniz CSV dosyasının tüm içeriğini buraya yapıştırın..."
                    placeholderTextColor="#64748b"
                    style={{
                      backgroundColor: '#0f172a',
                      color: '#f8fafc',
                      borderWidth: 1,
                      borderColor: '#334155',
                      borderRadius: 8,
                      padding: 10,
                      minHeight: 110,
                      fontSize: 12,
                      textAlignVertical: 'top',
                    }}
                  />
                  <TouchableOpacity
                    style={[styles.anaButon, styles.baslatButon, { marginTop: 8 }]}
                    onPress={csvIceAktar}
                  >
                    <Text style={styles.koyuButonYazi}>✓ Yapıştırılan Verileri Kaydet</Text>
                  </TouchableOpacity>
                </View>
              )}

              <TouchableOpacity
                disabled={kayitAktif}
                style={[styles.anaButon, styles.silButon, pasif]}
                onPress={verileriTemizle}
              >
                <Text style={styles.silButonYazi}>🗑 Tüm Verileri Temizle</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Uygulama />
    </SafeAreaProvider>
  );
}