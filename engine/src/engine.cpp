#include "engine.h"

#include <algorithm>
#include <cmath>

namespace piezo {

Engine::Engine(const std::vector<ModuleType>& types, float sample_rate)
    : types_(types),
      sample_rate_(sample_rate),
      out_left_(kMaxRenderFrames, 0.0f),
      out_right_(kMaxRenderFrames, 0.0f) {}

bool Engine::alive(int module) const {
  return module >= 0 && module < static_cast<int>(nodes_.size()) && nodes_[module].module;
}

int Engine::add_module(int type) {
  if (type < 0 || type >= static_cast<int>(types_.size())) return kErrInvalidArgument;
  const ModuleType& spec = types_[type];
  Node node;
  node.type = type;
  node.module = spec.create();
  node.module->init(sample_rate_);
  for (size_t p = 0; p < spec.params.size(); ++p) {
    node.module->set_param(static_cast<int>(p), spec.params[p].init);
  }
  node.outputs.resize(spec.outputs.size());
  node.sources.resize(spec.inputs.size());
  committed_ = false;
  for (size_t slot = 0; slot < nodes_.size(); ++slot) {
    if (!nodes_[slot].module) {
      nodes_[slot] = std::move(node);
      return static_cast<int>(slot);
    }
  }
  nodes_.push_back(std::move(node));
  return static_cast<int>(nodes_.size()) - 1;
}

int Engine::remove_module(int module) {
  if (!alive(module)) return kErrInvalidArgument;
  std::erase_if(cables_, [module](const Cable& c) { return c.src == module || c.dst == module; });
  nodes_[module] = Node{};
  committed_ = false;
  return kOk;
}

int Engine::set_rank(int module, int rank) {
  if (!alive(module)) return kErrInvalidArgument;
  nodes_[module].rank = rank;
  committed_ = false;
  return kOk;
}

int Engine::disconnect(int src, int output, int dst, int input) {
  auto removed = std::erase_if(cables_, [&](const Cable& c) {
    return c.src == src && c.output == output && c.dst == dst && c.input == input;
  });
  if (removed == 0) return kErrInvalidArgument;
  committed_ = false;
  return kOk;
}

int Engine::connect(int src, int output, int dst, int input) {
  if (!alive(src) || !alive(dst)) return kErrInvalidArgument;
  if (output < 0 || output >= static_cast<int>(types_[nodes_[src].type].outputs.size())) {
    return kErrInvalidArgument;
  }
  if (input < 0 || input >= static_cast<int>(types_[nodes_[dst].type].inputs.size())) {
    return kErrInvalidArgument;
  }
  for (const Cable& c : cables_) {
    if (c.src == src && c.output == output && c.dst == dst && c.input == input) {
      return kErrInvalidArgument;
    }
  }
  cables_.push_back({src, output, dst, input});
  committed_ = false;
  return kOk;
}

int Engine::commit() {
  int count = static_cast<int>(nodes_.size());
  // Lower rank first, slot only as a last resort for equal ranks.
  auto before = [this](int a, int b) {
    return nodes_[a].rank != nodes_[b].rank ? nodes_[a].rank < nodes_[b].rank : a < b;
  };

  // Sources in rank order: float sums are not associative, so their order is part of the sound.
  std::vector<Cable> sorted = cables_;
  std::sort(sorted.begin(), sorted.end(), [&](const Cable& x, const Cable& y) {
    if (x.src != y.src) return before(x.src, y.src);
    return x.output < y.output;
  });
  for (Node& node : nodes_) {
    for (auto& sources : node.sources) sources.clear();
  }
  for (const Cable& c : sorted) {
    nodes_[c.dst].sources[c.input].push_back(nodes_[c.src].outputs[c.output].data());
  }

  for (Node& node : nodes_) {
    if (!node.module) continue;
    int inputs = static_cast<int>(node.sources.size());
    node.mixes.assign(inputs, {});
    node.in.assign(inputs, zeros_.data());
    std::vector<bool> connected(inputs, false);
    for (int i = 0; i < inputs; ++i) {
      connected[i] = !node.sources[i].empty();
      if (node.sources[i].size() == 1) node.in[i] = node.sources[i][0];
      if (node.sources[i].size() > 1) node.in[i] = node.mixes[i].data();
    }
    node.out.clear();
    for (auto& buffer : node.outputs) node.out.push_back(buffer.data());
    node.module->set_connected(connected);
  }

  // Topological order, lowest rank first among the ready ones. In a cycle the lowest pending
  // rank goes first and reads its sources' previous block: a fixed one-block feedback delay.
  std::vector<int> pending_inputs(count, 0);
  for (const Cable& c : cables_) {
    if (c.src != c.dst) ++pending_inputs[c.dst];
  }
  std::vector<bool> placed(count, false);
  int live = 0;
  for (int n = 0; n < count; ++n) {
    if (nodes_[n].module)
      ++live;
    else
      placed[n] = true;
  }
  order_.clear();
  while (static_cast<int>(order_.size()) < live) {
    int next = -1;
    for (int n = 0; n < count; ++n) {
      if (!placed[n] && pending_inputs[n] == 0 && (next < 0 || before(n, next))) next = n;
    }
    if (next < 0) {  // only cycles left
      for (int n = 0; n < count; ++n) {
        if (!placed[n] && (next < 0 || before(n, next))) next = n;
      }
    }
    placed[next] = true;
    order_.push_back(next);
    for (const Cable& c : cables_) {
      if (c.src == next && c.dst != next && !placed[c.dst]) --pending_inputs[c.dst];
    }
  }

  committed_ = true;
  return kOk;
}

int Engine::push(const Event& event) {
  if (!std::isfinite(event.time)) return kErrInvalidArgument;
  if (event.type == EventType::kSetParam) {
    if (!alive(event.module)) return kErrInvalidArgument;
    const ModuleType& type = types_[nodes_[event.module].type];
    if (event.index < 0 || event.index >= static_cast<int>(type.params.size())) {
      return kErrInvalidArgument;
    }
  } else if (event.index < 0 || event.index > 127) {
    return kErrInvalidArgument;
  }
  if (event_count_ == kMaxEvents) {
    ++dropped_events_;
    return kErrQueueFull;
  }
  // Stable insertion: equal times keep their arrival order.
  int at = event_count_;
  while (at > 0 && events_[at - 1].time > event.time) {
    events_[at] = events_[at - 1];
    --at;
  }
  events_[at] = event;
  ++event_count_;
  return kOk;
}

void Engine::dispatch(const Event& event, uint64_t block_start) {
  double offset_time = event.time - static_cast<double>(block_start);
  int offset = offset_time <= 0 ? 0 : static_cast<int>(std::floor(offset_time));
  switch (event.type) {
    case EventType::kSetParam:
      // The module may have been removed after the event was queued.
      if (alive(event.module)) nodes_[event.module].module->set_param(event.index, event.value);
      break;
    case EventType::kNoteOn:
      for (int id : order_) nodes_[id].module->note_on(offset, event.index, event.value);
      break;
    case EventType::kNoteOff:
      for (int id : order_) nodes_[id].module->note_off(offset, event.index);
      break;
  }
}

void Engine::render_block() {
  double block_end = static_cast<double>(block_start_ + kBlock);
  int consumed = 0;
  while (consumed < event_count_ && events_[consumed].time < block_end) {
    dispatch(events_[consumed++], block_start_);
  }
  std::copy(events_.begin() + consumed, events_.begin() + event_count_, events_.begin());
  event_count_ -= consumed;

  for (int id : order_) {
    Node& node = nodes_[id];
    for (size_t i = 0; i < node.sources.size(); ++i) {
      if (node.sources[i].size() < 2) continue;
      float* mix = node.mixes[i].data();
      std::fill(mix, mix + kBlock, 0.0f);
      for (const float* src : node.sources[i]) {
        for (int s = 0; s < kBlock; ++s) mix[s] += src[s];
      }
    }
    node.module->process(node.in.data(), node.out.data());
  }

  block_left_.fill(0.0f);
  block_right_.fill(0.0f);
  for (int id : order_) {
    const Node& node = nodes_[id];
    const float* left = node.module->sink(0);
    if (left == nullptr) continue;
    const float* right = node.module->sink(1);
    for (int s = 0; s < kBlock; ++s) {
      block_left_[s] += left[s];
      block_right_[s] += right[s];
    }
  }
  block_start_ += kBlock;
}

int Engine::render(int frames) {
  if (!committed_) return kErrNotCommitted;
  if (frames < 0 || frames > kMaxRenderFrames) return kErrInvalidArgument;
  int written = 0;
  while (written < frames) {
    if (block_read_ == kBlock) {
      render_block();
      block_read_ = 0;
    }
    int n = std::min(frames - written, kBlock - block_read_);
    std::copy_n(block_left_.data() + block_read_, n, out_left_.data() + written);
    std::copy_n(block_right_.data() + block_read_, n, out_right_.data() + written);
    block_read_ += n;
    written += n;
  }
  frames_out_ += static_cast<uint64_t>(frames);
  return kOk;
}

const float* Engine::output(int channel) const {
  return channel == 0 ? out_left_.data() : out_right_.data();
}

}  // namespace piezo
