// A block of the rack: its type description (ports, params) and its runtime instance.
#pragma once

#include <memory>
#include <string>
#include <vector>

namespace piezo {

// The engine renders in fixed internal blocks: parameter changes land on this grid, and
// feedback connections are delayed by exactly one block, whatever the host buffer size.
inline constexpr int kBlock = 32;

// What a port carries: audio, a control voltage (pitch, envelopes, random values) or a gate
// (gates, triggers, clock ticks). Inputs declare what they expect; any output can still feed
// any input, as on a modular. The UI colors cables and jacks by it.
enum class Signal { kAudio, kControl, kGate };

struct PortSpec {
  std::string id;
  std::string label;
  Signal signal = Signal::kAudio;
};

struct ParamSpec {
  std::string id;
  std::string label;
  std::string unit;
  float min = 0;
  float max = 1;
  float init = 0;
  float step = 0;
  bool log_scale = false;
  // A choice: the name of each value from min up, one step apart. Empty for a number.
  std::vector<std::string> options = {};
};

class Module {
 public:
  virtual ~Module() = default;
  virtual void init(float sample_rate) = 0;
  virtual void set_param(int index, float value) = 0;
  // Renders kBlock samples; every in[i] and out[i] points to kBlock floats.
  virtual void process(const float* const* in, float* const* out) = 0;
  // Note events, with the sample offset inside the next block. Only the keyboard uses them.
  virtual void note_on(int /*offset*/, int /*note*/, float /*velocity*/) {}
  virtual void note_off(int /*offset*/, int /*note*/) {}
  // Which inputs have at least one cable, set once when the patch is committed.
  virtual void set_connected(const std::vector<bool>& /*inputs*/) {}
  // Sinks feed the engine output; channel 0 is left, 1 is right.
  virtual const float* sink(int /*channel*/) const { return nullptr; }
};

struct ModuleType {
  std::string id;
  std::string label;   // the character name shown on the device
  std::string kind;    // the technical name, in Italian
  std::string jargon;  // what synth players call it, often English: shown when studying
  // What it does in the sound: sound, timbre, dynamics, space, time, chance, modulation
  // or io.
  std::string family;
  // active: produces something on its own; passive: acts on what it receives; live: played.
  std::string behavior;
  int columns = 0;  // controls per row on the device; 0 lets the UI decide
  std::vector<PortSpec> inputs;
  std::vector<PortSpec> outputs;
  std::vector<ParamSpec> params;
  std::unique_ptr<Module> (*create)() = nullptr;
};

}  // namespace piezo
