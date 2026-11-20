#include "display_modules.h"

#include <algorithm>
#include <cmath>

namespace piezo {

namespace {
constexpr float kPi = 3.14159265358979f;
}  // namespace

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
  for (int n = 0; n < kFft; ++n) {
    window_[n] = 0.5f - 0.5f * std::cos(2 * kPi * static_cast<float>(n) / kFft);
  }
  for (int k = 0; k < kFft / 2; ++k) {
    cos_[k] = std::cos(2 * kPi * static_cast<float>(k) / kFft);
    sin_[k] = -std::sin(2 * kPi * static_cast<float>(k) / kFft);
  }
  int bits = 0;
  while ((1 << bits) < kFft) ++bits;
  for (int n = 0; n < kFft; ++n) {
    int r = 0;
    for (int b = 0; b < bits; ++b) r |= ((n >> b) & 1) << (bits - 1 - b);
    reversed_[n] = static_cast<uint16_t>(r);
  }
  // Band edges spaced evenly in octaves; a band narrower than a bin takes the bin nearest
  // its center, so the low bands are never empty.
  float hz_per_bin = sample_rate / kFft;
  float low = 20, high = std::min(20000.0f, 0.5f * sample_rate);
  for (int band = 0; band < kBands; ++band) {
    float from = low * std::pow(high / low, static_cast<float>(band) / kBands);
    float to = low * std::pow(high / low, static_cast<float>(band + 1) / kBands);
    int first = static_cast<int>(std::ceil(from / hz_per_bin));
    int last = static_cast<int>(std::floor(to / hz_per_bin));
    if (last < first)
      first = last = static_cast<int>(std::lround(std::sqrt(from * to) / hz_per_bin));
    low_bin_[band] = std::clamp(first, 1, kFft / 2 - 1);
    high_bin_[band] = std::clamp(last, low_bin_[band], kFft / 2 - 1);
  }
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
  for (int n = 0; n < kFft; ++n) {
    re_[reversed_[n]] = ring_[(write_ + n) % kFft] * window_[n];
    im_[reversed_[n]] = 0;
  }
  fft();
  // A full-scale sine through a Hann window peaks at kFft / 4 in its bin: that is 0 dB.
  constexpr float kNorm = 1.0f / ((kFft / 4.0f) * (kFft / 4.0f));
  for (int band = 0; band < kBands; ++band) {
    float power = 0;
    for (int k = low_bin_[band]; k <= high_bin_[band]; ++k) {
      power = std::max(power, re_[k] * re_[k] + im_[k] * im_[k]);
    }
    float db = std::max(kFloorDb, 10 * std::log10(power * kNorm + 1e-20f));
    levels_[band] = smoothing_ * levels_[band] + (1 - smoothing_) * db;
  }
}

// In place, iterative radix-2 on data already in bit-reversed order.
void Spectrum::fft() {
  for (int size = 2; size <= kFft; size *= 2) {
    int half = size / 2;
    int stride = kFft / size;
    for (int start = 0; start < kFft; start += size) {
      for (int k = 0; k < half; ++k) {
        float wr = cos_[k * stride], wi = sin_[k * stride];
        int a = start + k, b = a + half;
        float tr = re_[b] * wr - im_[b] * wi;
        float ti = re_[b] * wi + im_[b] * wr;
        re_[b] = re_[a] - tr;
        im_[b] = im_[a] - ti;
        re_[a] += tr;
        im_[a] += ti;
      }
    }
  }
}

}  // namespace piezo
