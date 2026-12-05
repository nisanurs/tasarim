import { Platform, StyleSheet } from 'react-native';

// Renk paleti: koyu lacivert zemin, koyu mor başlık, turkuaz vurgu
export const RENK = {
    zemin: '#0b1220',
    zeminAcik: '#0f1a30',
    kart: '#141f36',
    kartUst: '#1b2a47',
    cizgi: '#26365a',
    metin: '#f1f5f9',
    metinSoluk: '#94a3b8',
    mor: '#631a4b',
    morAcik: '#a855f7',
    ana: '#14b8a6',
    anaAcik: '#5eead4',
    anaZemin: 'rgba(20,184,166,0.14)',
    yesil: '#22c55e',
    yesilZemin: 'rgba(34,197,94,0.14)',
    kirmizi: '#f87171',
    kirmiziZemin: 'rgba(248,113,113,0.14)',
    turuncu: '#fbbf24',
    turuncuZemin: 'rgba(251,191,36,0.14)',
    mavi: '#38bdf8',
};

const imlec: any = Platform.select({ web: { cursor: 'pointer' }, default: {} });

export const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: RENK.zemin },
    scroll: { padding: 16, paddingBottom: 56, maxWidth: 1080, width: '100%', alignSelf: 'center' },

    // ---- Üst bant (üst boşluk App.tsx'te güvenli alandan eklenir) ----
    header: { backgroundColor: RENK.mor, paddingBottom: 14, paddingHorizontal: 16 },
    headerIc: { flexDirection: 'row', alignItems: 'center', gap: 12, maxWidth: 1080, width: '100%', alignSelf: 'center' },
    baslik: { fontSize: 22, fontWeight: '800', color: '#ffffff', letterSpacing: 0.3 },
    altBaslik: { fontSize: 12, color: '#e9c4dc', marginTop: 2 },
    rozet: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.14)', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999 },
    rozetNokta: { width: 8, height: 8, borderRadius: 4 },
    rozetYazi: { fontSize: 12, fontWeight: '700', color: '#ffffff' },

    // ---- Durum bandı (izin / Bluetooth / depolama uyarıları) ----
    durumBandi: { paddingHorizontal: 16, paddingTop: 10, maxWidth: 1080, width: '100%', alignSelf: 'center' },
    uyariYazi: { fontSize: 13, fontWeight: '600', lineHeight: 18, color: RENK.turuncu, backgroundColor: RENK.turuncuZemin, borderWidth: 1, borderColor: 'rgba(251,191,36,0.35)', padding: 10, borderRadius: 12, marginBottom: 10, overflow: 'hidden' },
    uyariKritik: { color: RENK.kirmizi, backgroundColor: RENK.kirmiziZemin, borderColor: 'rgba(248,113,113,0.4)' },

    // ---- Sekmeler ----
    sekmeSerit: { flexDirection: 'row', backgroundColor: RENK.zeminAcik, borderRadius: 14, padding: 4, marginBottom: 12, borderWidth: 1, borderColor: RENK.cizgi, maxWidth: 520, width: '100%', alignSelf: 'center' },
    sekme: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, ...imlec },
    sekmeAktif: { backgroundColor: RENK.ana },
    sekmeYazi: { fontSize: 14, fontWeight: '700', color: RENK.metinSoluk },
    sekmeYaziAktif: { color: '#032b27' },

    // ---- Yönlendirme kutusu ("şimdi ne yapmalıyım") ----
    yonlendirmeKutu: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: RENK.anaZemin, borderWidth: 1, borderColor: 'rgba(20,184,166,0.35)', borderRadius: 14, padding: 12, marginBottom: 14, maxWidth: 720, width: '100%', alignSelf: 'center' },
    yonlendirmeIkon: { fontSize: 18 },
    yonlendirmeYazi: { flex: 1, fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: '#ccfbf1' },

    veriKolon: { width: '100%', maxWidth: 720, alignSelf: 'center' },

    // ---- Kartlar ----
    kart: { backgroundColor: RENK.kart, borderRadius: 18, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: RENK.cizgi },
    kartBaslikSatir: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
    adimRozet: { width: 26, height: 26, borderRadius: 13, backgroundColor: RENK.mor, alignItems: 'center', justifyContent: 'center' },
    adimRozetYazi: { color: '#ffffff', fontSize: 13, fontWeight: '800' },
    kartBaslik: { flexShrink: 1, fontSize: 16, fontWeight: '800', color: RENK.metin },
    kartAciklama: { fontSize: 12.5, lineHeight: 18, color: RENK.metinSoluk, marginTop: 10 },
    etiket: { fontSize: 12, fontWeight: '700', color: RENK.metinSoluk, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.6 },
    altBilgi: { fontSize: 12, fontWeight: '600', color: RENK.metinSoluk, textAlign: 'center', marginTop: 10 },
    basariYazi: { fontSize: 13, fontWeight: '700', color: RENK.yesil, textAlign: 'center', marginTop: 10 },
    ayirici: { height: 1, backgroundColor: RENK.cizgi, marginVertical: 14 },

    // ---- Seçim butonları (hap şeklinde) ----
    satir: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    secimButon: { minHeight: 44, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, backgroundColor: RENK.zeminAcik, borderWidth: 1, borderColor: RENK.cizgi, ...imlec },
    secimButonAktif: { backgroundColor: RENK.anaZemin, borderColor: RENK.ana },
    secimYazi: { fontSize: 13, fontWeight: '700', color: '#cbd5e1' },
    secimYaziAktif: { color: RENK.anaAcik },
    noktaKontrol: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    okButon: { minHeight: 44, justifyContent: 'center', backgroundColor: RENK.zeminAcik, borderWidth: 1, borderColor: RENK.cizgi, paddingHorizontal: 14, borderRadius: 12, ...imlec },
    okYazi: { fontWeight: '700', color: RENK.metin },
    aktifNoktaKutu: { flex: 1, alignItems: 'center' },
    aktifNoktaYazi: { fontSize: 22, fontWeight: '800', color: RENK.anaAcik, textAlign: 'center' },
    aktifNoktaAlt: { fontSize: 12, color: RENK.metinSoluk, marginTop: 2 },

    // ---- Kayıt kontrolü ----
    sayacYazi: { fontSize: 36, fontWeight: '800', textAlign: 'center', color: RENK.metin },
    sayacAlt: { fontSize: 12, textAlign: 'center', color: RENK.metinSoluk, marginBottom: 12 },
    ilerlemeCubugu: { height: 8, backgroundColor: RENK.cizgi, borderRadius: 4, overflow: 'hidden', marginBottom: 14 },
    ilerlemeDolgu: { height: '100%', backgroundColor: RENK.ana, borderRadius: 4 },
    anaButon: { padding: 16, borderRadius: 14, alignItems: 'center', ...imlec },
    baslatButon: { backgroundColor: RENK.ana },
    durdurButon: { backgroundColor: '#dc2626' },
    waypointButon: { backgroundColor: '#0369a1', padding: 16, borderRadius: 14, alignItems: 'center', marginTop: 10, ...imlec },
    exportButon: { backgroundColor: RENK.mor, padding: 16, borderRadius: 14, alignItems: 'center', ...imlec },
    silButon: { backgroundColor: 'transparent', borderWidth: 1, borderColor: 'rgba(248,113,113,0.5)', marginTop: 8 },
    anaButonYazi: { color: '#ffffff', fontWeight: '800', fontSize: 15, textAlign: 'center' },
    koyuButonYazi: { color: '#032b27', fontWeight: '800', fontSize: 15, textAlign: 'center' },
    silButonYazi: { color: RENK.kirmizi, fontWeight: '800', fontSize: 15, textAlign: 'center' },

    // ---- Beacon sinyal kutuları ----
    // %22 x 4 + 3 boşluk: dar ekranlarda (320px) satır kırılmasın diye %23'ten düşürüldü
    beaconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' },
    beaconKutu: { width: '22%', backgroundColor: RENK.zeminAcik, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', borderWidth: 1, borderColor: RENK.cizgi },
    beaconKutuVurgulu: { borderColor: RENK.morAcik, borderWidth: 2 },
    beaconAd: { fontWeight: '800', color: RENK.metin, textAlign: 'center' },
    beaconDeger: { fontSize: 12, color: RENK.kirmizi, fontWeight: '700', marginTop: 2, textAlign: 'center' },
    beaconKalite: { fontSize: 12, fontWeight: '800', marginTop: 2, textAlign: 'center' },
    beaconDbm: { fontSize: 10, color: RENK.metinSoluk, marginTop: 1, textAlign: 'center' },
    sinyalCubuk: { height: 6, width: '100%', backgroundColor: RENK.cizgi, borderRadius: 3, overflow: 'hidden', marginTop: 6 },
    sinyalDolgu: { height: '100%', borderRadius: 3 },

    // ---- Canlı filtreleme kutusu ----
    filtreKutu: { width: '30%' },
    maDeger: { color: RENK.mavi },
    kalmanDeger: { color: RENK.ana },

    // ---- Katlanır bölüm başlığı ----
    gelismisTetik: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44, paddingHorizontal: 4, ...imlec },
    gelismisYazi: { fontSize: 13, fontWeight: '700', color: RENK.metinSoluk },
});