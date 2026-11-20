#include "display_modules.h"

#include <algorithm>
#include <cmath>

namespace piezo {

ModuleType Scope::type() {
  ModuleType t;
  t.id = "scope";
  t.family = "io";
  t.behavior = "passive";
  t.label = "Oblò";
  t.kind = "oscilloscopio";
  t.jargon = "oscilloscope";
  t.inputs = {{"in", "A", Signal::kAudio}, {"in_b", "B", Signal::kAudio}};
  t.params = {
      {"window", "Finestra", "ms", 1, 2000, 20, 0.01f, true},
      {"zoom", "Zoom", "", 0.25f, 16, 1, 0.01f, true},
  };
  t.mixes_voices = true;
  t.display = "scope";
  t.display_size = kSize;
  t.create = []() -> std::unique_ptr<Module> { return std::make_unique<Scope>(); };
  return t;
}

void Scope::init(float sample_rate) {
  sample_rate_ = sample_rate;
  // The peak falls by about 60 dB in a second and a half: readable, not jumpy.
  peak_decay_ = std::exp(-1.0f / (0.2f * sample_rate));
}

void Scope::set_param(int index, float value) {
  if (index == 0) window_s_ = std::clamp(value, 1.0f, 2000.0f) / 1000.0f;
  if (index == 1) zoom_ = std::clamp(value, 0.25f, 16.0f);
}

void Scope::process(const float* const* in, float* const* /*out*/) {
  double window = static_cast<double>(window_s_) * sample_rate_;
  double step = window / kPoints;
  for (int i = 0; i < kBlock; ++i) {
    float a = in[0][i];
    float b = in[1][i];
    peak_a_ = std::max(std::abs(a), peak_a_ * peak_decay_);
    peak_b_ = std::max(std::abs(b), peak_b_ * peak_decay_);
    if (point_ < 0) {
      // Armed: start on a rising zero crossing of A, or anyway after two windows.
      bool rising = last_a_ <= 0 && a > 0;
      if (rising || static_cast<double>(since_) > 2 * window) {
        point_ = 0;
        since_ = 0;
      } else {
        ++since_;
      }
    }
    if (point_ >= 0) {
      while (point_ < kPoints && static_cast<double>(since_) >= point_ * step) {
        capture_[point_] = a * zoom_;
        capture_[kPoints + point_] = b * zoom_;
        ++point_;
      }
      ++since_;
      if (point_ == kPoints) {
        std::copy(capture_.begin(), capture_.end(), frame_.begin());
        point_ = -1;
        since_ = 0;
      }
    }
    last_a_ = a;
  }
  frame_[2 * kPoints] = peak_a_;
  frame_[2 * kPoints + 1] = peak_b_;
}

ModuleType Spectrum::type() {
  ModuleType t;
  t.id = "spectrum";
  t.family = "io";
  t.behavior = "passive";
  t.label = "Arcobaleno";
  t.kind = "spettro";
  t.jargon = "spectrum analyser";
  t.inputs = {{"in", "Ingresso", Signal::kAudio}};
  t.params = {{"smoothing", "Morbidezza", "", 0, 0.95f, 0.6f, 0.01f, false}};
  t.mixes_voices = true;
  t.display = "spectrum";
  t.display_size = kBands;
  t.create = []() -> std::unique_ptr<Module> { return std::make_unique<Spectrum>(); };
  return t;
}

void Spectrum::init(float sample_rate) {
  fft_.init();
  log_band_bins(sample_rate, 20, 20000, kBands, low_bin_.data(), high_bin_.data());
  levels_.fill(kFloorDb);
}

void Spectrum::set_param(int index, float value) {
  if (index == 0) smoothing_ = std::clamp(value, 0.0f, 0.95f);
}

void Spectrum::process(const float* const* in, float* const* /*out*/) {
  for (int i = 0; i < kBlock; ++i) {
    ring_[write_] = in[0][i];
    write_ = (write_ + 1) % kFft;
    if (--until_hop_ == 0) {
      until_hop_ = kHop;
      analyse();
    }
  }
}

void Spectrum::analyse() {
  fft_.transform(ring_.data(), write_);
  for (int band = 0; band < kBands; ++band) {
    float power = 0;
    for (int k = low_bin_[band]; k <= high_bin_[band]; ++k) power = std::max(power, fft_.power(k));
    float db = std::max(kFloorDb, 10 * std::log10(power + 1e-20f));
    levels_[band] = smoothing_ * levels_[band] + (1 - smoothing_) * db;
  }
}

}  // namespace piezo
