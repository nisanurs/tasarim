import ExpoModulesCore
import CoreLocation
import CoreBluetooth
import UIKit

public class ExpoIbeaconScannerModule: Module, CLLocationManagerDelegate, CBCentralManagerDelegate {
  private var locationManager: CLLocationManager?
  private var bluetoothYoneticisi: CBCentralManager?
  private var istenenConstraint: CLBeaconIdentityConstraint? // JS'in istediği tarama
  private var aktifConstraint: CLBeaconIdentityConstraint?   // Gerçekten çalışan ranging
  private var taramaIstendi = false
  private var onPlanGozlemcisi: NSObjectProtocol?
  private var bluetoothDurumu = "bilinmiyor"

  public func definition() -> ModuleDefinition {
    Name("ExpoIbeaconScanner")

    Events("onBeaconsDetected", "onDurumDegisti", "onHata")

    Function("startScanning") { (uuidString: String) in
      DispatchQueue.main.async { [weak self] in
        guard let self = self else { return }
        guard let uuid = UUID(uuidString: uuidString) else {
          self.hataGonder(kod: "GECERSIZ_UUID", mesaj: "Geçersiz UUID: \(uuidString)")
          return
        }

        // Çift başlatmayı önle
        self.mevcutTaramayiDurdur()

        // Major'a bakmaksızın UUID altındaki tüm beacon'ları dinler
        self.istenenConstraint = CLBeaconIdentityConstraint(uuid: uuid)
        self.taramaIstendi = true

        if self.locationManager == nil {
          let manager = CLLocationManager()
          manager.delegate = self
          self.locationManager = manager
        }
        if self.bluetoothYoneticisi == nil {
          // Sadece durumu izlemek için; sistemin "Bluetooth'u aç" uyarısı gösterilmez
          self.bluetoothYoneticisi = CBCentralManager(
            delegate: self,
            queue: .main,
            options: [CBCentralManagerOptionShowPowerAlertKey: false]
          )
        }
        self.onPlanGozlemcisiniKur()
        self.izinKontrolEtVeBaslat()
        self.durumGonder()
      }
    }

    Function("stopScanning") {
      DispatchQueue.main.async { [weak self] in
        self?.tamamenDurdur()
      }
    }

    // JS ilk açılışta anlık durumu sorgulayabilsin diye
    Function("durumuAl") { () -> [String: Any] in
      return self.durumSozlugu()
    }

    OnDestroy {
      DispatchQueue.main.async { [weak self] in
        self?.tamamenDurdur()
      }
    }
  }

  // MARK: - Yaşam döngüsü

  private func onPlanGozlemcisiniKur() {
    guard onPlanGozlemcisi == nil else { return }
    onPlanGozlemcisi = NotificationCenter.default.addObserver(
      forName: UIApplication.didBecomeActiveNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      guard let self = self, self.taramaIstendi else { return }
      // iOS arka planda ranging'i durdurmuş olabilir: temiz yeniden başlat
      self.mevcutTaramayiDurdur()
      self.izinKontrolEtVeBaslat()
      self.durumGonder()
    }
  }

  private func tamamenDurdur() {
    taramaIstendi = false
    mevcutTaramayiDurdur()
    istenenConstraint = nil
    if let gozlemci = onPlanGozlemcisi {
      NotificationCenter.default.removeObserver(gozlemci)
      onPlanGozlemcisi = nil
    }
    bluetoothYoneticisi?.delegate = nil
    bluetoothYoneticisi = nil
    durumGonder()
  }

  // MARK: - Yardımcılar

  private func izinKontrolEtVeBaslat() {
    guard let manager = locationManager else { return }
    switch manager.authorizationStatus {
    case .notDetermined:
      manager.requestWhenInUseAuthorization()
    case .authorizedWhenInUse, .authorizedAlways:
      if manager.accuracyAuthorization == .reducedAccuracy {
        hataGonder(kod: "YAKLASIK_KONUM", mesaj: "Tam konum kapalı. Ayarlar'dan 'Kesin Konum'u açın; aksi halde beacon sinyali güvenilmez.")
      }
      taramayiBaslat()
    default:
      hataGonder(kod: "IZIN_YOK", mesaj: "Konum izni yok. Ayarlar > Gizlilik > Konum Servisleri'nden izin verin.")
    }
  }

  private func taramayiBaslat() {
    guard taramaIstendi, aktifConstraint == nil,
          let manager = locationManager,
          let constraint = istenenConstraint else { return }
    guard CLLocationManager.isRangingAvailable() else {
      hataGonder(kod: "RANGING_YOK", mesaj: "Bu cihazda beacon ranging desteklenmiyor.")
      return
    }
    manager.startRangingBeacons(satisfying: constraint)
    aktifConstraint = constraint
    durumGonder()
  }

  private func mevcutTaramayiDurdur() {
    if let constraint = aktifConstraint {
      locationManager?.stopRangingBeacons(satisfying: constraint)
    }
    aktifConstraint = nil
  }

  private func izinMetni(_ manager: CLLocationManager) -> String {
    switch manager.authorizationStatus {
    case .notDetermined: return "belirlenmedi"
    case .restricted: return "kisitli"
    case .denied: return "reddedildi"
    case .authorizedWhenInUse: return "uygulamaKullanirken"
    case .authorizedAlways: return "her_zaman"
    @unknown default: return "bilinmiyor"
    }
  }

  private func durumSozlugu() -> [String: Any] {
    let izin = locationManager.map { izinMetni($0) } ?? "belirlenmedi"
    let tamKonum = locationManager.map { $0.accuracyAuthorization == .fullAccuracy } ?? true
    return [
      "konumIzni": izin,
      "tamKonum": tamKonum,
      "bluetooth": bluetoothDurumu,
      "taramaAktif": aktifConstraint != nil
    ]
  }

  private func durumGonder() {
    sendEvent("onDurumDegisti", durumSozlugu())
  }

  private func hataGonder(kod: String, mesaj: String) {
    NSLog("[ExpoIbeaconScanner] \(kod): \(mesaj)")
    sendEvent("onHata", ["kod": kod, "mesaj": mesaj])
  }

  // MARK: - CLLocationManagerDelegate

  public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    if taramaIstendi {
      mevcutTaramayiDurdur() // yaklaşık/tam konum değişimi sonrası temiz başlangıç
      izinKontrolEtVeBaslat()
    }
    durumGonder()
  }

  public func locationManager(_ manager: CLLocationManager, didRange beacons: [CLBeacon], satisfying beaconConstraint: CLBeaconIdentityConstraint) {
    // rssi == 0: CoreLocation "ölçülemedi" der. Sahte -100 üretmek yerine listeden çıkarılır.
    // Boş liste de gönderilir: "ranging canlı ama beacon görünmüyor" bilgisi JS'e ulaşır.
    let liste = beacons
      .filter { $0.rssi != 0 }
      .map { beacon -> [String: Any] in
        return [
          "major": beacon.major.intValue,
          "minor": beacon.minor.intValue,
          "rssi": beacon.rssi,
          "yakinlik": beacon.proximity.rawValue // 0 bilinmiyor, 1 çok yakın, 2 yakın, 3 uzak
        ]
      }
    sendEvent("onBeaconsDetected", [
      "beacons": liste,
      "zaman": Date().timeIntervalSince1970 * 1000
    ])
  }

  public func locationManager(_ manager: CLLocationManager, didFailRangingFor beaconConstraint: CLBeaconIdentityConstraint, error: Error) {
    // Başarısız ranging aktif sayılmamalı ki yeniden başlatılabilsin
    aktifConstraint = nil
    hataGonder(kod: "RANGING_HATASI", mesaj: error.localizedDescription)
    durumGonder()
  }

  // MARK: - CBCentralManagerDelegate (yalnızca Bluetooth durumu izleme)

  public func centralManagerDidUpdateState(_ central: CBCentralManager) {
    switch central.state {
    case .poweredOn: bluetoothDurumu = "acik"
    case .poweredOff: bluetoothDurumu = "kapali"
    case .unauthorized: bluetoothDurumu = "izinsiz"
    case .unsupported: bluetoothDurumu = "desteklenmiyor"
    default: bluetoothDurumu = "bilinmiyor"
    }
    durumGonder()
  }
}