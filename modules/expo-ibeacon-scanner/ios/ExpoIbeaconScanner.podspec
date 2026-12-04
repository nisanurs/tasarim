require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'ExpoIbeaconScanner'
  s.version        = package['version']
  s.summary        = package['description'] || 'iBeacon tarama modulu'
  s.description    = package['description'] || 'CoreLocation tabanli iBeacon RSSI tarama modulu'
  s.license        = package['license'] || 'MIT'
  s.author         = package['author'] || 'Nisanur Sutcu'
  s.homepage       = package['homepage'] || 'https://github.com/nisanurs'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end