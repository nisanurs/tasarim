import React from 'react';
import { Text, View } from 'react-native';
import { styles } from '../styles/Appstil';

interface CanliFiltreKartiProps {
    beaconAdi: string;
    ham: number;
    ma: number;
    kalman: number;
}

export function CanliFiltreKarti({ beaconAdi, ham, ma, kalman }: CanliFiltreKartiProps) {
    return (
        <View style={styles.kart}>
            <Text style={styles.etiket}>{beaconAdi} Canlı Filtre Karşılaştırması</Text>
            <View style={styles.satir}>
                <View style={[styles.beaconKutu, { width: '31%' }]}>
                    <Text style={styles.beaconAd}>Ham RSSI</Text>
                    <Text style={styles.beaconDeger}>{ham} dBm</Text>
                </View>
                <View style={[styles.beaconKutu, { width: '31%' }]}>
                    <Text style={styles.beaconAd}>Hareketli Ort.</Text>
                    <Text style={[styles.beaconDeger, { color: '#0284c7' }]}>{ma} dBm</Text>
                </View>
                <View style={[styles.beaconKutu, { width: '31%' }]}>
                    <Text style={styles.beaconAd}>Kalman (1B)</Text>
                    <Text style={[styles.beaconDeger, { color: '#16a34a' }]}>{kalman} dBm</Text>
                </View>
            </View>
        </View>
    );
}