Pod::Spec.new do |s|
  s.name           = 'Parakeet'
  s.version        = '1.0.0'
  s.summary        = 'Parakeet TDT v3 speech to text on the phone, through FluidAudio (CoreML).'
  s.description    = 'Local Expo module of another_bridge_mobile: downloads the model once and writes a recording down on the device.'
  s.author         = 'Ken Ruiz Inoue'
  s.homepage       = 'https://github.com/FluidInference/FluidAudio'
  s.license        = { :type => 'MIT' }
  # FluidAudio needs iOS 17, so the app does too (ios.deploymentTarget).
  s.platforms      = { :ios => '17.0' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.swift_version  = '5.10'

  s.dependency 'ExpoModulesCore'
  # ASR only on iOS: the pod leaves its text to speech part out there, so it
  # brings no second espeak beside the Neural voices.
  s.dependency 'FluidAudio', '~> 0.7'

  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
