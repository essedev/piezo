#include "native_modules.h"

#include <algorithm>
#include <cmath>

namespace piezo {

ModuleType Keyboard::type() {
  ModuleType t;
  t.id = "keyboard";
  t.label = "Tastiera";
  t.outputs = {{"pitch", "Altezza"}, {"gate", "Gate"}, {"velocity", "Velocità"}};
  t.create = []() -> std::unique_ptr<Module> { return std::make_unique<Keyboard>(); };
  return t;
}

void Keyboard::init(float /*sample_rate*/) {}

void Keyboard::set_param(int /*index*/, float /*value*/) {}

void Keyboard::queue(const Pending& event) {
  // Events arrive in time order; past capacity they are dropped rather than allocating.
  if (pending_count_ < kMaxPending) pending_[pending_count_++] = event;
}

void Keyboard::note_on(int offset, int note, float velocity) {
  queue({offset, true, note, velocity});
}

void Keyboard::note_off(int offset, int note) { queue({offset, false, note, 0}); }

void Keyboard::apply(const Pending& event) {
  int* end = held_.data() + held_count_;
  int* found = std::find(held_.data(), end, event.note);
  bool was_top = held_count_ > 0 && found == end - 1;
  if (found != end) {
    std::copy(found + 1, end, found);
    --held_count_;
  }

  if (event.on) {
    if (held_count_ == kMaxHeld) {
      std::copy(held_.begin() + 1, held_.end(), held_.begin());
      --held_count_;
    }
    held_[held_count_++] = event.note;
    pitch_ = static_cast<float>(event.note - 60) / 12.0f;
    velocity_ = event.velocity;
    // A note right after a release in the same sample (a sequencer's off/on pair) also retriggers.
    if (gate_ > 0 || released_) retrigger_ = true;
    gate_ = 1;
    return;
  }

  if (held_count_ == 0) {
    if (gate_ > 0) released_ = true;
    gate_ = 0;
  } else if (was_top) {
    pitch_ = static_cast<float>(held_[held_count_ - 1] - 60) / 12.0f;
  }
}

void Keyboard::process(const float* const* /*in*/, float* const* out) {
  int next = 0;
  for (int i = 0; i < kBlock; ++i) {
    while (next < pending_count_ && pending_[next].offset <= i) apply(pending_[next++]);
    out[0][i] = pitch_;
    out[1][i] = retrigger_ ? 0.0f : gate_;
    out[2][i] = velocity_;
    retrigger_ = false;
    released_ = false;
  }
  pending_count_ = 0;
}

ModuleType Output::type() {
  ModuleType t;
  t.id = "output";
  t.label = "Uscita";
  t.inputs = {{"left", "Sinistra"}, {"right", "Destra"}};
  t.params = {{"volume", "Volume", "", 0, 1, 0.8f, 0.001f, false}};
  t.create = []() -> std::unique_ptr<Module> { return std::make_unique<Output>(); };
  return t;
}

void Output::init(float sample_rate) {
  smoothing_ = 1.0f - std::exp(-1.0f / (0.02f * sample_rate));
  volume_ = volume_target_;
}

void Output::set_param(int index, float value) {
  if (index == 0) volume_target_ = std::clamp(value, 0.0f, 1.0f);
}

void Output::set_connected(const std::vector<bool>& inputs) {
  right_connected_ = inputs.size() > 1 && inputs[1];
}

void Output::process(const float* const* in, float* const* /*out*/) {
  const float* right = right_connected_ ? in[1] : in[0];
  for (int i = 0; i < kBlock; ++i) {
    volume_ += (volume_target_ - volume_) * smoothing_;
    left_[i] = std::clamp(in[0][i] * volume_, -1.0f, 1.0f);
    right_[i] = std::clamp(right[i] * volume_, -1.0f, 1.0f);
  }
}

const float* Output::sink(int channel) const { return channel == 0 ? left_.data() : right_.data(); }

}  // namespace piezo
