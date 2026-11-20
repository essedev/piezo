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
  float smoothing_ = 0;
  bool right_connected_ = false;
};

// The Carillon: an eight-step sequencer. Each rising edge on the clock input moves to the next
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

}  // namespace piezo
