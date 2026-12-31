Pod::Spec.new do |s|
  s.name           = 'Mic'
  s.version        = '1.0.0'
  s.summary        = 'Keeps the microphone on while talk mode is behind another app.'
  s.description    = 'Local Expo module of another_bridge_mobile: iOS opens no microphone from the background, so one stays on from before the app is left.'
  s.author         = 'Ken Ruiz Inoue'
  s.homepage       = 'https://github.com/kenruizinoue/another_bridge_mobile'
  s.license        = { :type => 'MIT' }
  s.platforms      = { :ios => '17.0' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.swift_version  = '5.10'

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
