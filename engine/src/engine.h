// The graph of modules and the clock that renders it, block by block.
#pragma once

#include <array>
#include <cstdint>
#include <memory>
#include <vector>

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

  // Absolute index of the next sample render() will write.
  double now() const { return static_cast<double>(frames_out_); }
  int dropped_events() const { return dropped_events_; }

 private:
  struct Node {
    int type;
    int rank = 0;
    std::unique_ptr<Module> module;  // null when the slot is free
    std::vector<std::array<float, kBlock>> outputs;
    std::vector<std::array<float, kBlock>> mixes;
    std::vector<std::vector<const float*>> sources;
    std::vector<const float*> in;
    std::vector<float*> out;
  };
  struct Cable {
    int src, output, dst, input;
  };

  bool alive(int module) const;
  void render_block();
  void dispatch(const Event& event, uint64_t block_start);

  const std::vector<ModuleType>& types_;
  float sample_rate_;
  std::vector<Node> nodes_;
  std::vector<Cable> cables_;
  std::vector<int> order_;
  bool committed_ = false;

  std::array<Event, kMaxEvents> events_{};
  int event_count_ = 0;
  int dropped_events_ = 0;

  std::array<float, kBlock> zeros_{};
  std::array<float, kBlock> block_left_{};
  std::array<float, kBlock> block_right_{};
  int block_read_ = kBlock;
  uint64_t block_start_ = 0;
  uint64_t frames_out_ = 0;
  std::vector<float> out_left_;
  std::vector<float> out_right_;
};

}  // namespace piezo
