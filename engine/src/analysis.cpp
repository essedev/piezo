#include "analysis.h"

#include <algorithm>
#include <cmath>

namespace piezo {

namespace {

constexpr float kPi = 3.14159265358979f;

// A power, 1 for a full-scale sine, as 0..1 between two levels in dB.
float scaled(float power, float floor_db, float top_db) {
  float db = 10 * std::log10(power + 1e-20f);
  return std::clamp((db - floor_db) / (top_db - floor_db), 0.0f, 1.0f);
}

}  // namespace

void Analysis::init(float sample_rate) {
  sample_rate_ = sample_rate;
  fft_.init();
  log_band_bins(sample_rate, 30, 16000, kBands, band_first_.data(), band_last_.data());
  log_band_bins(sample_rate, 40, 12000, kFine, fine_first_.data(), fine_last_.data());
}

void Analysis::push(const float* left, const float* right, int frames) {
  for (int i = 0; i < frames; ++i) {
    left_[write_] = left[i];
    right_[write_] = right[i];
    mono_[write_] = 0.5f * (left[i] + right[i]);
    write_ = (write_ + 1) % kWave;
    hop_energy_ += 0.5f * (left[i] * left[i] + right[i] * right[i]);
    hop_peak_ = std::max(hop_peak_, std::max(std::abs(left[i]), std::abs(right[i])));
    ++since_onset_;
    if (--until_hop_ == 0) {
      until_hop_ = kHop;
      analyse();
    }
  }
}

void Analysis::analyse() {
  data_[kRms] = std::sqrt(hop_energy_ / kHop);
  data_[kPeak] = hop_peak_;
  hop_energy_ = hop_peak_ = 0;
  for (int n = 0; n < kWave; ++n) {
    int at = (write_ + n) % kWave;
    data_[kLeftAt + n] = left_[at];
    data_[kRightAt + n] = right_[at];
  }

  fft_.transform(mono_.data(), write_);
  float hz = sample_rate_ / Fft::kSize;
  float flux = 0;
  for (int band = 0; band < kBands; ++band) {
    float power = 0;
    for (int k = band_first_[band]; k <= band_last_[band]; ++k)
      power = std::max(power, fft_.power(k));
    float value = scaled(power, -88, -26);
    flux += std::max(0.0f, value - previous_[band]);
    previous_[band] = value;
    data_[kBandsAt + band] = value;
  }
  for (int point = 0; point < kFine; ++point) {
    float power = 0;
    for (int k = fine_first_[point]; k <= fine_last_[point]; ++k)
      power = std::max(power, fft_.power(k));
    data_[kFineAt + point] = scaled(power, -90, -26);
  }

  // An attack: the bands rise well above how much they usually rise, not too soon after the last.
  data_[kFlux] = flux;
  if (flux > flux_average_ * 1.7f + 0.15f &&
      since_onset_ > static_cast<int>(0.11f * sample_rate_)) {
    data_[kOnsets] += 1;
    since_onset_ = 0;
  }
  flux_average_ += (flux - flux_average_) * 0.055f;

  // Brightness from every bin. Harmony from the peaks only, each at the frequency a parabola
  // through it and its neighbours gives: a bin is nearly a semitone wide at 440 Hz, and the
  // window's spread would color a pure A with G sharp and B flat. Each peak's pitch class
  // becomes a direction on the circle of fifths, so close keys get close colors.
  float weighted = 0, total = 0, x = 0, y = 0, tonal = 0;
  for (int k = 2; k < Fft::kSize / 2 - 1; ++k) {
    float p = fft_.power(k);
    weighted += k * hz * p;
    total += p;
    float before = fft_.power(k - 1), after = fft_.power(k + 1);
    if (p <= before || p < after || p < 1e-9f) continue;
    float a = std::log(before + 1e-20f), b = std::log(p), c = std::log(after + 1e-20f);
    float shift = 0.5f * (a - c) / (a - 2 * b + c);
    float f = (k + std::clamp(shift, -0.5f, 0.5f)) * hz;
    if (f < 55 || f > 2200) continue;
    int pc = ((static_cast<int>(std::lround(12 * std::log2(f / 440))) % 12) + 12 + 9) % 12;
    float angle = static_cast<float>((pc * 7) % 12) / 12 * 2 * kPi;
    x += std::cos(angle) * p;
    y += std::sin(angle) * p;
    tonal += p;
  }
  float centroid = total > 0 ? std::log(weighted / total / 100) / std::log(80.0f) : 0.4f;
  data_[kCentroid] = std::clamp(centroid, 0.0f, 1.0f);
  data_[kHarmonyX] = tonal > 0 ? x / tonal : 0;
  data_[kHarmonyY] = tonal > 0 ? y / tonal : 0;
}

}  // namespace piezo
