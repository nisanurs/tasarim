import { Platform, StyleSheet } from 'react-native';

// Renk paleti
export const RENK = {
    zemin: '#f1f5f9',
    lacivert: '#0b1b3a',
    kart: '#ffffff',
    cizgi: '#e2e8f0',
    metin: '#0f172a',
    metinSoluk: '#64748b',
    ana: '#2563eb',
    anaAcik: '#dbeafe',
    yesil: '#16a34a',
    kirmizi: '#dc2626',
    turuncu: '#f59e0b',
};

// Platforma göre gölge (web'de boxShadow, iOS'ta shadow*, Android'de elevation)
const golge: any = Platform.select({
    web: { boxShadow: '0 1px 3px rgba(15,23,42,0.08), 0 1px 2px rgba(15,23,42,0.06)' },
    default: { elevation: 2, shadowColor: '#0f172a', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 4 },
});
const imlec: any = Platform.select({ web: { cursor: 'pointer' }, default: {} });

export const styles = StyleSheet.create({
    // Üst güvenli alan (çentik/Dynamic Island) header içinde App.tsx'ten eklenir
    container: { flex: 1, backgroundColor: RENK.zemin },
    scroll: { padding: 16, paddingBottom: 56, maxWidth: 1080, width: '100%', alignSelf: 'center' },

    // ---- Üst bant ----
    header: { backgroundColor: RENK.lacivert, paddingVertical: 14, paddingHorizontal: 16 },
    headerIc: { flexDirection: 'row', alignItems: 'center', gap: 12, maxWidth: 1080, width: '100%', alignSelf: 'center' },
    baslik: { fontSize: 20, fontWeight: '800', color: '#ffffff', letterSpacing: 0.3 },
    altBaslik: { fontSize: 12, color: '#94a3b8', marginTop: 2 },
    rozet: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.12)', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 999 },
    rozetNokta: { width: 8, height: 8, borderRadius: 4 },
    rozetYazi: { fontSize: 12, fontWeight: '700', color: '#e2e8f0' },

    // ---- Durum bandı (izin / Bluetooth / depolama uyarıları) ----
    durumBandi: { paddingHorizontal: 16, paddingTop: 10, maxWidth: 1080, width: '100%', alignSelf: 'center' },
    uyariKritik: { color: '#b91c1c', backgroundColor: '#fef2f2' },

    // ---- Sekmeler (segmented control) ----
    sekmeSerit: { flexDirection: 'row', backgroundColor: RENK.cizgi, borderRadius: 14, padding: 4, marginBottom: 16, maxWidth: 520, width: '100%', alignSelf: 'center' },
    sekme: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, ...imlec },
    sekmeAktif: { backgroundColor: '#ffffff', ...golge },
    sekmeYazi: { fontSize: 14, fontWeight: '700', color: RENK.metinSoluk },
    sekmeYaziAktif: { color: RENK.ana },

    // ---- Kartlar ----
    kart: { backgroundColor: RENK.kart, borderRadius: 16, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: RENK.cizgi, ...golge },
    etiket: { fontSize: 13, fontWeight: '700', color: RENK.metinSoluk, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.6 },
    uyariYazi: { fontSize: 13, fontWeight: '600', color: '#92400e', backgroundColor: '#fef3c7', padding: 10, borderRadius: 10, marginBottom: 10, overflow: 'hidden' },
    altBilgi: { fontSize: 12, fontWeight: '600', color: RENK.metinSoluk, textAlign: 'center', marginTop: 10 },
    basariYazi: { fontSize: 13, fontWeight: '700', color: RENK.yesil, textAlign: 'center', marginTop: 10 },
    veriKolon: { width: '100%', maxWidth: 720, alignSelf: 'center' },

    // ---- Seçim butonları (hap şeklinde) ----
    satir: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    secimButon: { minHeight: 44, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: RENK.cizgi, ...imlec },
    secimButonAktif: { backgroundColor: RENK.ana, borderColor: RENK.ana },
    secimYazi: { fontSize: 13, fontWeight: '700', color: '#334155' },
    secimYaziAktif: { color: '#fff' },
    noktaKontrol: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    okButon: { minHeight: 44, justifyContent: 'center', backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: RENK.cizgi, paddingHorizontal: 14, borderRadius: 12, ...imlec },
    okYazi: { fontWeight: '700', color: RENK.metin },
    aktifNoktaYazi: { fontSize: 22, fontWeight: '800', color: RENK.ana, flexShrink: 1, textAlign: 'center' },

    // ---- Kayıt kontrolü ----
    sayacYazi: { fontSize: 20, fontWeight: '800', textAlign: 'center', marginBottom: 10, color: RENK.metin },
    ilerlemeCubugu: { height: 8, backgroundColor: RENK.cizgi, borderRadius: 4, overflow: 'hidden', marginBottom: 14 },
    ilerlemeDolgu: { height: '100%', backgroundColor: RENK.yesil, borderRadius: 4 },
    anaButon: { padding: 15, borderRadius: 12, alignItems: 'center', ...imlec },
    baslatButon: { backgroundColor: RENK.yesil },
    durdurButon: { backgroundColor: RENK.kirmizi },
    waypointButon: { backgroundColor: '#0284c7', padding: 15, borderRadius: 12, alignItems: 'center', marginTop: 10, ...imlec },
    exportButon: { backgroundColor: '#7c3aed', padding: 15, borderRadius: 12, alignItems: 'center', ...imlec },
    silButon: { backgroundColor: RENK.kirmizi, marginTop: 8 },
    anaButonYazi: { color: '#fff', fontWeight: '800', fontSize: 15, textAlign: 'center' },

    // ---- Beacon sinyal kutuları ----
    // %22 x 4 + 3 boşluk: dar ekranlarda (320px) satır kırılmasın diye %23'ten düşürüldü
    beaconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' },
    beaconKutu: { width: '22%', backgroundColor: '#f8fafc', paddingVertical: 10, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', borderWidth: 1, borderColor: RENK.cizgi },
    beaconKutuVurgulu: { borderColor: RENK.yesil, borderWidth: 2 },
    beaconAd: { fontWeight: '800', color: RENK.metin, textAlign: 'center' },
    beaconDeger: { fontSize: 12, color: RENK.kirmizi, fontWeight: '700', marginTop: 2, textAlign: 'center' },
    sinyalCubuk: { height: 6, width: '100%', backgroundColor: RENK.cizgi, borderRadius: 3, overflow: 'hidden', marginTop: 6 },
    sinyalDolgu: { height: '100%', borderRadius: 3 },

    // ---- Canlı filtreleme kutusu ----
    filtreKutu: { width: '30%' },
    maDeger: { color: '#0284c7' },
    kalmanDeger: { color: '#16a34a' },
});