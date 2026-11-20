import ExpoModulesCore
import CoreLocation

public class ExpoIbeaconScannerModule: Module, CLLocationManagerDelegate {
  private var locationManager: CLLocationManager?
  private var beaconConstraint: CLBeaconIdentityConstraint?

  public func definition() -> ModuleDefinition {
    Name("ExpoIbeaconScanner")

    Events("onBeaconsDetected")

    Function("startScanning") { (uuidString: String) in
      DispatchQueue.main.async {
        if self.locationManager == nil {
          self.locationManager = CLLocationManager()
          self.locationManager?.delegate = self
        }
        self.locationManager?.requestWhenInUseAuthorization()

        if let uuid = UUID(uuidString: uuidString) {
          // Major'a bakmaksızın sadece UUID altındaki Minor 1..8 cihazlarını dinler
          let constraint = CLBeaconIdentityConstraint(uuid: uuid)
          self.beaconConstraint = constraint
          self.locationManager?.startRangingBeacons(satisfying: constraint)
        }
      }
    }

    Function("stopScanning") {
      DispatchQueue.main.async {
        if let constraint = self.beaconConstraint {
          self.locationManager?.stopRangingBeacons(satisfying: constraint)
        }
      }
    }
  }

  public func locationManager(_ manager: CLLocationManager, didRange beacons: [CLBeacon], satisfying beaconConstraint: CLBeaconIdentityConstraint) {
    let list = beacons.map { beacon -> [String: Any] in
      return [
        "minor": beacon.minor.intValue,
        "rssi": beacon.rssi == 0 ? -100 : beacon.rssi // Algılanamayan beacon için -100 dBm taban değer
      ]
    }
    sendEvent("onBeaconsDetected", ["beacons": list])
  }
}