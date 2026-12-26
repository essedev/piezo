#include "native_modules.h"

#include <algorithm>
#include <cmath>
#include <string>

namespace piezo {

ModuleType Keyboard::type() {
  ModuleType t;
  t.id = "keyboard";
  t.family = "io";
  t.behavior = "live";
  t.label = "Tastiera";
  t.kind = "note dal vivo";
  t.jargon = "keyboard";
  t.outputs = {{"pitch", "Altezza", Signal::kControl},
               {"gate", "Gate", Signal::kGate},
               {"velocity", "Velocità", Signal::kControl}};
  t.params = {{"voices", "Voci", "", 1, kMaxVoices, 1, 1, false}};
  t.create = []() -> std::unique_ptr<Module> { return std::make_unique<Keyboard>(); };
  return t;
}

void Keyboard::init(float /*sample_rate*/) {}

void Keyboard::set_param(int index, float value) {
  if (index != 0) return;
  int voices = static_cast<int>(std::round(std::clamp(value, 1.0f, float(kMaxVoices))));
  if (voices == voices_) return;
  // A new layout of voices starts silent: no note is left hanging on a voice that went away.
  voices_ = voices;
  held_count_ = 0;
  gate_ = 0;
  retrigger_ = released_ = false;
  poly_.fill(Voice{});
}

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

void Keyboard::apply_poly(const Pending& event) {
  Voice* playing = nullptr;
  for (int v = 0; v < voices_; ++v) {
    if (poly_[v].gate > 0 && poly_[v].note == event.note) playing = &poly_[v];
  }
  if (!event.on) {
    if (playing != nullptr) {
      playing->gate = 0;
      playing->released = true;
    }
    return;
  }
  Voice* voice = playing;
  if (voice == nullptr) {
    // A free voice that started longest ago, so release tails ring out; else the oldest.
    for (int pass = 0; pass < 2 && voice == nullptr; ++pass) {
      for (int v = 0; v < voices_; ++v) {
        if (pass == 0 && poly_[v].gate > 0) continue;
        if (voice == nullptr || poly_[v].started < voice->started) voice = &poly_[v];
      }
    }
  }
  if (voice->gate > 0 || voice->released) voice->retrigger = true;
  voice->note = event.note;
  voice->pitch = static_cast<float>(event.note - 60) / 12.0f;
  voice->velocity = event.velocity;
  voice->gate = 1;
  voice->started = ++note_ons_;
}

void Keyboard::process(const float* const* /*in*/, float* const* out) {
  int next = 0;
  if (voices_ == 1) {
    for (int i = 0; i < kBlock; ++i) {
      while (next < pending_count_ && pending_[next].offset <= i) apply(pending_[next++]);
      out[0][i] = pitch_;
      out[1][i] = retrigger_ ? 0.0f : gate_;
      out[2][i] = velocity_;
      retrigger_ = false;
      released_ = false;
    }
    pending_count_ = 0;
    return;
  }
  for (int i = 0; i < kBlock; ++i) {
    while (next < pending_count_ && pending_[next].offset <= i) apply_poly(pending_[next++]);
    for (int v = 0; v < voices_; ++v) {
      Voice& voice = poly_[v];
      out[v * 3][i] = voice.pitch;
      out[v * 3 + 1][i] = voice.retrigger ? 0.0f : voice.gate;
      out[v * 3 + 2][i] = voice.velocity;
      voice.retrigger = false;
      voice.released = false;
    }
  }
  pending_count_ = 0;
}

ModuleType Output::type() {
  ModuleType t;
  t.id = "output";
  t.family = "io";
  t.behavior = "passive";
  t.label = "Altoparlante";
  t.kind = "uscita";
  t.jargon = "output";
  t.inputs = {{"left", "Sinistra", Signal::kAudio}, {"right", "Destra", Signal::kAudio}};
  t.params = {{"volume", "Volume", "", 0, 1, 0.8f, 0.001f, false}};
  t.mixes_voices = true;
  t.create = []() -> std::unique_ptr<Module> { return std::make_unique<Output>(); };
  return t;
}

void Output::init(float sample_rate) {
  smoothing_ = 1.0f - std::exp(-1.0f / (0.02f * sample_rate));
  started_ = false;
}

void Output::set_param(int index, float value) {
  if (index == 0) volume_target_ = std::clamp(value, 0.0f, 1.0f);
}

void Output::set_connected(const std::vector<bool>& inputs) {
  right_connected_ = inputs.size() > 1 && inputs[1];
}

void Output::process(const float* const* in, float* const* /*out*/) {
  // The knob's value arrives after init: the first block starts at it, as every other knob does.
  if (!started_) volume_ = volume_target_;
  started_ = true;
  const float* right = right_connected_ ? in[1] : in[0];
  for (int i = 0; i < kBlock; ++i) {
    volume_ += (volume_target_ - volume_) * smoothing_;
    left_[i] = std::clamp(in[0][i] * volume_, -1.0f, 1.0f);
    right_[i] = std::clamp(right[i] * volume_, -1.0f, 1.0f);
  }
}

const float* Output::sink(int channel) const { return channel == 0 ? left_.data() : right_.data(); }

ModuleType Sequencer::type() {
  ModuleType t;
  t.id = "sequencer";
  t.family = "time";
  t.behavior = "passive";
  t.label = "Carillon";
  t.kind = "sequenziatore a 8 passi";
  t.jargon = "step sequencer";
  t.columns = kSteps;
  t.inputs = {{"clock", "Clock", Signal::kGate}, {"reset", "Reset", Signal::kGate}};
  t.outputs = {{"pitch", "Altezza", Signal::kControl}, {"gate", "Gate", Signal::kGate}};
  for (int i = 1; i <= kSteps; ++i) {
    std::string n = std::to_string(i);
    t.params.push_back({"note" + n, "Nota " + n, "nota", -24, 24, 0, 1, false});
  }
  for (int i = 1; i <= kSteps; ++i) {
    std::string n = std::to_string(i);
    t.params.push_back({"on" + n, "Attivo " + n, "", 0, 1, 1, 1, false});
  }
  t.params.push_back({"length", "Lunghezza", "passi", 1, kSteps, kSteps, 1, false});
  t.create = []() -> std::unique_ptr<Module> { return std::make_unique<Sequencer>(); };
  return t;
}

void Sequencer::init(float /*sample_rate*/) { on_.fill(true); }

void Sequencer::set_param(int index, float value) {
  if (index >= 0 && index < kSteps) {
    notes_[index] = std::round(std::clamp(value, -24.0f, 24.0f));
  } else if (index >= kSteps && index < 2 * kSteps) {
    on_[index - kSteps] = value >= 0.5f;
  } else if (index == 2 * kSteps) {
    length_ = static_cast<int>(std::round(std::clamp(value, 1.0f, static_cast<float>(kSteps))));
  }
}

void Sequencer::process(const float* const* in, float* const* out) {
  for (int i = 0; i < kBlock; ++i) {
    bool clock = in[0][i] > 0.5f;
    bool reset = in[1][i] > 0.5f;
    if (reset && !reset_high_) step_ = -1;
    if (clock && !clock_high_) {
      step_ = (step_ + 1) % length_;
      step_on_ = on_[step_];
    }
    clock_high_ = clock;
    reset_high_ = reset;
    out[0][i] = step_ < 0 ? 0.0f : notes_[step_] / 12.0f;
    out[1][i] = clock && step_on_ ? 1.0f : 0.0f;
  }
}

ModuleType Pattern::type() {
  ModuleType t;
  t.id = "pattern";
  t.family = "time";
  t.behavior = "passive";
  t.label = "Rosario";
  t.kind = "sequenziatore a 16 passi";
  t.jargon = "step sequencer with accent, gate length and probability";
  t.columns = kSteps;
  t.inputs = {{"clock", "Clock", Signal::kGate}, {"reset", "Reset", Signal::kGate}};
  t.outputs = {{"pitch", "Altezza", Signal::kControl},
               {"gate", "Gate", Signal::kGate},
               {"velocity", "Velocità", Signal::kControl}};
  auto each = [&](const std::string& id, const std::string& label, const std::string& unit,
                  float min, float max, float init, float step) {
    for (int i = 1; i <= kSteps; ++i) {
      std::string n = std::to_string(i);
      t.params.push_back({id + n, label + " " + n, unit, min, max, init, step, false});
    }
  };
  each("note", "Nota", "nota", -24, 24, 0, 1);
  each("on", "Attivo", "", 0, 1, 1, 1);
  each("accent", "Accento", "", 0, 1, 0, 1);
  each("length", "Durata", "", 0.05f, 1, 0.5f, 0.05f);
  each("chance", "Caso", "", 0, 1, 1, 0.01f);
  t.params.push_back({"steps", "Passi", "passi", 1, kSteps, kSteps, 1, false});
  t.params.push_back({"soft", "Senza accento", "", 0, 1, 0.6f, 0.01f, false});
  t.params.push_back({"seed", "Seme", "", 0, 9999, 1, 1, false});
  t.create = []() -> std::unique_ptr<Module> { return std::make_unique<Pattern>(); };
  return t;
}

void Pattern::init(float /*sample_rate*/) {
  on_.fill(true);
  length_.fill(0.5f);
  chance_.fill(1.0f);
  reseed();
}

void Pattern::reseed() {
  // As the Die: nearby seeds give unrelated draws, each voice its own; xorshift needs a
  // non-zero state.
  state_ = static_cast<uint32_t>(seed_) * 2654435761u + 0x9E3779B9u +
           static_cast<uint32_t>(voice_) * 0x85EBCA6Bu;
  if (state_ == 0) state_ = 1;
}

float Pattern::next_chance() {
  state_ ^= state_ << 13;
  state_ ^= state_ >> 17;
  state_ ^= state_ << 5;
  return static_cast<float>(state_ >> 8) / 16777216.0f;
}

void Pattern::set_param(int index, float value) {
  int row = index / kSteps;
  int step = index % kSteps;
  switch (row) {
    case 0:
      notes_[step] = std::round(std::clamp(value, -24.0f, 24.0f));
      return;
    case 1:
      on_[step] = value >= 0.5f;
      return;
    case 2:
      accent_[step] = value >= 0.5f;
      return;
    case 3:
      length_[step] = std::clamp(value, 0.05f, 1.0f);
      return;
    case 4:
      chance_[step] = std::clamp(value, 0.0f, 1.0f);
      return;
    default:
      break;
  }
  int global = index - 5 * kSteps;
  if (global == 0) {
    steps_ = static_cast<int>(std::round(std::clamp(value, 1.0f, static_cast<float>(kSteps))));
  } else if (global == 1) {
    soft_ = std::clamp(value, 0.0f, 1.0f);
  } else if (global == 2) {
    seed_ = static_cast<int>(std::round(std::clamp(value, 0.0f, 9999.0f)));
    reseed();
  }
}

void Pattern::process(const float* const* in, float* const* out) {
  // A minute without a clock edge: the count stops there, so it stays exact.
  constexpr int kLongest = 48000 * 60;
  for (int i = 0; i < kBlock; ++i) {
    bool clock = in[0][i] > 0.5f;
    bool reset = in[1][i] > 0.5f;
    if (reset && !reset_high_) step_ = -1;
    if (clock && !clock_high_) {
      if (step_ >= 0 || period_ > 0) period_ = since_;
      since_ = 0;
      step_ = (step_ + 1) % steps_;
      // Drawn on every edge, played or not: the chances of the other steps stay where they were.
      float draw = next_chance();
      playing_ = on_[step_] && draw < chance_[step_];
      // At least one sample open, and closed one before the next edge so it opens again.
      hold_ = period_ > 1 ? std::clamp(static_cast<int>(std::lround(length_[step_] * period_)), 1,
                                       period_ - 1)
                          : 0;
    }
    clock_high_ = clock;
    reset_high_ = reset;
    bool open = playing_ && (hold_ > 0 ? since_ < hold_ : clock);
    out[0][i] = step_ < 0 ? 0.0f : notes_[step_] / 12.0f;
    out[1][i] = open ? 1.0f : 0.0f;
    out[2][i] = step_ < 0 ? 0.0f : (accent_[step_] ? 1.0f : soft_);
    if (since_ < kLongest) ++since_;
  }
}

ModuleType Random::type() {
  ModuleType t;
  t.id = "random";
  t.family = "chance";
  t.behavior = "passive";
  t.label = "Dado";
  t.kind = "valori casuali";
  t.jargon = "sample and hold";
  t.inputs = {{"clock", "Clock", Signal::kGate}};
  t.outputs = {{"out", "Uscita", Signal::kControl}};
  t.params = {
      {"amount", "Ampiezza", "oct", 0, 2, 1, 0.01f, false},
      {"quantize", "Su note", "", 0, 1, 1, 1, false},
      {"seed", "Seme", "", 0, 9999, 1, 1, false},
  };
  t.create = []() -> std::unique_ptr<Module> { return std::make_unique<Random>(); };
  return t;
}

void Random::init(float /*sample_rate*/) { set_param(2, static_cast<float>(seed_)); }

void Random::set_param(int index, float value) {
  if (index == 0) amount_ = std::clamp(value, 0.0f, 2.0f);
  if (index == 1) quantize_ = value >= 0.5f;
  if (index == 2) {
    seed_ = static_cast<int>(std::round(std::clamp(value, 0.0f, 9999.0f)));
    // Spread the seed so nearby seeds give unrelated sequences, and each voice its own one;
    // xorshift needs a non-zero state.
    state_ = static_cast<uint32_t>(seed_) * 2654435761u + 0x9E3779B9u +
             static_cast<uint32_t>(voice_) * 0x85EBCA6Bu;
    if (state_ == 0) state_ = 1;
  }
}

float Random::next_unit() {
  state_ ^= state_ << 13;
  state_ ^= state_ >> 17;
  state_ ^= state_ << 5;
  return static_cast<float>(state_ >> 8) * (2.0f / 16777216.0f) - 1.0f;
}

void Random::process(const float* const* in, float* const* out) {
  for (int i = 0; i < kBlock; ++i) {
    bool clock = in[0][i] > 0.5f;
    if (clock && !clock_high_) {
      float v = next_unit() * amount_;
      value_ = quantize_ ? std::round(v * 12.0f) / 12.0f : v;
    }
    clock_high_ = clock;
    out[0][i] = value_;
  }
}

ModuleType Euclid::type() {
  ModuleType t;
  t.id = "euclid";
  t.family = "time";
  t.behavior = "passive";
  t.label = "Telaio";
  t.kind = "ritmo euclideo";
  t.jargon = "Euclidean rhythm";
  t.inputs = {{"clock", "Clock", Signal::kGate}, {"reset", "Reset", Signal::kGate}};
  t.outputs = {{"out", "Uscita", Signal::kGate}};
  t.params = {
      {"steps", "Passi", "passi", 1, kMaxSteps, 8, 1, false},
      {"hits", "Colpi", "", 0, kMaxSteps, 3, 1, false},
      {"rotate", "Rotazione", "passi", 0, kMaxSteps - 1, 0, 1, false},
  };
  t.create = []() -> std::unique_ptr<Module> { return std::make_unique<Euclid>(); };
  return t;
}

void Euclid::init(float /*sample_rate*/) { weave(); }

void Euclid::set_param(int index, float value) {
  // Cables move parameters off the knob's whole numbers: round, as the knob would.
  auto whole = [](float v, float lo, float hi) {
    return static_cast<int>(std::round(std::clamp(v, lo, hi)));
  };
  if (index == 0) steps_ = whole(value, 1, kMaxSteps);
  if (index == 1) hits_ = whole(value, 0, kMaxSteps);
  if (index == 2) rotate_ = whole(value, 0, kMaxSteps - 1);
  if (index == 0 || index == 1) weave();
}

void Euclid::weave() {
  // Bjorklund's algorithm, which gives the patterns of Toussaint's "The Euclidean Algorithm
  // Generates Traditional Musical Rhythms" (16 steps, 5 hits: x..x..x..x..x....). Start from
  // one group [x] per hit and one [.] per rest, then append a group of the remainder to each
  // group of the front until at most one group is left over. Groups are bit strings, first
  // step in bit 0; fixed arrays, since a cable may change the knobs during playback.
  struct Group {
    uint32_t bits;
    int length;
  };
  int hits = std::min(hits_, steps_);
  std::array<Group, kMaxSteps> front{};
  std::array<Group, kMaxSteps> rest{};
  int fronts = hits;
  int rests = steps_ - hits;
  for (int i = 0; i < fronts; ++i) front[i] = {1u, 1};
  for (int i = 0; i < rests; ++i) rest[i] = {0u, 1};
  while (fronts > 0 && rests > 1) {
    int paired = std::min(fronts, rests);
    std::array<Group, kMaxSteps> left{};
    int lefts = 0;
    for (int i = paired; i < fronts; ++i) left[lefts++] = front[i];
    for (int i = paired; i < rests; ++i) left[lefts++] = rest[i];
    for (int i = 0; i < paired; ++i) {
      front[i].bits |= rest[i].bits << front[i].length;
      front[i].length += rest[i].length;
    }
    fronts = paired;
    rest = left;
    rests = lefts;
  }
  int at = 0;
  auto lay = [&](const Group& g) {
    for (int b = 0; b < g.length; ++b) pattern_[at++] = ((g.bits >> b) & 1u) != 0;
  };
  for (int i = 0; i < fronts; ++i) lay(front[i]);
  for (int i = 0; i < rests; ++i) lay(rest[i]);
}

bool Euclid::hit_at(int step) const {
  int rotate = rotate_ % steps_;
  return pattern_[(step - rotate + steps_) % steps_];
}

void Euclid::process(const float* const* in, float* const* out) {
  for (int i = 0; i < kBlock; ++i) {
    bool clock = in[0][i] > 0.5f;
    bool reset = in[1][i] > 0.5f;
    // The step and whether it hits are fixed at its rising edge, so a knob or a cable moving
    // during a pulse never cuts it short. As on the Gear, a reset that lands while the clock
    // is high makes that pulse the first step: a reset and a clock from two sources a sample
    // apart still start together.
    if (reset && !reset_high_) {
      step_ = clock ? 0 : -1;
      hit_ = clock && hit_at(0);
    } else if (clock && !clock_high_) {
      step_ = (step_ + 1) % steps_;
      hit_ = hit_at(step_);
    }
    clock_high_ = clock;
    reset_high_ = reset;
    out[0][i] = clock && hit_ ? 1.0f : 0.0f;
  }
}

ModuleType Turing::type() {
  ModuleType t;
  t.id = "turing";
  t.family = "chance";
  t.behavior = "passive";
  t.label = "Memoria";
  t.kind = "registro a scorrimento";
  t.jargon = "Turing machine (shift register)";
  // All five knobs in one row: the panel is wide enough for the kind and the id on one line.
  t.columns = 5;
  t.inputs = {{"clock", "Clock", Signal::kGate}};
  t.outputs = {{"out", "Uscita", Signal::kControl}, {"gate", "Gate", Signal::kGate}};
  t.params = {
      {"length", "Lunghezza", "passi", 2, kMaxLength, 8, 1, false},
      {"change", "Cambio", "", 0, 1, 0.1f, 0.001f, false},
      {"range", "Estensione", "oct", 0, 4, 1, 0.01f, false},
      {"polarity", "Partenza", "", 0, 1, 0, 1, false, {"centro", "zero"}},
      {"seed", "Seme", "", 0, 9999, 1, 1, false},
  };
  t.create = []() -> std::unique_ptr<Module> { return std::make_unique<Turing>(); };
  return t;
}

void Turing::init(float /*sample_rate*/) { reseed(); }

void Turing::set_voice(int voice) {
  voice_ = voice;
  reseed();
}

void Turing::set_param(int index, float value) {
  if (index == 0) length_ = static_cast<int>(std::round(std::clamp(value, 2.0f, 16.0f)));
  if (index == 1) change_ = std::clamp(value, 0.0f, 1.0f);
  if (index == 2) range_ = std::clamp(value, 0.0f, 4.0f);
  if (index == 3) from_zero_ = value >= 0.5f;
  if (index == 4) {
    // Only a new whole seed writes a new loop: a cable wobbling around the same seed must not
    // wipe the register at every block.
    int seed = static_cast<int>(std::round(std::clamp(value, 0.0f, 9999.0f)));
    if (seed != seed_) {
      seed_ = seed;
      reseed();
    }
  }
}

void Turing::reseed() {
  // As in the Die: nearby seeds and voices give unrelated loops; xorshift needs a non-zero
  // state.
  state_ = static_cast<uint32_t>(seed_) * 2654435761u + 0x9E3779B9u +
           static_cast<uint32_t>(voice_) * 0x85EBCA6Bu;
  if (state_ == 0) state_ = 1;
  register_ = next() >> 16;
}

uint32_t Turing::next() {
  state_ ^= state_ << 13;
  state_ ^= state_ >> 17;
  state_ ^= state_ << 5;
  return state_;
}

void Turing::process(const float* const* in, float* const* out) {
  for (int i = 0; i < kBlock; ++i) {
    bool clock = in[0][i] > 0.5f;
    if (clock && !clock_high_) {
      uint32_t leaving = (register_ >> (length_ - 1)) & 1u;
      // A 24-bit draw against the threshold: Change 0 never flips and 1 always does, exactly.
      bool flip = (next() >> 8) < static_cast<uint32_t>(change_ * 16777216.0f);
      register_ = ((register_ << 1) | (leaving ^ (flip ? 1u : 0u))) & 0xFFFFu;
    }
    clock_high_ = clock;
    float unit = static_cast<float>(register_ & 0xFFu) / 255.0f;
    out[0][i] = (from_zero_ ? unit : unit - 0.5f) * range_;
    out[1][i] = clock && (register_ & 1u) != 0 ? 1.0f : 0.0f;
  }
}

}  // namespace piezo
