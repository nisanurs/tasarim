import React from 'react';
import { Text, View } from 'react-native';
import { MIN_RSSI } from '../data/koridorHaritasi';
import { styles } from '../styles/Appstil';

interface CanliFiltreKartiProps {
    beaconAdi: string;
    ham: number;
    ma: number;
    kalman: number;
}

// Sinyal yokken (-100) eski değeri değil "--" göster
const goster = (deger: number) => (deger <= MIN_RSSI ? '--' : `${deger} dBm`);

export function CanliFiltreKarti({ beaconAdi, ham, ma, kalman }: CanliFiltreKartiProps) {
    return (
        <View style={styles.kart}>
            <Text style={styles.kartBaslik}>{beaconAdi} filtre karşılaştırması</Text>
            <Text style={styles.kartAciklama}>
                Aynı sinyalin ham değeri, hareketli ortalaması ve Kalman çıktısı. Filtreli değerler daha az dalgalanır.
            </Text>
            <View style={[styles.satir, { marginTop: 12 }]}>
                <View style={[styles.beaconKutu, styles.filtreKutu]}>
                    <Text style={styles.beaconAd}>Ham</Text>
                    <Text style={styles.beaconDeger}>{goster(ham)}</Text>
                </View>
                <View style={[styles.beaconKutu, styles.filtreKutu]}>
                    <Text style={styles.beaconAd}>Hareketli Ort.</Text>
                    <Text style={[styles.beaconDeger, styles.maDeger]}>{goster(ma)}</Text>
                </View>
                <View style={[styles.beaconKutu, styles.filtreKutu]}>
                    <Text style={styles.beaconAd}>Kalman</Text>
                    <Text style={[styles.beaconDeger, styles.kalmanDeger]}>{goster(kalman)}</Text>
                </View>
            </View>
        </View>
    );
}