import ExpoModulesCore
import CoreLocation
import CoreBluetooth
import UIKit

public class ExpoIbeaconScannerModule: Module {
  private var locationManager: CLLocationManager?
  private var bluetoothYoneticisi: CBCentralManager?
  private var delegateYardimcisi: BeaconDelegate?
  private var istenenConstraint: CLBeaconIdentityConstraint?
  private var aktifConstraint: CLBeaconIdentityConstraint?
  fileprivate var taramaIstendi = false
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

        self.mevcutTaramayiDurdur()

        self.istenenConstraint = CLBeaconIdentityConstraint(uuid: uuid)
        self.taramaIstendi = true

        if self.delegateYardimcisi == nil {
          self.delegateYardimcisi = BeaconDelegate(modul: self)
        }

        if self.locationManager == nil {
          let manager = CLLocationManager()
          manager.delegate = self.delegateYardimcisi
          self.locationManager = manager
        }

        if self.bluetoothYoneticisi == nil {
          self.bluetoothYoneticisi = CBCentralManager(
            delegate: self.delegateYardimcisi,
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

  fileprivate func izinKontrolEtVeBaslat() {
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

  fileprivate func mevcutTaramayiDurdur() {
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

  fileprivate func durumGonder() {
    sendEvent("onDurumDegisti", durumSozlugu())
  }

  fileprivate func hataGonder(kod: String, mesaj: String) {
    NSLog("[ExpoIbeaconScanner] \(kod): \(mesaj)")
    sendEvent("onHata", ["kod": kod, "mesaj": mesaj])
  }

  fileprivate func beaconlariGonder(_ liste: [[String: Any]]) {
    sendEvent("onBeaconsDetected", [
      "beacons": liste,
      "zaman": Date().timeIntervalSince1970 * 1000
    ])
  }

  fileprivate func rangingHatasiAldi(_ error: Error) {
    aktifConstraint = nil
    hataGonder(kod: "RANGING_HATASI", mesaj: error.localizedDescription)
    durumGonder()
  }

  fileprivate func bluetoothDurumuGuncelle(_ yeniDurum: String) {
    bluetoothDurumu = yeniDurum
    durumGonder()
  }
}

// MARK: - NSObject tabanlı Delegate Yardımcısı

private class BeaconDelegate: NSObject, CLLocationManagerDelegate, CBCentralManagerDelegate {
  weak var modul: ExpoIbeaconScannerModule?

  init(modul: ExpoIbeaconScannerModule) {
    self.modul = modul
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    guard let modul = modul else { return }
    if modul.taramaIstendi {
      modul.mevcutTaramayiDurdur()
      modul.izinKontrolEtVeBaslat()
    }
    modul.durumGonder()
  }

  func locationManager(_ manager: CLLocationManager, didRange beacons: [CLBeacon], satisfying beaconConstraint: CLBeaconIdentityConstraint) {
    let liste = beacons
      .filter { $0.rssi != 0 }
      .map { beacon -> [String: Any] in
        return [
          "major": beacon.major.intValue,
          "minor": beacon.minor.intValue,
          "rssi": beacon.rssi,
          "yakinlik": beacon.proximity.rawValue
        ]
      }
    modul?.beaconlariGonder(liste)
  }

  func locationManager(_ manager: CLLocationManager, didFailRangingFor beaconConstraint: CLBeaconIdentityConstraint, error: Error) {
    modul?.rangingHatasiAldi(error)
  }

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    let durum: String
    switch central.state {
    case .poweredOn: durum = "acik"
    case .poweredOff: durum = "kapali"
    case .unauthorized: durum = "izinsiz"
    case .unsupported: durum = "desteklenmiyor"
    default: durum = "bilinmiyor"
    }
    modul?.bluetoothDurumuGuncelle(durum)
  }
}