import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Text, View, TouchableOpacity, Platform, StyleSheet } from 'react-native';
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
  aktif?: boolean; // Ekran görünür değilken işlem yapılmaz (sekme gizlenir, unmount edilmez)
  radyoHaritasi?: ReferansNoktasi[]; // Verilmezse teorik harita kullanılır
  radyoHaritasiOlculen?: boolean; // true: harita saha ölçümlerinden üretildi (yalnızca rozet için)
}

const HARITA_GENISLIK_PX = 160;
// Kısa koridorlarda harita gereksiz uzamasın, uzun koridorlarda ekrana sığsın
// Harita, koridorun gerçek en/boy oranını korur (en fazla 460 px)
const HARITA_YUKSEKLIK_PX = Math.min(460, Math.round((HARITA_GENISLIK_PX * KORIDOR_UZUNLUK) / KORIDOR_GENISLIK));
const KONUM_YUMUSATMA = 0.5;
const SNAP_HISTEREZ_M = 0.75;
const YURUME_HIZI_MS = 1.2; // m/sn, kalan süre tahmini için
const SIM_ADIM_M = 3;
const SIM_TIK_MS = 500;

const DUGUM_SOZLUGU: Record<string, GrafDugumu> = Object.fromEntries(
  KORIDOR_DUGUMLERI.map((d) => [d.id, d])
);

const xSol = (x: number) => (x / KORIDOR_GENISLIK) * HARITA_GENISLIK_PX;
const yAlt = (y: number) => (y / KORIDOR_UZUNLUK) * HARITA_YUKSEKLIK_PX;
const kisaAd = (d: GrafDugumu) => (d.ad ?? d.id).split(' (')[0];

export const CanliNavigasyonEkrani: React.FC<Props> = ({
  canliRssiMap,
  aktif = true,
  radyoHaritasi,
  radyoHaritasiOlculen = false,
}) => {
  const iosMu = Platform.OS === 'ios';

  // Simülasyon konumu (yalnızca Y; kullanıcı koridor ortasında yürür)
  const [simuleY, setSimuleY] = useState<number>(0);
  const simuleYRef = useRef<number>(0);
  const [otomatikYuru, setOtomatikYuru] = useState<boolean>(false);

  // İlk açılışta hedef, başlangıç düğümüyle aynı olmasın
  const [hedefId, setHedefId] = useState<string>(HEDEF_KAPILAR[1]?.id ?? HEDEF_KAPILAR[0]?.id ?? 'D1');

  const [tahminiKonum, setTahminiKonum] = useState<{ x: number; y: number }>({ x: KORIDOR_ORTA_X, y: 0 });
  const [aktifDugumId, setAktifDugumId] = useState<string>('D1');
  const [sinyalYok, setSinyalYok] = useState<boolean>(false);

  // Yalnızca arayüz: teknik ayrıntılar bölümü açık mı
  const [ayrintiAcik, setAyrintiAcik] = useState<boolean>(false);

  // Beacon başına bağımsız 1B Kalman filtreleri (Q=0.1, R=4)
  const kalmanFiltreleriRef = useRef<KalmanFiltresi1B[]>(
    Array.from({ length: BEACON_SAYISI }, () => new KalmanFiltresi1B(0.1, 4))
  );
  const oncekiKonumRef = useRef<{ x: number; y: number }>({ x: KORIDOR_ORTA_X, y: 0 });
  const aktifDugumRef = useRef<string>('D1');

  // Kestirimde kullanılan radyo haritası. Ref ile tutulur ki motor fonksiyonu sabit kalsın.
  const radyoHaritasiRef = useRef<ReferansNoktasi[]>(radyoHaritasi ?? ORNEK_RADYO_HARITASI);
  useEffect(() => {
    radyoHaritasiRef.current = radyoHaritasi ?? ORNEK_RADYO_HARITASI;
  }, [radyoHaritasi]);

  const simuleYAyarla = useCallback((y: number) => {
    simuleYRef.current = y;
    setSimuleY(y);
  }, []);

  // Ekran yeniden görünür olunca eski filtre geçmişi atılır
  useEffect(() => {
    if (aktif) kalmanFiltreleriRef.current.forEach((f) => f.sifirla());
  }, [aktif]);

  // Motor 1: Kalman -> WKNN -> EMA yumuşatma -> histerezisli Snap-to-Graph
  const konumuIsle = useCallback((hamVektor: number[]) => {
    // 1. Kalman: kaybolan beacon'ın filtresi tek tek sıfırlanır (bayat tahminle devam edilmez)
    const filtreliVektor = hamVektor.map((r, i) => {
      if (r <= MIN_RSSI) {
        kalmanFiltreleriRef.current[i].sifirla();
        return MIN_RSSI;
      }
      return kalmanFiltreleriRef.current[i].guncelle(r);
    });

    // 2. WKNN (K=4). Geçersizse son konum korunur.
    const hamKonum = wknnKonumBul(filtreliVektor, radyoHaritasiRef.current, 3);
    if (!hamKonum) return;

    // 3. EMA konum yumuşatma
    const onceki = oncekiKonumRef.current;
    const yumusakKonum = {
      x: onceki.x + KONUM_YUMUSATMA * (hamKonum.x - onceki.x),
      y: onceki.y + KONUM_YUMUSATMA * (hamKonum.y - onceki.y),
    };
    oncekiKonumRef.current = yumusakKonum;
    setTahminiKonum(yumusakKonum);

    // 4. Snap-to-Graph: önce gerçek en yakın düğüm, sonra mevcut düğümle histerezisli karşılaştırma
    let enYakin = KORIDOR_DUGUMLERI[0];
    let enKisaMesafe = Infinity;
    for (const d of KORIDOR_DUGUMLERI) {
      const mesafe = Math.hypot(yumusakKonum.x - d.x, yumusakKonum.y - d.y);
      if (mesafe < enKisaMesafe) {
        enKisaMesafe = mesafe;
        enYakin = d;
      }
    }

    const mevcutDugum = DUGUM_SOZLUGU[aktifDugumRef.current] ?? KORIDOR_DUGUMLERI[0];
    const mevcutMesafe = Math.hypot(yumusakKonum.x - mevcutDugum.x, yumusakKonum.y - mevcutDugum.y);

    if (enYakin.id !== mevcutDugum.id && enKisaMesafe + SNAP_HISTEREZ_M < mevcutMesafe) {
      aktifDugumRef.current = enYakin.id;
      setAktifDugumId(enYakin.id);
    }
  }, []);

  // iOS: her beacon olayında (canliRssiMap her olayda yeni nesne olur) motoru çalıştır
  useEffect(() => {
    if (!iosMu || !aktif) return;

    const hamVektor = Array.from({ length: BEACON_SAYISI }, (_, i) => canliRssiMap[`B${i + 1}`] ?? MIN_RSSI);
    if (hamVektor.every((r) => r <= MIN_RSSI)) {
      setSinyalYok(true);
      kalmanFiltreleriRef.current.forEach((f) => f.sifirla());
      return;
    }
    setSinyalYok(false);
    konumuIsle(hamVektor);
  }, [iosMu, aktif, canliRssiMap, konumuIsle]);

  // Web simülasyonu: sabit aralıkla ölçüm üretir; Kalman ve EMA gerçek akıştaki gibi çalışır
  useEffect(() => {
    if (iosMu || !aktif) return;
    setSinyalYok(false);
    const timer = setInterval(() => {
      konumuIsle(simuleRssiVektoru(KORIDOR_ORTA_X, simuleYRef.current));
    }, SIM_TIK_MS);
    return () => clearInterval(timer);
  }, [iosMu, aktif, konumuIsle]);

  // Web simülasyonunda "Seçili Kapıya Otomatik Yürü". setState updater içinde yan etki yok.
  useEffect(() => {
    if (iosMu || !otomatikYuru) return;
    const hedefDugum = DUGUM_SOZLUGU[hedefId];
    if (!hedefDugum) return;

    const timer = setInterval(() => {
      const mevcut = simuleYRef.current;
      const fark = hedefDugum.y - mevcut;
      if (Math.abs(fark) <= 0.6) {
        simuleYAyarla(hedefDugum.y);
        setOtomatikYuru(false);
        return;
      }
      simuleYAyarla(Number((mevcut + Math.sign(fark) * 1.2).toFixed(2)));
    }, SIM_TIK_MS);

    return () => clearInterval(timer);
  }, [iosMu, otomatikYuru, hedefId, simuleYAyarla]);

  // Motor 2: Dijkstra. Türetilmiş değer olduğu için state değil useMemo.
  const rota = useMemo(
    () => dijkstraRotaBul(aktifDugumId, hedefId, KORIDOR_DUGUMLERI, KORIDOR_KENARLARI),
    [aktifDugumId, hedefId]
  );
  const rotaYolu = rota.yol;
  const kalanMesafe = rota.toplamMesafe;
  const rotaVar = rotaYolu.length > 0 && Number.isFinite(kalanMesafe);
  const ulasildi = aktifDugumId === hedefId;

  // Yön talimatı Dijkstra rotasındaki bir sonraki düğümden türetilir (snap ile tutarlıdır)
  const yonTalimati = useMemo(() => {
    const hedef = DUGUM_SOZLUGU[hedefId];
    if (!hedef) return { ikon: '🧭', baslik: 'Hedef seçin', detay: '' };

    const kapiAdi = hedef.ad ?? hedefId;

    if (ulasildi) {
      return { ikon: '🎉', baslik: 'Hedefe ulaştınız!', detay: `${kapiAdi} noktasındasınız.` };
    }

    const aktifDugum = DUGUM_SOZLUGU[aktifDugumId];
    const sonrakiDugum = rotaVar ? DUGUM_SOZLUGU[rotaYolu[1]] : undefined;
    if (!aktifDugum || !sonrakiDugum) {
      return { ikon: '⚠️', baslik: 'Rota bulunamadı', detay: 'Hedefe giden bir yol hesaplanamadı.' };
    }

    const ileriMi = sonrakiDugum.y > aktifDugum.y;
    const sureSn = Math.round(kalanMesafe / YURUME_HIZI_MS);
    return {
      ikon: ileriMi ? '⬆️' : '⬇️',
      baslik: ileriMi ? 'Koridor boyunca ileri yürüyün' : 'Geri dönüp koridorda ilerleyin',
      detay: `${kapiAdi} noktasına ${kalanMesafe.toFixed(0)} m (~${sureSn} sn)`,
    };
  }, [hedefId, aktifDugumId, ulasildi, rotaVar, rotaYolu, kalanMesafe]);

  // Haritada çizilecek rota segmentleri
  const rotaSegmentleri = useMemo(() => {
    const segmentler: Array<{ key: string; left: number; bottom: number; width: number; height: number }> = [];
    for (let i = 0; i < rotaYolu.length - 1; i++) {
      const a = DUGUM_SOZLUGU[rotaYolu[i]];
      const b = DUGUM_SOZLUGU[rotaYolu[i + 1]];
      if (!a || !b) continue;

      const x1 = xSol(a.x);
      const y1 = yAlt(a.y);
      const x2 = xSol(b.x);
      const y2 = yAlt(b.y);

      segmentler.push({
        key: `${a.id}-${b.id}`,
        left: Math.min(x1, x2) - 3,
        bottom: Math.min(y1, y2) - 3,
        width: Math.max(6, Math.abs(x2 - x1) + 6),
        height: Math.max(6, Math.abs(y2 - y1) + 6),
      });
    }
    return segmentler;
  }, [rotaYolu]);

  // ---- Yalnızca görünüm için türetilen değerler ----
  const hedefDugumu = DUGUM_SOZLUGU[hedefId];
  const sureSn = rotaVar ? Math.round(kalanMesafe / YURUME_HIZI_MS) : 0;
  const durumRozeti: { metin: string; ton: RozetTonu } = sinyalYok
    ? { metin: 'Sinyal Aranıyor', ton: 'uyari' }
    : ulasildi
      ? { metin: 'Hedefe Ulaşıldı', ton: 'basarili' }
      : { metin: 'Konum Belirlendi', ton: 'basarili' };

  return (
    <View>
      {/* ANA YÖNLENDİRME KARTI */}
      <View style={[stil.yonKart, ulasildi && stil.yonKartUlasti]}>
        <DurumRozeti metin={durumRozeti.metin} ton={durumRozeti.ton} />
        <View style={stil.yonGovde}>
          <Text style={stil.yonIkon}>{yonTalimati.ikon}</Text>
          <View style={{ flex: 1 }}>
            <Text style={stil.yonBaslik}>{yonTalimati.baslik}</Text>
            {yonTalimati.detay !== '' && <Text style={stil.yonDetay}>{yonTalimati.detay}</Text>}
          </View>
        </View>
      </View>

      {sinyalYok && (
        <View style={stil.uyariKart}>
          <Text style={stil.uyariMetin}>Beacon sinyali algılanamıyor, son konum korunuyor.</Text>
        </View>
      )}

      {/* HEDEF SEÇİMİ */}
      <View style={ortak.kart}>
        <Text style={ortak.kartBaslik}>Nereye gitmek istiyorsunuz?</Text>
        <View style={[ortak.satir, { marginTop: 12 }]}>
          {HEDEF_KAPILAR.map((k) => {
            const secili = k.id === hedefId;
            return (
              <TouchableOpacity
                key={k.id}
                style={[ortak.secimButon, secili && ortak.secimButonAktif]}
                onPress={() => {
                  setHedefId(k.id);
                  setOtomatikYuru(false);
                }}
              >
                <Text style={[ortak.secimYazi, secili && ortak.secimYaziAktif]}>{k.ad}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* ÖZET KUTULARI */}
      <View style={stil.statSatir}>
        <View style={stil.statKutu}>
          <Text style={stil.statDeger}>{rotaVar ? `${kalanMesafe.toFixed(0)} m` : '--'}</Text>
          <Text style={stil.statEtiket}>Kalan mesafe</Text>
        </View>
        <View style={stil.statKutu}>
          <Text style={stil.statDeger}>{rotaVar ? `~${sureSn} sn` : '--'}</Text>
          <Text style={stil.statEtiket}>Tahmini süre</Text>
        </View>
        <View style={stil.statKutu}>
          <Text style={stil.statDeger} numberOfLines={1}>
            {hedefDugumu ? kisaAd(hedefDugumu) : '--'}
          </Text>
          <Text style={stil.statEtiket}>Hedef</Text>
        </View>
      </View>

      {/* KONUM HARİTASININ KAYNAĞI */}
      <View style={stil.kaynakSatir}>
        <DurumRozeti
          metin={radyoHaritasiOlculen ? 'Konum haritası: ölçülen veri' : 'Konum haritası: teorik model'}
          ton={radyoHaritasiOlculen ? 'basarili' : 'uyari'}
        />
      </View>

      {/* KORİDOR HARİTASI */}
      <View style={ortak.kart}>
        <Text style={ortak.kartBaslik}>Koridor haritası</Text>
        <Text style={[ortak.kartAciklama, { marginTop: 4 }]}>
          {KORIDOR_GENISLIK} m × {KORIDOR_UZUNLUK} m, alt kısım koridorun başlangıcıdır.
        </Text>

        <View style={stil.haritaMerkez}>
          <View style={stil.koridorKutu}>
            <View style={stil.merkezCizgi} />

            {rotaSegmentleri.map((seg) => (
              <View
                key={seg.key}
                style={[stil.rotaCizgi, { left: seg.left, bottom: seg.bottom, width: seg.width, height: seg.height }]}
              />
            ))}

            {rotaYolu.map((dId) => {
              const d = DUGUM_SOZLUGU[dId];
              if (!d) return null;
              return <View key={`rd_${dId}`} style={[stil.rotaDurak, { left: xSol(d.x) - 4, bottom: yAlt(d.y) - 4 }]} />;
            })}

            {BEACON_KOORDINATLARI.map((b, idx) => (
              <View key={`beacon_${idx}`} style={[stil.beaconNokta, { left: xSol(b.x) - 7, bottom: yAlt(b.y) - 7 }]}>
                <Text style={stil.beaconEtiket}>B{idx + 1}</Text>
              </View>
            ))}

            {HEDEF_KAPILAR.map((k) => {
              const secili = k.id === hedefId;
              return (
                <View
                  key={`kapi_${k.id}`}
                  style={[stil.kapiIsaret, secili && stil.kapiIsaretSecili, { left: xSol(k.x) - 18, bottom: yAlt(k.y) - 9 }]}
                >
                  <Text style={[stil.kapiIsaretYazi, secili && stil.kapiIsaretYaziSecili]}>{kisaAd(k)}</Text>
                </View>
              );
            })}

            <View
              style={[stil.kullaniciNokta, { left: xSol(tahminiKonum.x) - 9, bottom: yAlt(tahminiKonum.y) - 9 }]}
            />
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
            <Text style={stil.legendYazi}>Hedef</Text>
          </View>
        </View>
      </View>

      {/* TEKNİK AYRINTILAR (katlanır) */}
      <View style={ortak.kart}>
        <TouchableOpacity style={ortak.gelismisTetik} onPress={() => setAyrintiAcik((a) => !a)}>
          <Text style={ortak.gelismisYazi}>Teknik ayrıntılar</Text>
          <Text style={ortak.gelismisYazi}>{ayrintiAcik ? '▲' : '▼'}</Text>
        </TouchableOpacity>
        {ayrintiAcik && (
          <View style={{ marginTop: 8 }}>
            <Text style={ortak.etiket}>Tahmini konum</Text>
            <Text style={stil.ayrintiYazi}>
              X: {tahminiKonum.x.toFixed(1)} m · Y: {tahminiKonum.y.toFixed(1)} m · Düğüm: {aktifDugumId}
            </Text>
            <Text style={[ortak.etiket, { marginTop: 12 }]}>Rota</Text>
            <Text style={stil.ayrintiYazi}>{rotaVar ? rotaYolu.join(' → ') : 'Hesaplanamadı'}</Text>
            <Text style={[ortak.etiket, { marginTop: 12 }]}>Radyo haritası</Text>
            <Text style={stil.ayrintiYazi}>
              {radyoHaritasiOlculen ? 'Saha ölçümlerinden üretildi' : 'Teorik model (path-loss)'} ·{' '}
              {(radyoHaritasi ?? ORNEK_RADYO_HARITASI).length} nokta
            </Text>
          </View>
        )}
      </View>

      {/* WEB / SİMÜLASYON YÜRÜME KONTROLLERİ */}
      {!iosMu && (
        <View style={ortak.kart}>
          <Text style={ortak.kartBaslik}>Test modu (simülasyon)</Text>
          <Text style={[ortak.kartAciklama, { marginTop: 4, marginBottom: 12 }]}>
            Gerçek beacon olmadan yürüyüşü deneyin. Şu anki konum: {simuleY.toFixed(1)} m
          </Text>
          <View style={stil.simSatir}>
            <TouchableOpacity
              style={stil.simButon}
              onPress={() => {
                setOtomatikYuru(false);
                simuleYAyarla(Math.max(0, Number((simuleYRef.current - SIM_ADIM_M).toFixed(1))));
              }}
            >
              <Text style={stil.simButonYazi}>⬇ Geri (-{SIM_ADIM_M} m)</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={stil.simButon}
              onPress={() => {
                setOtomatikYuru(false);
                simuleYAyarla(Math.min(KORIDOR_UZUNLUK, Number((simuleYRef.current + SIM_ADIM_M).toFixed(1))));
              }}
            >
              <Text style={stil.simButonYazi}>⬆ İleri (+{SIM_ADIM_M} m)</Text>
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
              simuleYAyarla(0);
            }}
          >
            <Text style={stil.sifirlaYazi}>↺ Başlangıca (0 m) Dön</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

// Ortak kart/etiket/buton stilleri Appstil.ts'ten gelir; burada yalnızca bu ekrana özel stiller var
const stil = StyleSheet.create({
  yonKart: {
    backgroundColor: RENK.mor,
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#8a2a6a',
  },
  yonKartUlasti: { backgroundColor: '#14532d', borderColor: '#166534' },
  yonGovde: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 12 },
  yonIkon: { fontSize: 38 },
  yonBaslik: { fontSize: 18, fontWeight: '800', color: '#ffffff' },
  yonDetay: { fontSize: 13, color: 'rgba(255,255,255,0.85)', marginTop: 3 },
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
  statEtiket: { fontSize: 11, fontWeight: '700', color: RENK.metinSoluk, marginTop: 3, textTransform: 'uppercase' },

  kaynakSatir: { marginBottom: 14 },

  haritaMerkez: { alignItems: 'center', paddingVertical: 10 },
  koridorKutu: {
    width: HARITA_GENISLIK_PX,
    height: HARITA_YUKSEKLIK_PX,
    backgroundColor: RENK.zeminAcik,
    borderWidth: 2,
    borderColor: '#334a7a',
    borderRadius: 10,
    position: 'relative',
  },
  merkezCizgi: {
    position: 'absolute',
    left: HARITA_GENISLIK_PX / 2 - 1,
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: '#1e2d4d',
  },
  rotaCizgi: { position: 'absolute', backgroundColor: RENK.ana, borderRadius: 4, zIndex: 2 },
  rotaDurak: { position: 'absolute', width: 8, height: 8, borderRadius: 4, backgroundColor: RENK.anaAcik, zIndex: 3 },
  beaconNokta: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 3,
    backgroundColor: RENK.morAcik,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 4,
  },
  beaconEtiket: { color: '#fff', fontSize: 7, fontWeight: '800' },
  kapiIsaret: {
    position: 'absolute',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: '#1e2d4d',
    borderWidth: 1,
    borderColor: '#334a7a',
    zIndex: 4,
  },
  kapiIsaretSecili: { backgroundColor: RENK.yesil, borderColor: '#15803d' },
  kapiIsaretYazi: { fontSize: 8, fontWeight: '800', color: '#e2e8f0' },
  kapiIsaretYaziSecili: { color: '#052e16' },
  kullaniciNokta: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: RENK.mavi,
    borderWidth: 3,
    borderColor: '#fff',
    zIndex: 6,
  },
  legendSatir: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 16, marginTop: 4 },
  legendOge: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendNokta: { width: 10, height: 10, borderRadius: 5 },
  legendYazi: { fontSize: 12, color: RENK.metinSoluk, fontWeight: '600' },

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