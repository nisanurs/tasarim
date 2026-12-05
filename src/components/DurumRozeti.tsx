import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

export type RozetTonu = 'basarili' | 'uyari' | 'hata' | 'bilgi';

interface DurumRozetiProps {
    metin: string;
    ton?: RozetTonu;
}

const TON_RENKLERI: Record<RozetTonu, { zemin: string; yazi: string }> = {
    basarili: { zemin: 'rgba(34,197,94,0.18)', yazi: '#4ade80' },
    uyari: { zemin: 'rgba(251,191,36,0.18)', yazi: '#fbbf24' },
    hata: { zemin: 'rgba(248,113,113,0.18)', yazi: '#f87171' },
    bilgi: { zemin: 'rgba(20,184,166,0.18)', yazi: '#5eead4' },
};

// Anlaşılır durum rozeti (ör. "Tarama Aktif", "Konum Belirlendi")
export function DurumRozeti({ metin, ton = 'bilgi' }: DurumRozetiProps) {
    const renk = TON_RENKLERI[ton];
    return (
        <View style={[stil.rozet, { backgroundColor: renk.zemin }]}>
            <View style={[stil.nokta, { backgroundColor: renk.yazi }]} />
            <Text style={[stil.yazi, { color: renk.yazi }]}>{metin}</Text>
        </View>
    );
}

const stil = StyleSheet.create({
    rozet: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        alignSelf: 'flex-start',
        paddingVertical: 5,
        paddingHorizontal: 10,
        borderRadius: 999,
    },
    nokta: { width: 7, height: 7, borderRadius: 4 },
    yazi: { fontSize: 12, fontWeight: '700' },
});