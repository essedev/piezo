// What the music on the engine's output looks like, for the page's screensaver: level, bands,
// attacks, brightness, harmony, a fine spectrum and the last samples of each side. Updated
// every kHop samples while it is on; the sound never reads it.
#pragma once

#include <array>

#include "fft.h"

namespace piezo {

class Analysis {
 public:
  static constexpr int kHop = 1024;
  static constexpr int kBands = 32;
  static constexpr int kFine = 96;
  static constexpr int kWave = Fft::kSize;

  // Where each value sits in data(): floats, the same layout the page reads.
  enum Field : int {
    kRms = 0,       // of the last hop, both sides
    kPeak = 1,      // of the last hop
    kOnsets = 2,    // attacks so far: it grows by one at each, the page watches it change
    kCentroid = 3,  // brightness, 0 (100 Hz) to 1 (8 kHz) on a log scale
    kHarmonyX = 4,  // the pitch classes as a direction on the circle of fifths: a vector
    kHarmonyY = 5,  // whose length says how clear the harmony is, up to 1
    kFlux = 6,      // how much the bands rose since the hop before
    kBandsAt = 8,   // 32 bands, 30 Hz to 16 kHz, 0 at -88 dB and 1 at -26 dB
    kFineAt = kBandsAt + kBands,  // 96 points, 40 Hz to 12 kHz, 0 at -90 dB and 1 at -26 dB
    kLeftAt = kFineAt + kFine,    // the last kWave samples of each side, oldest first
    kRightAt = kLeftAt + kWave,
    kSize = kRightAt + kWave,
  };

  void init(float sample_rate);
  void push(const float* left, const float* right, int frames);
  const float* data() const { return data_.data(); }

 private:
  void analyse();

  float sample_rate_ = 48000;
  std::array<float, kWave> left_{};
  std::array<float, kWave> right_{};
  std::array<float, kWave> mono_{};
  int write_ = 0;
  int until_hop_ = kHop;
  float hop_energy_ = 0;
  float hop_peak_ = 0;
  float flux_average_ = 0;
  int since_onset_ = 0;  // samples since the last attack
  Fft fft_;
  std::array<int, kBands> band_first_{}, band_last_{};
  std::array<int, kFine> fine_first_{}, fine_last_{};
  std::array<float, kBands> previous_{};
  std::array<float, kSize> data_{};
};

}  // namespace piezo
