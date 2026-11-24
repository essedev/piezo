#include "engine.h"

#include <algorithm>
#include <cmath>
#include <limits>
#include <numeric>

namespace piezo {

namespace {

constexpr float kUnset = std::numeric_limits<float>::quiet_NaN();
// A probe plays like an output module at its default volume, with the same limit.
constexpr float kProbeGain = 0.8f;

// A knob value as knob travel: 0 at its minimum, 1 at its maximum, in octaves on a log scale.
float to_travel(const ParamSpec& spec, float value) {
  if (spec.max <= spec.min) return 0;
  if (spec.log_scale) return std::log(value / spec.min) / std::log(spec.max / spec.min);
  return (value - spec.min) / (spec.max - spec.min);
}

float from_travel(const ParamSpec& spec, float travel) {
  float t = std::clamp(travel, 0.0f, 1.0f);
  float value = spec.log_scale ? spec.min * std::pow(spec.max / spec.min, t)
                               : spec.min + t * (spec.max - spec.min);
  // Choices and whole numbers (a seed, a step count) stay on their steps.
  if (!spec.options.empty() || spec.step >= 1) {
    value = spec.min + std::round((value - spec.min) / spec.step) * spec.step;
  }
  return std::clamp(value, spec.min, spec.max);
}

}  // namespace

Engine::Engine(const std::vector<ModuleType>& types, float sample_rate)
    : types_(types),
      sample_rate_(sample_rate),
      out_left_(kMaxRenderFrames, 0.0f),
      out_right_(kMaxRenderFrames, 0.0f) {
  analysis_.init(sample_rate);
}

bool Engine::alive(int module) const {
  return module >= 0 && module < static_cast<int>(nodes_.size()) && !nodes_[module].voices.empty();
}

std::unique_ptr<Module> Engine::make_voice(const Node& node, int voice) const {
  const ModuleType& spec = types_[node.type];
  std::unique_ptr<Module> module = spec.create();
  module->init(sample_rate_);
  module->set_voice(voice);
  for (size_t p = 0; p < spec.params.size(); ++p) {
    module->set_param(static_cast<int>(p), node.base[p]);
  }
  return module;
}

int Engine::add_module(int type) {
  if (type < 0 || type >= static_cast<int>(types_.size())) return kErrInvalidArgument;
  const ModuleType& spec = types_[type];
  Node node;
  node.type = type;
  for (const ParamSpec& p : spec.params) node.base.push_back(p.init);
  node.modulated.assign(spec.params.size(), false);
  node.voices.push_back(make_voice(node, 0));
  node.outputs.resize(spec.outputs.size());
  node.sources.resize(spec.inputs.size());
  committed_ = false;
  for (size_t slot = 0; slot < nodes_.size(); ++slot) {
    if (nodes_[slot].voices.empty()) {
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
  // The slot may be reused by another module: the probe must not follow it there.
  if (probe_module_ == module) probe_module_ = -1;
  committed_ = false;
  return kOk;
}

int Engine::set_rank(int module, int rank) {
  if (!alive(module)) return kErrInvalidArgument;
  nodes_[module].rank = rank;
  committed_ = false;
  return kOk;
}

int Engine::find_cable(int src, int output, int dst, int input, bool param) const {
  for (size_t i = 0; i < cables_.size(); ++i) {
    const Cable& c = cables_[i];
    if (c.src == src && c.output == output && c.dst == dst && c.input == input &&
        c.param == param) {
      return static_cast<int>(i);
    }
  }
  return -1;
}

int Engine::disconnect(int src, int output, int dst, int input) {
  int at = find_cable(src, output, dst, input, false);
  if (at < 0) return kErrInvalidArgument;
  cables_.erase(cables_.begin() + at);
  committed_ = false;
  return kOk;
}

int Engine::disconnect_param(int src, int output, int dst, int param) {
  int at = find_cable(src, output, dst, param, true);
  if (at < 0) return kErrInvalidArgument;
  cables_.erase(cables_.begin() + at);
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
  if (find_cable(src, output, dst, input, false) >= 0) return kErrInvalidArgument;
  cables_.push_back({src, output, dst, input, false, 1});
  committed_ = false;
  return kOk;
}

int Engine::connect_param(int src, int output, int dst, int param, float amount) {
  if (!alive(src) || !alive(dst) || !std::isfinite(amount)) return kErrInvalidArgument;
  if (output < 0 || output >= static_cast<int>(types_[nodes_[src].type].outputs.size())) {
    return kErrInvalidArgument;
  }
  if (param < 0 || param >= static_cast<int>(types_[nodes_[dst].type].params.size())) {
    return kErrInvalidArgument;
  }
  if (find_cable(src, output, dst, param, true) >= 0) return kErrInvalidArgument;
  cables_.push_back({src, output, dst, param, true, amount});
  committed_ = false;
  return kOk;
}

int Engine::set_amount(int src, int output, int dst, int param, float amount) {
  if (!std::isfinite(amount)) return kErrInvalidArgument;
  int at = find_cable(src, output, dst, param, true);
  if (at < 0) return kErrInvalidArgument;
  cables_[at].amount = amount;
  return kOk;
}

int Engine::set_muted(int src, int output, int dst, int input, bool param, bool muted) {
  int at = find_cable(src, output, dst, input, param);
  if (at < 0) return kErrInvalidArgument;
  if (cables_[at].muted != muted) {
    cables_[at].muted = muted;
    committed_ = false;
  }
  return kOk;
}

int Engine::set_probe(int module, int output) {
  if (module < 0) {
    probe_module_ = -1;
    return kOk;
  }
  if (!alive(module) || output < 0 ||
      output >= static_cast<int>(types_[nodes_[module].type].outputs.size())) {
    return kErrInvalidArgument;
  }
  probe_module_ = module;
  probe_output_ = output;
  return kOk;
}

void Engine::set_channels(Node& node, int channels) {
  node.channels = channels;
  if (node.voices[0]->voices() > 0) return;  // one copy makes every voice
  while (static_cast<int>(node.voices.size()) < channels) {
    node.voices.push_back(make_voice(node, static_cast<int>(node.voices.size())));
  }
  while (static_cast<int>(node.voices.size()) > channels) node.voices.pop_back();
}

int Engine::commit() {
  int count = static_cast<int>(nodes_.size());
  // Lower rank first, slot only as a last resort for equal ranks.
  auto before = [this](int a, int b) {
    return nodes_[a].rank != nodes_[b].rank ? nodes_[a].rank < nodes_[b].rank : a < b;
  };

  // Voices: a module runs as many as the widest cable it receives, settled across cycles too.
  // Counts only grow while settling, and never past kMaxVoices, so the loop ends.
  std::vector<int> channels(count, 1);
  for (int n = 0; n < count; ++n) {
    if (alive(n) && nodes_[n].voices[0]->voices() > 0) {
      channels[n] = std::clamp(nodes_[n].voices[0]->voices(), 1, kMaxVoices);
    }
  }
  for (bool changed = true; changed;) {
    changed = false;
    for (const Cable& c : cables_) {
      const Node& dst = nodes_[c.dst];
      if (dst.voices[0]->voices() > 0 || types_[dst.type].mixes_voices) continue;
      if (channels[c.src] > channels[c.dst]) {
        channels[c.dst] = channels[c.src];
        changed = true;
      }
    }
  }
  for (int n = 0; n < count; ++n) {
    if (alive(n)) set_channels(nodes_[n], channels[n]);
  }

  // Sources in rank order: float sums are not associative, so their order is part of the sound.
  std::vector<int> sorted(cables_.size());
  std::iota(sorted.begin(), sorted.end(), 0);
  std::stable_sort(sorted.begin(), sorted.end(), [&](int x, int y) {
    const Cable& a = cables_[x];
    const Cable& b = cables_[y];
    if (a.src != b.src) return before(a.src, b.src);
    return a.output < b.output;
  });
  for (Node& node : nodes_) {
    for (auto& sources : node.sources) sources.clear();
    node.mods.clear();
  }
  for (int index : sorted) {
    const Cable& c = cables_[index];
    const Node& src = nodes_[c.src];
    // A muted cable reads silence; it keeps its voices, so the patch keeps its shape.
    Source source{c.muted ? zeros_.data() : src.outputs[c.output].data(), src.channels};
    Node& dst = nodes_[c.dst];
    if (!c.param) {
      dst.sources[c.input].push_back(source);
      continue;
    }
    auto mod = std::find_if(dst.mods.begin(), dst.mods.end(),
                            [&](const Mod& m) { return m.param == c.input; });
    if (mod == dst.mods.end()) mod = dst.mods.insert(dst.mods.end(), Mod{c.input, {}, {}});
    mod->sources.push_back(source);
    mod->cables.push_back(index);
  }

  for (Node& node : nodes_) {
    if (node.voices.empty()) continue;
    const ModuleType& spec = types_[node.type];
    int inputs = static_cast<int>(node.sources.size());
    int outputs = static_cast<int>(node.outputs.size());
    node.mixes.resize(inputs);
    node.mixed.assign(inputs, false);
    node.in.assign(static_cast<size_t>(node.channels) * inputs, zeros_.data());
    std::vector<bool> connected(inputs, false);
    for (int i = 0; i < inputs; ++i) {
      const std::vector<Source>& sources = node.sources[i];
      connected[i] = !sources.empty();
      node.mixed[i] = sources.size() > 1 ||
                      (spec.mixes_voices && sources.size() == 1 && sources[0].channels > 1);
      for (int v = 0; v < node.channels; ++v) {
        const float*& in = node.in[static_cast<size_t>(v) * inputs + i];
        if (node.mixed[i]) {
          in = node.mixes[i].data() + v * kBlock;
        } else if (!sources.empty()) {
          const Source& s = sources[0];
          if (s.channels == 1) {
            in = s.data;  // a single voice reaches every voice
          } else if (v < s.channels) {
            in = s.data + v * kBlock;
          }
        }
      }
    }
    node.out.clear();
    for (int v = 0; v < node.channels; ++v) {
      for (int o = 0; o < outputs; ++o) node.out.push_back(node.outputs[o].data() + v * kBlock);
    }
    for (auto& voice : node.voices) voice->set_connected(connected);

    // A parameter that lost its last cable goes back to its knob.
    int params = static_cast<int>(spec.params.size());
    std::vector<bool> modulated(params, false);
    for (const Mod& m : node.mods) modulated[m.param] = true;
    node.applied.resize(node.voices.size() * params, kUnset);
    for (int p = 0; p < params; ++p) {
      if (!node.modulated[p] || modulated[p]) continue;
      for (size_t v = 0; v < node.voices.size(); ++v) {
        node.voices[v]->set_param(p, node.base[p]);
        node.applied[v * params + p] = kUnset;
      }
    }
    node.modulated = std::move(modulated);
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
    if (alive(n))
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
  recommit_ = false;
  return kOk;
}

int Engine::channels(int module) const { return alive(module) ? nodes_[module].channels : 0; }

const float* Engine::display(int module) const {
  return alive(module) ? nodes_[module].voices[0]->display() : nullptr;
}

const float* Engine::module_output(int module, int output) const {
  if (!alive(module) || output < 0 || output >= static_cast<int>(nodes_[module].outputs.size())) {
    return nullptr;
  }
  return nodes_[module].outputs[output].data();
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
    case EventType::kSetParam: {
      // The module may have been removed after the event was queued.
      if (!alive(event.module)) break;
      Node& node = nodes_[event.module];
      node.base[event.index] = event.value;
      // A modulated parameter takes its new knob at the start of the block, with its cables.
      if (!node.modulated[event.index]) {
        for (auto& voice : node.voices) voice->set_param(event.index, event.value);
      }
      int made = node.voices[0]->voices();
      if (made > 0 && std::clamp(made, 1, kMaxVoices) != node.channels) recommit_ = true;
      break;
    }
    case EventType::kNoteOn:
      for (int id : order_) {
        for (auto& voice : nodes_[id].voices) voice->note_on(offset, event.index, event.value);
      }
      break;
    case EventType::kNoteOff:
      for (int id : order_) {
        for (auto& voice : nodes_[id].voices) voice->note_off(offset, event.index);
      }
      break;
  }
}

void Engine::mix_inputs(Node& node) {
  bool sums_voices = types_[node.type].mixes_voices;
  for (size_t i = 0; i < node.sources.size(); ++i) {
    if (!node.mixed[i]) continue;
    float* mix = node.mixes[i].data();
    std::fill(mix, mix + node.channels * kBlock, 0.0f);
    for (const Source& src : node.sources[i]) {
      if (sums_voices) {
        for (int v = 0; v < src.channels; ++v) {
          const float* data = src.data + v * kBlock;
          for (int s = 0; s < kBlock; ++s) mix[s] += data[s];
        }
        continue;
      }
      for (int v = 0; v < node.channels; ++v) {
        if (src.channels > 1 && v >= src.channels) continue;
        const float* data = src.channels == 1 ? src.data : src.data + v * kBlock;
        float* out = mix + v * kBlock;
        for (int s = 0; s < kBlock; ++s) out[s] += data[s];
      }
    }
  }
}

void Engine::apply_mods(Node& node) {
  const ModuleType& spec = types_[node.type];
  size_t params = spec.params.size();
  for (const Mod& mod : node.mods) {
    const ParamSpec& param = spec.params[mod.param];
    float knob = to_travel(param, node.base[mod.param]);
    for (size_t v = 0; v < node.voices.size(); ++v) {
      float travel = knob;
      for (size_t k = 0; k < mod.sources.size(); ++k) {
        const Source& s = mod.sources[k];
        int voice = static_cast<int>(v);
        if (s.channels > 1 && voice >= s.channels) continue;
        // The source's value at the start of the block: parameters move on the block grid.
        float signal = s.channels == 1 ? s.data[0] : s.data[voice * kBlock];
        travel += cables_[mod.cables[k]].amount * signal;
      }
      float value = from_travel(param, travel);
      float& applied = node.applied[v * params + mod.param];
      if (value != applied) {
        node.voices[v]->set_param(mod.param, value);
        applied = value;
      }
    }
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
  // The keyboard changed its number of voices: a structural edit, like one from the host.
  if (recommit_) commit();

  for (int id : order_) {
    Node& node = nodes_[id];
    mix_inputs(node);
    apply_mods(node);
    if (node.voices.size() == 1) {
      node.voices[0]->process(node.in.data(), node.out.data());
      continue;
    }
    size_t inputs = node.sources.size();
    size_t outputs = node.outputs.size();
    for (size_t v = 0; v < node.voices.size(); ++v) {
      node.voices[v]->process(node.in.data() + v * inputs, node.out.data() + v * outputs);
    }
  }

  block_left_.fill(0.0f);
  block_right_.fill(0.0f);
  if (probe_module_ >= 0) {
    const Node& node = nodes_[probe_module_];
    const float* data = node.outputs[probe_output_].data();
    for (int v = 0; v < node.channels; ++v) {
      for (int s = 0; s < kBlock; ++s) block_left_[s] += data[v * kBlock + s];
    }
    for (int s = 0; s < kBlock; ++s) {
      block_left_[s] = std::clamp(block_left_[s] * kProbeGain, -1.0f, 1.0f);
      block_right_[s] = block_left_[s];
    }
  } else {
    for (int id : order_) {
      for (const auto& voice : nodes_[id].voices) {
        const float* left = voice->sink(0);
        if (left == nullptr) continue;
        const float* right = voice->sink(1);
        for (int s = 0; s < kBlock; ++s) {
          block_left_[s] += left[s];
          block_right_[s] += right[s];
        }
      }
    }
  }
  if (analysing_) analysis_.push(block_left_.data(), block_right_.data(), kBlock);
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
