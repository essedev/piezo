// Modules written directly in C++: the ones that talk to the outside of the graph.
#pragma once

#include <array>
#include <cstdint>
#include <vector>

#include "module.h"

namespace piezo {

// The keyboard: pitch (V/oct, 0 = C4), gate and velocity, on as many voices as its Voices
// knob says. With one voice it is monophonic with last-note priority, and a new note while
// another is held retriggers the gate with a one-sample drop. With more, each note takes a free
// voice (the one that started longest ago), or steals the oldest one when none is free.
class Keyboard final : public Module {
 public:
  static ModuleType type();

  void init(float sample_rate) override;
  void set_param(int index, float value) override;
  void process(const float* const* in, float* const* out) override;
  void note_on(int offset, int note, float velocity) override;
  void note_off(int offset, int note) override;
  int voices() const override { return voices_; }

 private:
  struct Voice {
    int note = -1;
    float pitch = 0;
    float gate = 0;
    float velocity = 0;
    bool retrigger = false;
    bool released = false;
    uint32_t started = 0;  // order of its last note on
  };

  static constexpr int kMaxHeld = 16;
  static constexpr int kMaxPending = 64;
  struct Pending {
    int offset;
    bool on;
    int note;
    float velocity;
  };

  void apply(const Pending& event);
  void apply_poly(const Pending& event);
  void queue(const Pending& event);

  int voices_ = 1;
  std::array<Voice, kMaxVoices> poly_{};
  uint32_t note_ons_ = 0;

  std::array<Pending, kMaxPending> pending_{};
  int pending_count_ = 0;
  std::array<int, kMaxHeld> held_{};
  int held_count_ = 0;
  float pitch_ = 0;
  float gate_ = 0;
  float velocity_ = 0;
  bool retrigger_ = false;
  bool released_ = false;
};

// Stereo output with a smoothed volume and a hard clip at full scale. If only the left input
// is cabled, the signal goes to both channels.
class Output final : public Module {
 public:
  static ModuleType type();

  void init(float sample_rate) override;
  void set_param(int index, float value) override;
  void process(const float* const* in, float* const* out) override;
  void set_connected(const std::vector<bool>& inputs) override;
  const float* sink(int channel) const override;

 private:
  std::array<float, kBlock> left_{};
  std::array<float, kBlock> right_{};
  float volume_ = 0;
  float volume_target_ = 0.8f;
  bool started_ = false;
  float smoothing_ = 0;
  bool right_connected_ = false;
};

// The Music Box: an eight-step sequencer. Each rising edge on the clock input moves to the next
// step, which sets the pitch (semitones from C4) and lets the gate through while the clock
// stays high, if the step is on. A rising edge on reset goes back to the first step.
class Sequencer final : public Module {
 public:
  static constexpr int kSteps = 8;
  static ModuleType type();

  void init(float sample_rate) override;
  void set_param(int index, float value) override;
  void process(const float* const* in, float* const* out) override;

 private:
  std::array<float, kSteps> notes_{};
  std::array<bool, kSteps> on_{};
  int length_ = kSteps;
  int step_ = -1;  // before the first clock edge
  bool clock_high_ = false;
  bool reset_high_ = false;
  bool step_on_ = false;
};

// The Rosary: a sixteen-step sequencer for rhythms with dynamics. Each step has a note, on or
// off, an accent, how long its gate stays open (a share of the time between two clock edges)
// and the chance that it plays; a seeded generator draws that chance the same in every host.
// The Velocity output is 1 on an accented step and Soft on the others.
class Pattern final : public Module {
 public:
  static constexpr int kSteps = 16;
  static ModuleType type();

  void init(float sample_rate) override;
  void set_param(int index, float value) override;
  void process(const float* const* in, float* const* out) override;
  void set_voice(int voice) override { voice_ = voice; }

 private:
  void reseed();
  float next_chance();  // uniform in [0, 1)

  std::array<float, kSteps> notes_{};
  std::array<bool, kSteps> on_{};
  std::array<bool, kSteps> accent_{};
  std::array<float, kSteps> length_{};
  std::array<float, kSteps> chance_{};
  int steps_ = kSteps;
  float soft_ = 0.6f;
  int seed_ = 1;
  int voice_ = 0;
  uint32_t state_ = 1;
  int step_ = -1;  // before the first clock edge
  bool clock_high_ = false;
  bool reset_high_ = false;
  bool playing_ = false;
  // Samples since the last rising clock edge, and between the last two; 0 before them.
  int since_ = 0;
  int period_ = 0;
  int hold_ = 0;  // how long the gate of this step stays open; 0 follows the clock
};

// The Die: on each rising clock edge, a new random value held until the next one. Its own
// seeded generator makes the sequence the same in every host; changing the seed restarts it.
class Random final : public Module {
 public:
  static ModuleType type();

  void init(float sample_rate) override;
  void set_param(int index, float value) override;
  void process(const float* const* in, float* const* out) override;
  void set_voice(int voice) override { voice_ = voice; }

 private:
  float next_unit();  // uniform in [-1, 1)

  uint32_t state_ = 1;
  float amount_ = 1;
  bool quantize_ = true;
  int seed_ = 1;
  int voice_ = 0;
  float value_ = 0;
  bool clock_high_ = false;
};

// The Loom: spreads a number of hits as evenly as it can over a number of steps (Bjorklund's
// Euclidean rhythms), and lets the clock gate through on the steps that hit. Rotate shifts the
// pattern later by whole steps; a rising edge on reset starts again from the first step.
class Euclid final : public Module {
 public:
  static constexpr int kMaxSteps = 32;
  static ModuleType type();

  void init(float sample_rate) override;
  void set_param(int index, float value) override;
  void process(const float* const* in, float* const* out) override;

 private:
  void weave();  // fills pattern_ from steps_ and hits_
  bool hit_at(int step) const;

  std::array<bool, kMaxSteps> pattern_{};
  int steps_ = 8;
  int hits_ = 3;
  int rotate_ = 0;
  int step_ = -1;  // before the first clock edge
  bool clock_high_ = false;
  bool reset_high_ = false;
  bool hit_ = false;
};

// The Memory: a Turing machine, a sixteen-bit shift register clocked by a gate. On each rising
// edge the bit leaving the loop (at Length) comes back in as the newest one, flipped with the
// Change probability: 0 repeats the loop forever, 1 flips every bit so it repeats over twice
// the length. The newest eight bits, read as a number, make a control value.
class Turing final : public Module {
 public:
  static constexpr int kMaxLength = 16;
  static ModuleType type();

  void init(float sample_rate) override;
  void set_param(int index, float value) override;
  void process(const float* const* in, float* const* out) override;
  void set_voice(int voice) override;

 private:
  void reseed();
  uint32_t next();  // xorshift32

  uint32_t state_ = 1;
  uint32_t register_ = 0;  // bit 0 is the newest
  int length_ = 8;
  float change_ = 0.1f;
  float range_ = 1;
  bool from_zero_ = false;
  int seed_ = 1;
  int voice_ = 0;
  bool clock_high_ = false;
};

}  // namespace piezo
