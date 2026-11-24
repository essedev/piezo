// The graph of modules and the clock that renders it, block by block.
#pragma once

#include <array>
#include <cstdint>
#include <memory>
#include <vector>

#include "analysis.h"
#include "module.h"

namespace piezo {

enum Status : int {
  kOk = 0,
  kErrNotInitialized = -1,
  kErrInvalidArgument = -2,
  kErrQueueFull = -3,
  kErrCatalog = -4,
  kErrNotCommitted = -5,
};

enum class EventType : uint8_t { kNoteOn, kNoteOff, kSetParam };

// Time is the absolute sample index; a double holds it exactly for over 5000 years at 48 kHz.
struct Event {
  double time = 0;
  EventType type = EventType::kNoteOn;
  int module = 0;
  int index = 0;    // note or parameter
  float value = 0;  // velocity or parameter value
};

class Engine {
 public:
  static constexpr int kMaxEvents = 1024;
  static constexpr int kMaxRenderFrames = 4096;

  Engine(const std::vector<ModuleType>& types, float sample_rate);

  // Graph edits, also while playing: untouched modules keep their state. Each edit invalidates
  // the patch until the next commit(). Module slots stay stable until removed; a removed
  // slot can be reused by a later add_module().
  int add_module(int type);
  int remove_module(int module);
  int connect(int src, int output, int dst, int input);
  int disconnect(int src, int output, int dst, int input);
  // A cable into a parameter: each block the parameter moves from its knob by amount times the
  // signal, in knob travel (1 is the whole range; on a log scale, the whole range in octaves).
  int connect_param(int src, int output, int dst, int param, float amount);
  int disconnect_param(int src, int output, int dst, int param);
  // Changes the depth of a parameter cable without a commit: safe while dragging.
  int set_amount(int src, int output, int dst, int param, float amount);
  // Listening, not sound: hosts set these so the user can isolate parts of a patch while it
  // plays, never for a render. A muted cable carries silence from the next commit on, and its
  // destination still sees it plugged, so nothing else changes. A probe sends one output, its
  // voices summed, to the speakers in place of the output modules; module -1 turns it off.
  int set_muted(int src, int output, int dst, int input, bool param, bool muted);
  int set_probe(int module, int output);
  // Rank of a module in the patch (hosts use the order of module ids). Processing order and
  // signal sums follow ranks, not slots, so a patch sounds the same however it was built.
  int set_rank(int module, int rank);
  int commit();

  // Events apply in time order. Notes land on their exact sample; parameter changes on the
  // start of the internal block that contains them. Late events apply at the next block.
  int push(const Event& event);

  // Renders frames into output(0) and output(1). Never allocates.
  int render(int frames);
  const float* output(int channel) const;

  // Voices a module runs with in the committed patch, 0 for a free slot.
  int channels(int module) const;
  // The last internal block an output of a module wrote, every voice kBlock samples after the
  // previous one; null for a free slot or an output it does not have.
  const float* module_output(int module, int output) const;
  // What a display module shows, display_size floats of its type; null for any other module.
  const float* display(int module) const;

  // The analysis of the output (analysis.h), for the page's screensaver: off by default, it
  // costs an FFT every Analysis::kHop samples while on.
  void set_analysis(bool on) { analysing_ = on; }
  const float* analysis() const { return analysis_.data(); }

  // Absolute index of the next sample render() will write.
  double now() const { return static_cast<double>(frames_out_); }
  int dropped_events() const { return dropped_events_; }

 private:
  using Buffer = std::array<float, kBlock * kMaxVoices>;
  // One output feeding an input or a parameter: data holds `channels` voices back to back.
  struct Source {
    const float* data;
    int channels;
  };
  struct Mod {
    int param;
    std::vector<Source> sources;
    std::vector<int> cables;  // index in cables_ of each source, for its amount
  };
  struct Node {
    int type;
    int rank = 0;
    std::vector<std::unique_ptr<Module>> voices;  // empty when the slot is free
    int channels = 1;
    std::vector<Buffer> outputs;
    std::vector<Buffer> mixes;  // one per input; used when the input needs a sum
    std::vector<std::vector<Source>> sources;
    std::vector<bool> mixed;       // per input: whether `mixes` holds it
    std::vector<const float*> in;  // channels * inputs
    std::vector<float*> out;       // channels * outputs
    std::vector<float> base;       // each parameter as its knob sets it
    std::vector<bool> modulated;   // per parameter
    std::vector<float> applied;    // channels * params: the value a modulated copy has
    std::vector<Mod> mods;
  };
  struct Cable {
    int src, output, dst, input;
    bool param = false;  // input is a parameter index
    float amount = 1;
    bool muted = false;
  };

  int find_cable(int src, int output, int dst, int input, bool param) const;
  std::unique_ptr<Module> make_voice(const Node& node, int voice) const;
  void set_channels(Node& node, int channels);
  void apply_mods(Node& node);
  void mix_inputs(Node& node);
  bool alive(int module) const;
  void render_block();
  void dispatch(const Event& event, uint64_t block_start);

  const std::vector<ModuleType>& types_;
  float sample_rate_;
  std::vector<Node> nodes_;
  std::vector<Cable> cables_;
  std::vector<int> order_;
  bool committed_ = false;
  bool recommit_ = false;  // a module changed how many voices it makes
  bool analysing_ = false;
  Analysis analysis_;
  int probe_module_ = -1;
  int probe_output_ = 0;

  std::array<Event, kMaxEvents> events_{};
  int event_count_ = 0;
  int dropped_events_ = 0;

  Buffer zeros_{};
  std::array<float, kBlock> block_left_{};
  std::array<float, kBlock> block_right_{};
  int block_read_ = kBlock;
  uint64_t block_start_ = 0;
  uint64_t frames_out_ = 0;
  std::vector<float> out_left_;
  std::vector<float> out_right_;
};

}  // namespace piezo
