import ExpoModulesCore
import CoreLocation

public class ExpoIbeaconScannerModule: Module, CLLocationManagerDelegate {
  private var locationManager: CLLocationManager?
  private var istenenConstraint: CLBeaconIdentityConstraint? // JS'in istediği tarama
  private var aktifConstraint: CLBeaconIdentityConstraint?   // Gerçekten çalışan ranging
  private var taramaIstendi = false

  public func definition() -> ModuleDefinition {
    Name("ExpoIbeaconScanner")

    Events("onBeaconsDetected")

    Function("startScanning") { (uuidString: String) in
      DispatchQueue.main.async { [weak self] in
        guard let self = self else { return }
        guard let uuid = UUID(uuidString: uuidString) else {
          NSLog("[ExpoIbeaconScanner] Geçersiz UUID: \(uuidString)")
          return
        }

        // Çift başlatmayı önle (ekran yeniden mount olursa vb.)
        self.mevcutTaramayiDurdur()

        // Major'a bakmaksızın sadece UUID altındaki Minor 1..8 cihazlarını dinler
        self.istenenConstraint = CLBeaconIdentityConstraint(uuid: uuid)
        self.taramaIstendi = true

        if self.locationManager == nil {
          let manager = CLLocationManager()
          manager.delegate = self
          self.locationManager = manager
        }
        self.izinKontrolEtVeBaslat()
      }
    }

    Function("stopScanning") {
      DispatchQueue.main.async { [weak self] in
        guard let self = self else { return }
        self.taramaIstendi = false
        self.mevcutTaramayiDurdur()
        self.istenenConstraint = nil
      }
    }
  }

  // MARK: - Yardımcılar

  // İzin henüz verilmemişken startRangingBeacons çağırmak sessizce başarısız olur.
  // Bu yüzden izin durumuna göre ya izin istenir (sonuç delegate'ten gelir) ya da tarama başlar.
  private func izinKontrolEtVeBaslat() {
    guard let manager = locationManager else { return }
    switch manager.authorizationStatus {
    case .notDetermined:
      manager.requestWhenInUseAuthorization()
    case .authorizedWhenInUse, .authorizedAlways:
      taramayiBaslat()
    default:
      NSLog("[ExpoIbeaconScanner] Konum izni yok. Ayarlar > Gizlilik > Konum Servisleri'nden izin verin.")
    }
  }

  private func taramayiBaslat() {
    guard taramaIstendi, aktifConstraint == nil,
          let manager = locationManager,
          let constraint = istenenConstraint else { return }
    guard CLLocationManager.isRangingAvailable() else {
      NSLog("[ExpoIbeaconScanner] Bu cihazda beacon ranging desteklenmiyor.")
      return
    }
    manager.startRangingBeacons(satisfying: constraint)
    aktifConstraint = constraint
  }

  private func mevcutTaramayiDurdur() {
    if let constraint = aktifConstraint {
      locationManager?.stopRangingBeacons(satisfying: constraint)
    }
    aktifConstraint = nil
  }

  // MARK: - CLLocationManagerDelegate

  // Kullanıcı izin penceresine cevap verince tarama otomatik başlar
  public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    if taramaIstendi { izinKontrolEtVeBaslat() }
  }

  public func locationManager(_ manager: CLLocationManager, didRange beacons: [CLBeacon], satisfying beaconConstraint: CLBeaconIdentityConstraint) {
    let list = beacons.map { beacon -> [String: Any] in
      return [
        "major": beacon.major.intValue,
        "minor": beacon.minor.intValue,
        "rssi": beacon.rssi == 0 ? -100 : beacon.rssi // Algılanamayan beacon için -100 dBm taban değer
      ]
    }
    sendEvent("onBeaconsDetected", ["beacons": list])
  }

  public func locationManager(_ manager: CLLocationManager, didFailRangingFor beaconConstraint: CLBeaconIdentityConstraint, error: Error) {
    NSLog("[ExpoIbeaconScanner] Ranging hatası: \(error.localizedDescription)")
  }
}