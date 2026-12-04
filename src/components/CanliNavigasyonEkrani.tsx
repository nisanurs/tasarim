import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Text, View, TouchableOpacity, Platform, StyleSheet } from 'react-native';
import { KalmanFiltresi1B } from '../algoritmalar/filtreler';
import { wknnKonumBul } from '../algoritmalar/konumlandirma';
import { dijkstraRotaBul, GrafDugumu } from '../algoritmalar/rota';
import {
  BEACON_KOORDINATLARI,
  KORIDOR_DUGUMLERI,
  KORIDOR_KENARLARI,
  HEDEF_KAPILAR,
  KORIDOR_GENISLIK,
  KORIDOR_UZUNLUK,
  MIN_RSSI,
  simuleRssiVektoru,
  ORNEK_RADYO_HARITASI,
} from '../data/koridorHaritasi';
import { RENK, styles as ortak } from '../styles/Appstil';

interface Props {
  canliRssiMap: Record<string, number>;
  aktif?: boolean; // Ekran görünür değilken işlem yapılmaz (sekme gizlenir, unmount edilmez)
}

const BEACON_SAYISI = 8;
const HARITA_GENISLIK_PX = 160;
const HARITA_YUKSEKLIK_PX = 460;
const KONUM_YUMUSATMA = 0.5;
const SNAP_HISTEREZ_M = 0.75;
const YURUME_HIZI_MS = 1.2; // m/sn, kalan süre tahmini için
const SIM_ADIM_M = 3;
const SIM_TIK_MS = 500;
const SIM_X_M = 3.0; // Simülasyonda kullanıcı koridor ortasında yürür

const DUGUM_SOZLUGU: Record<string, GrafDugumu> = Object.fromEntries(
  KORIDOR_DUGUMLERI.map((d) => [d.id, d])
);

const xSol = (x: number) => (x / KORIDOR_GENISLIK) * HARITA_GENISLIK_PX;
const yAlt = (y: number) => (y / KORIDOR_UZUNLUK) * HARITA_YUKSEKLIK_PX;
const kisaAd = (d: GrafDugumu) => (d.ad ?? d.id).split(' (')[0];

export const CanliNavigasyonEkrani: React.FC<Props> = ({ canliRssiMap, aktif = true }) => {
  const iosMu = Platform.OS === 'ios';

  // Simülasyon konumu (yalnızca Y; kullanıcı koridor ortasında yürür)
  const [simuleY, setSimuleY] = useState<number>(0);
  const simuleYRef = useRef<number>(0);
  const [otomatikYuru, setOtomatikYuru] = useState<boolean>(false);

  // İlk açılışta hedef, başlangıç düğümüyle aynı olmasın
  const [hedefId, setHedefId] = useState<string>(HEDEF_KAPILAR[1]?.id ?? HEDEF_KAPILAR[0]?.id ?? 'D1');

  const [tahminiKonum, setTahminiKonum] = useState<{ x: number; y: number }>({ x: SIM_X_M, y: 0 });
  const [aktifDugumId, setAktifDugumId] = useState<string>('D1');
  const [sinyalYok, setSinyalYok] = useState<boolean>(false);

  // 8 beacon için bağımsız 1B Kalman filtreleri (Q=0.1, R=4)
  const kalmanFiltreleriRef = useRef<KalmanFiltresi1B[]>(
    Array.from({ length: BEACON_SAYISI }, () => new KalmanFiltresi1B(0.1, 4))
  );
  const oncekiKonumRef = useRef<{ x: number; y: number }>({ x: SIM_X_M, y: 0 });
  const aktifDugumRef = useRef<string>('D1');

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
    const hamKonum = wknnKonumBul(filtreliVektor, ORNEK_RADYO_HARITASI, 4);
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
      konumuIsle(simuleRssiVektoru(SIM_X_M, simuleYRef.current));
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

  return (
    <View>
      {/* HEDEF KAPI SEÇİMİ */}
      <View style={ortak.kart}>
        <Text style={ortak.etiket}>Hedef Kapı / Nokta Seçin</Text>
        <View style={stil.kapiSatir}>
          {HEDEF_KAPILAR.map((k) => {
            const secili = k.id === hedefId;
            return (
              <TouchableOpacity
                key={k.id}
                style={[stil.kapiButon, secili && stil.kapiButonAktif]}
                onPress={() => {
                  setHedefId(k.id);
                  setOtomatikYuru(false);
                }}
              >
                <Text style={[stil.kapiYazi, secili && stil.kapiYaziAktif]}>{k.ad}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* YÖNLENDİRME TALİMAT KARTI */}
      <View style={[stil.yonKart, ulasildi && stil.yonKartUlasti]}>
        <Text style={stil.yonIkon}>{yonTalimati.ikon}</Text>
        <View style={{ flex: 1 }}>
          <Text style={stil.yonBaslik}>{yonTalimati.baslik}</Text>
          <Text style={stil.yonDetay}>{yonTalimati.detay}</Text>
          <Text style={stil.rotaZincir}>
            Rota: {rotaVar ? rotaYolu.join(' → ') : 'Hesaplanamadı'}
          </Text>
        </View>
      </View>

      {sinyalYok && (
        <View style={stil.uyariKart}>
          <Text style={stil.uyariMetin}>⚠️ Beacon sinyali algılanamıyor, son konum korunuyor.</Text>
        </View>
      )}

      {/* 2D ÖLÇEKLİ KORİDOR HARİTASI */}
      <View style={ortak.kart}>
        <View style={stil.haritaBaslikSatir}>
          <Text style={stil.haritaBaslik}>
            Canlı Koridor Haritası ({KORIDOR_GENISLIK} m × {KORIDOR_UZUNLUK} m)
          </Text>
          <Text style={stil.koordinatBadge}>
            X:{tahminiKonum.x.toFixed(1)} Y:{tahminiKonum.y.toFixed(1)}
          </Text>
        </View>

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
                  <Text style={stil.kapiIsaretYazi}>{kisaAd(k)}</Text>
                </View>
              );
            })}

            <View
              style={[stil.kullaniciNokta, { left: xSol(tahminiKonum.x) - 9, bottom: yAlt(tahminiKonum.y) - 9 }]}
            />
          </View>
        </View>

        <View style={stil.legendSatir}>
          <Text style={stil.legendYazi}>🔵 Sen</Text>
          <Text style={stil.legendYazi}>🟠 Aktif Rota</Text>
          <Text style={stil.legendYazi}>🟣 Beacon</Text>
          <Text style={stil.legendYazi}>🟢 Hedef Kapı</Text>
        </View>
      </View>

      {/* WEB / SİMÜLASYON YÜRÜME KONTROLLERİ */}
      {!iosMu && (
        <View style={ortak.kart}>
          <Text style={ortak.etiket}>Simülasyon Kontrolleri (Y: {simuleY.toFixed(1)} m)</Text>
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
            <Text style={stil.otoButonYazi}>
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

// Ortak kart/etiket stilleri Appstil.ts'ten gelir; burada yalnızca bu ekrana özel stiller var
const stil = StyleSheet.create({
  kapiSatir: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  kapiButon: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: RENK.cizgi,
  },
  kapiButonAktif: { backgroundColor: RENK.ana, borderColor: RENK.ana },
  kapiYazi: { fontSize: 12, fontWeight: '600', color: RENK.metin },
  kapiYaziAktif: { color: '#fff' },
  yonKart: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: '#3b82f6',
  },
  yonKartUlasti: { backgroundColor: '#f0fdf4', borderColor: RENK.yesil },
  yonIkon: { fontSize: 28 },
  yonBaslik: { fontSize: 15, fontWeight: '800', color: '#1e3a8a' },
  yonDetay: { fontSize: 12, color: '#334155', marginTop: 2 },
  rotaZincir: { fontSize: 11, color: '#64748b', marginTop: 4, fontWeight: '600' },
  uyariKart: {
    backgroundColor: '#fef2f2',
    padding: 10,
    borderRadius: 8,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#ef4444',
  },
  uyariMetin: { color: '#b91c1c', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  haritaBaslikSatir: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  haritaBaslik: { flexShrink: 1, fontSize: 13, fontWeight: '700', color: RENK.metin },
  koordinatBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563eb',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  haritaMerkez: { alignItems: 'center', paddingVertical: 6 },
  koridorKutu: {
    width: HARITA_GENISLIK_PX,
    height: HARITA_YUKSEKLIK_PX,
    backgroundColor: '#f8fafc',
    borderWidth: 2,
    borderColor: '#94a3b8',
    borderRadius: 8,
    position: 'relative',
  },
  merkezCizgi: {
    position: 'absolute',
    left: HARITA_GENISLIK_PX / 2 - 1,
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: '#e2e8f0',
  },
  rotaCizgi: { position: 'absolute', backgroundColor: '#f59e0b', borderRadius: 4, zIndex: 2 },
  rotaDurak: { position: 'absolute', width: 8, height: 8, borderRadius: 4, backgroundColor: '#d97706', zIndex: 3 },
  beaconNokta: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 3,
    backgroundColor: '#7c3aed',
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
    backgroundColor: '#e2e8f0',
    borderWidth: 1,
    borderColor: '#94a3b8',
    zIndex: 4,
  },
  kapiIsaretSecili: { backgroundColor: '#22c55e', borderColor: '#15803d' },
  kapiIsaretYazi: { fontSize: 8, fontWeight: '800', color: '#0f172a' },
  kullaniciNokta: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#2563eb',
    borderWidth: 3,
    borderColor: '#fff',
    zIndex: 6,
  },
  legendSatir: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 10 },
  legendYazi: { fontSize: 11, color: RENK.metinSoluk, fontWeight: '600' },
  simSatir: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  simButon: { flex: 1, backgroundColor: '#e2e8f0', padding: 10, borderRadius: 8, alignItems: 'center' },
  simButonYazi: { fontWeight: '700', color: '#1e293b', fontSize: 13 },
  otoButon: { backgroundColor: '#2563eb', padding: 11, borderRadius: 8, alignItems: 'center', marginBottom: 6 },
  otoButonAktif: { backgroundColor: '#dc2626' },
  otoButonYazi: { color: '#fff', fontWeight: '700', fontSize: 13 },
  sifirlaButon: { padding: 8, alignItems: 'center' },
  sifirlaYazi: { color: '#64748b', fontSize: 12, fontWeight: '600' },
});