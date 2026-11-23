import { StyleSheet } from 'react-native';

export const styles = StyleSheet.create({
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

//Canlı filtreleme kutusu için stiller
    filtreKutu: {
        width: '31%',
    },
    maDeger: {
        color: '#0284c7',
    },
    kalmanDeger: {
        color: '#16a34a',
    },
});