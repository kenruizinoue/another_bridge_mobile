Pod::Spec.new do |s|
  s.name           = 'Neon'
  s.version        = '1.0.0'
  s.summary        = 'The circling neon light of Anothertask, drawn with Core Animation.'
  s.description    = 'Local Expo module of another_bridge_mobile: a ring with an angular gradient that turns, which React Native cannot draw.'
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
