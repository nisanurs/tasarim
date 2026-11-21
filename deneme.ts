interface Olcum {
    beaconId: string;
    rssi: number;
}

const olcumler: Olcum[] = [
    { beaconId: "B1", rssi: -62 },
    { beaconId: "B2", rssi: -84 },
    { beaconId: "B3", rssi: -71 }
];


const gucluBeaconlar: string[] = [];

for (const olcum of olcumler)   {
    if (olcum.rssi > -75) {
        gucluBeaconlar.push(olcum.beaconId);
    }
}
