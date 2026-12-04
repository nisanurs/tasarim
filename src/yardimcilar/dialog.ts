import { Alert, Platform } from 'react-native';

// Alert.alert web'de çalışmaz; platforma uygun uyarı/onay yardımcıları
export const bilgiVer = (baslik: string, mesaj: string) => {
    if (Platform.OS === 'web') (globalThis as any).alert(`${baslik}\n\n${mesaj}`);
    else Alert.alert(baslik, mesaj);
};

// Alert.alert geri çağırım (callback) ile çalışır; "await" ile kullanılamaz.
// Burada kullanıcı "Evet" veya "İptal" diyene kadar bekleyen bir Promise<boolean>'a sarılıyor,
// böylece çağıran yerde `if (await onayIste(...))` yazılabiliyor. Web'de aynı iş confirm() ile yapılır.
export const onayIste = (baslik: string, mesaj: string): Promise<boolean> => {
    if (Platform.OS === 'web') return Promise.resolve((globalThis as any).confirm(`${baslik}\n\n${mesaj}`));
    return new Promise((resolve) =>
        Alert.alert(
            baslik,
            mesaj,
            [
                { text: 'İptal', style: 'cancel', onPress: () => resolve(false) },
                { text: 'Evet', style: 'destructive', onPress: () => resolve(true) },
            ],
            { cancelable: true, onDismiss: () => resolve(false) }
        )
    );
};