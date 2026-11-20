// Modules that show a signal instead of making one: the page draws what their display() holds.
// They change nothing in the sound, and sum the voices they receive.
#pragma once

#include <array>
#include <cstdint>

#include "module.h"

namespace piezo {

// The Porthole: an oscilloscope with two traces. Each frame is Window long and starts where
// trace A rises through zero, so a steady wave stands still; without a crossing it runs free.
// The display holds trace A, trace B (kPoints each, scaled by Zoom), then the decaying peak of
// each input.
class Scope final : public Module {
 public:
  static constexpr int kPoints = 256;
  static constexpr int kSize = 2 * kPoints + 2;
  static ModuleType type();

  void init(float sample_rate) override;
  void set_param(int index, float value) override;
  void process(const float* const* in, float* const* out) override;
  const float* display() const override { return frame_.data(); }

 private:
  float sample_rate_ = 48000;
  float window_s_ = 0.02f;
  float zoom_ = 1;
  float peak_decay_ = 0;
  std::array<float, kSize> frame_{};
  std::array<float, 2 * kPoints> capture_{};
  int point_ = -1;     // the next point to capture, -1 while waiting for the trigger
  int64_t since_ = 0;  // samples since the frame started, or since waiting began
  float last_a_ = 0;
  float peak_a_ = 0;
  float peak_b_ = 0;
};

// The Rainbow: a spectrum analyser. Every kHop samples it takes the last kFft through a Hann
// window and an FFT, and shows kBands bands from 20 Hz to 20 kHz on a log scale, in dB (0 for
// a full-scale sine), each the loudest bin in its band, smoothed over time.
class Spectrum final : public Module {
 public:
  static constexpr int kFft = 2048;
  static constexpr int kHop = 1024;
  static constexpr int kBands = 128;
  static constexpr float kFloorDb = -120;
  static ModuleType type();

  void init(float sample_rate) override;
  void set_param(int index, float value) override;
  void process(const float* const* in, float* const* out) override;
  const float* display() const override { return levels_.data(); }

 private:
  void analyse();
  void fft();

  float smoothing_ = 0.6f;
  std::array<float, kFft> ring_{};
  int write_ = 0;
  int until_hop_ = kHop;
  std::array<float, kFft> window_{};
  std::array<float, kFft> re_{};
  std::array<float, kFft> im_{};
  std::array<float, kFft / 2> cos_{};
  std::array<float, kFft / 2> sin_{};
  std::array<uint16_t, kFft> reversed_{};
  std::array<int, kBands> low_bin_{};
  std::array<int, kBands> high_bin_{};
  std::array<float, kBands> levels_{};
};

}  // namespace piezo
