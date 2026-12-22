import React, { useState, useRef, useEffect, useCallback } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert, Platform } from 'react-native';
import { Pedometer, Magnetometer, Accelerometer } from 'expo-sensors';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { RENK, styles as ortak } from '../styles/Appstil';

let KonumModulu: any = null;
try {
    KonumModulu = require('expo-location');
} catch {
    KonumModulu = null;
}

interface Props {
    canliRssiMap: Record<string, number>;
}

const ISARET_NOKTALARI = [0, 3, 6, 9];
const ORNEKLEME_MS = 200; // Saniyede 5 satır sensör + RSSI kaydı

export const YuruyusKaydedici: React.FC<Props> = ({ canliRssiMap }) => {
    const [kayitAktif, setKayitAktif] = useState<boolean>(false);
    const [satirSayisi, setSatirSayisi] = useState<number>(0);
    const [sonIsaret, setSonIsaret] = useState<number | null>(null);
    const [adimToplam, setAdimToplam] = useState<number>(0);

    const satirlarRef = useRef<string[]>([]);
    const baslangicMsRef = useRef<number>(0);
    const rssiRef = useRef<Record<string, number>>(canliRssiMap);
    const pusulaRef = useRef<number>(-1);
    const ivmeRef = useRef<{ x: number; y: number; z: number }>({ x: 0, y: 0, z: 0 });
    const sonOkunanAdimRef = useRef<number>(0);

    useEffect(() => {
        rssiRef.current = canliRssiMap;
    }, [canliRssiMap]);

    const satirEkle = useCallback(
        (olayTipi: string, adimArtisi = 0, gercekY: string = '') => {
            const zamanMs = Date.now();
            const gecenSn = ((zamanMs - baslangicMsRef.current) / 1000).toFixed(3);
            const rssi = rssiRef.current;
            const b1 = rssi['B1'] ?? -100;
            const b2 = rssi['B2'] ?? -100;
            const b3 = rssi['B3'] ?? -100;
            const ivme = ivmeRef.current;
            const pusula = pusulaRef.current >= 0 ? pusulaRef.current.toFixed(1) : '';

            const satir = [
                zamanMs,
                gecenSn,
                olayTipi,
                adimArtisi,
                pusula,
                ivme.x.toFixed(3),
                ivme.y.toFixed(3),
                ivme.z.toFixed(3),
                b1,
                b2,
                b3,
                gercekY,
            ].join(',');

            satirlarRef.current.push(satir);
            if (satirlarRef.current.length % 5 === 0 || olayTipi !== 'ORNEK') {
                setSatirSayisi(satirlarRef.current.length);
            }
        },
        []
    );

    // Kayıt aktifken sensörleri ve zamanlayıcıyı dinle
    useEffect(() => {
        if (!kayitAktif || Platform.OS === 'web') return;

        let iptal = false;
        let konumAboneligi: { remove: () => void } | null = null;
        let pedometreAboneligi: { remove: () => void } | null = null;
        const sensorAbonelikleri: Array<{ remove: () => void }> = [];

        Accelerometer.setUpdateInterval(100);
        sensorAbonelikleri.push(
            Accelerometer.addListener((v) => {
                ivmeRef.current = { x: v.x, y: v.y, z: v.z };
            })
        );

        Magnetometer.setUpdateInterval(200);
        sensorAbonelikleri.push(
            Magnetometer.addListener(() => {
                // Yalnızca expo-location yoksa yedek kullanım için tutulur
            })
        );

        (async () => {
            // 1) Eğim düzeltmeli pusula
            if (KonumModulu) {
                try {
                    const izin = await KonumModulu.requestForegroundPermissionsAsync();
                    if (izin.status === 'granted' && !iptal) {
                        konumAboneligi = await KonumModulu.watchHeadingAsync((h: any) => {
                            const aci = h.magHeading >= 0 ? h.magHeading : h.trueHeading;
                            if (aci >= 0) pusulaRef.current = aci;
                        });
                    }
                } catch {
                    // Pusula izni alınamazsa boş bırakılır
                }
            }

            // 2) Adım sayar olayları
            try {
                const uygun = await Pedometer.isAvailableAsync();
                if (uygun && !iptal) {
                    sonOkunanAdimRef.current = 0;
                    pedometreAboneligi = Pedometer.watchStepCount((sonuc) => {
                        const artis = Math.max(0, sonuc.steps - sonOkunanAdimRef.current);
                        sonOkunanAdimRef.current = sonuc.steps;
                        if (artis > 0) {
                            setAdimToplam(sonuc.steps);
                            satirEkle('ADIM', artis, '');
                        }
                    });
                }
            } catch {
                // Pedometre yoksa devam et
            }
        })();

        // Periyodik RSSI + sensör örneklemesi
        const zamanlayici = setInterval(() => {
            satirEkle('ORNEK', 0, '');
        }, ORNEKLEME_MS);

        return () => {
            iptal = true;
            clearInterval(zamanlayici);
            konumAboneligi?.remove();
            pedometreAboneligi?.remove();
            sensorAbonelikleri.forEach((a) => a.remove());
        };
    }, [kayitAktif, satirEkle]);

    const kaydiBaslat = () => {
        baslangicMsRef.current = Date.now();
        satirlarRef.current = [
            'zaman_ms,gecen_sn,olay,adim_artisi,pusula_derece,ivme_x,ivme_y,ivme_z,b1_rssi,b2_rssi,b3_rssi,gercek_y_m',
        ];
        setSatirSayisi(0);
        setAdimToplam(0);
        setSonIsaret(null);
        setKayitAktif(true);
    };

    const isaretKoy = (metre: number) => {
        if (!kayitAktif) return;
        setSonIsaret(metre);
        satirEkle('ISARET', 0, String(metre));
    };

    const kaydiDurdurVePaylas = async () => {
        setKayitAktif(false);
        const icerik = satirlarRef.current.join('\n');
        const dosyaAdi = `yuruyus_${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
        const dosyaYolu = `${FileSystem.documentDirectory}${dosyaAdi}`;

        try {
            await FileSystem.writeAsStringAsync(dosyaYolu, icerik, {
                encoding: FileSystem.EncodingType.UTF8,
            });
            const paylasilabilir = await Sharing.isAvailableAsync();
            if (paylasilabilir) {
                await Sharing.shareAsync(dosyaYolu, {
                    mimeType: 'text/csv',
                    dialogTitle: 'Yürüyüş CSV Kaydını Paylaş',
                });
            } else {
                Alert.alert('Kaydedildi', `Dosya konumu: ${dosyaYolu}`);
            }
        } catch (hata) {
            Alert.alert('Hata', 'CSV dosyası kaydedilirken bir sorun oluştu.');
        }
    };

    return (
        <View style={ortak.kart}>
            <Text style={ortak.kartBaslik}>Yürüyüş Ham Veri Kaydedici (CSV)</Text>
            <Text style={[ortak.kartAciklama, { marginTop: 4, marginBottom: 12 }]}>
                {kayitAktif
                    ? `Kayıt sürüyor · ${satirSayisi} satır · ${adimToplam} adım${sonIsaret !== null ? ` · Son işaret: ${sonIsaret}m` : ''}`
                    : 'Yürüyüşe başlamadan önce başlatın; yerdeki işaretlerden geçerken ilgili metreye dokunun.'}
            </Text>

            <TouchableOpacity
                style={[stil.anaButon, kayitAktif && stil.durdurButon]}
                onPress={kayitAktif ? kaydiDurdurVePaylas : kaydiBaslat}
            >
                <Text style={stil.anaButonYazi}>
                    {kayitAktif ? '⏹ Kaydı Bitir ve CSV Paylaş' : '⏺ Kaydı Başlat'}
                </Text>
            </TouchableOpacity>

            {kayitAktif && (
                <View style={stil.isaretSatir}>
                    {ISARET_NOKTALARI.map((m) => (
                        <TouchableOpacity
                            key={`isaret_${m}`}
                            style={[stil.isaretButon, sonIsaret === m && stil.isaretButonAktif]}
                            onPress={() => isaretKoy(m)}
                        >
                            <Text style={stil.isaretYazi}>{m}m</Text>
                        </TouchableOpacity>
                    ))}
                </View>
            )}
        </View>
    );
};

const stil = StyleSheet.create({
    anaButon: {
        backgroundColor: RENK.ana,
        paddingVertical: 13,
        borderRadius: 12,
        alignItems: 'center',
    },
    durdurButon: {
        backgroundColor: '#dc2626',
    },
    anaButonYazi: {
        color: '#032b27',
        fontWeight: '800',
        fontSize: 14,
    },
    isaretSatir: {
        flexDirection: 'row',
        gap: 8,
        marginTop: 10,
    },
    isaretButon: {
        flex: 1,
        backgroundColor: RENK.kartUst,
        borderWidth: 1.5,
        borderColor: RENK.cizgi,
        paddingVertical: 12,
        borderRadius: 10,
        alignItems: 'center',
    },
    isaretButonAktif: {
        backgroundColor: 'rgba(56, 189, 248, 0.2)',
        borderColor: '#38bdf8',
    },
    isaretYazi: {
        color: RENK.metin,
        fontWeight: '800',
        fontSize: 14,
    },
});