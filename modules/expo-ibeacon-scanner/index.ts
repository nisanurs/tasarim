import { EventEmitter, requireNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export interface BeaconOkuma {
    minor: number;
    rssi: number;
}

const NativeModule = Platform.OS === 'ios' ? requireNativeModule('ExpoIbeaconScanner') : null;
const emitter = NativeModule ? new EventEmitter(NativeModule) : null;

export function startScanning(uuid: string) {
    if (NativeModule) NativeModule.startScanning(uuid);
}

export function stopScanning() {
    if (NativeModule) NativeModule.stopScanning();
}

export function addBeaconListener(listener: (event: { beacons: BeaconOkuma[] }) => void) {
    if (!emitter) return { remove: () => { } };
    return (emitter as any).addListener('onBeaconsDetected', listener);
}