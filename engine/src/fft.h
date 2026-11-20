// A fixed-size spectrum of the last kSize samples of a ring, for what shows a signal (the
// spectrum module, the analysis of the output): Hann window, in-place radix-2 FFT, power per
// bin. Tables are built once in init(); transform() never allocates.
#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>

namespace piezo {

class Fft {
 public:
  static constexpr int kSize = 2048;
  // A full-scale sine through the Hann window peaks at kSize / 4 in its bin: power times this
  // is 1, 0 dB.
  static constexpr float kNorm = 1.0f / ((kSize / 4.0f) * (kSize / 4.0f));

  void init() {
    constexpr float kPi = 3.14159265358979f;
    for (int n = 0; n < kSize; ++n) {
      window_[n] = 0.5f - 0.5f * std::cos(2 * kPi * static_cast<float>(n) / kSize);
    }
    for (int k = 0; k < kSize / 2; ++k) {
      cos_[k] = std::cos(2 * kPi * static_cast<float>(k) / kSize);
      sin_[k] = -std::sin(2 * kPi * static_cast<float>(k) / kSize);
    }
    int bits = 0;
    while ((1 << bits) < kSize) ++bits;
    for (int n = 0; n < kSize; ++n) {
      int r = 0;
      for (int b = 0; b < bits; ++b) r |= ((n >> b) & 1) << (bits - 1 - b);
      reversed_[n] = static_cast<uint16_t>(r);
    }
  }

  // Transforms the kSize samples of a ring, oldest first from `start`.
  void transform(const float* ring, int start) {
    for (int n = 0; n < kSize; ++n) {
      re_[reversed_[n]] = ring[(start + n) % kSize] * window_[n];
      im_[reversed_[n]] = 0;
    }
    for (int size = 2; size <= kSize; size *= 2) {
      int half = size / 2;
      int stride = kSize / size;
      for (int base = 0; base < kSize; base += size) {
        for (int k = 0; k < half; ++k) {
          float wr = cos_[k * stride], wi = sin_[k * stride];
          int a = base + k, b = a + half;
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

  // Power of a bin of the last transform, 1 for a full-scale sine centered on it.
  float power(int bin) const { return (re_[bin] * re_[bin] + im_[bin] * im_[bin]) * kNorm; }

 private:
  std::array<float, kSize> window_{};
  std::array<float, kSize> re_{};
  std::array<float, kSize> im_{};
  std::array<float, kSize / 2> cos_{};
  std::array<float, kSize / 2> sin_{};
  std::array<uint16_t, kSize> reversed_{};
};

// The bins of `count` bands spaced evenly in octaves from `low` to `high` Hz: a band narrower
// than a bin takes the bin nearest its center, so the low bands are never empty.
inline void log_band_bins(float sample_rate, float low, float high, int count, int* first,
                          int* last) {
  float hz_per_bin = sample_rate / Fft::kSize;
  high = std::min(high, 0.5f * sample_rate);
  for (int band = 0; band < count; ++band) {
    float from = low * std::pow(high / low, static_cast<float>(band) / count);
    float to = low * std::pow(high / low, static_cast<float>(band + 1) / count);
    int f = static_cast<int>(std::ceil(from / hz_per_bin));
    int l = static_cast<int>(std::floor(to / hz_per_bin));
    if (l < f) f = l = static_cast<int>(std::lround(std::sqrt(from * to) / hz_per_bin));
    first[band] = std::clamp(f, 1, Fft::kSize / 2 - 1);
    last[band] = std::clamp(l, first[band], Fft::kSize / 2 - 1);
  }
}

}  // namespace piezo
