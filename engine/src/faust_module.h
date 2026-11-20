// Adapts a Faust-generated class to a rack module and describes its type from its metadata.
#pragma once

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "faust_base.h"
#include "module.h"

namespace piezo {

namespace faust_detail {

// The names of a Faust menu, "menu{'a':0;'b':1}", in the order of their values; empty for
// any other style. The values must run from the slider's min, one step apart.
inline std::vector<std::string> menu_options(const std::string& style) {
  std::vector<std::pair<float, std::string>> items;
  if (style.rfind("menu{", 0) != 0) return {};
  size_t at = 5;
  while (true) {
    size_t open = style.find('\'', at);
    if (open == std::string::npos) break;
    size_t close = style.find('\'', open + 1);
    size_t colon = style.find(':', close);
    if (close == std::string::npos || colon == std::string::npos) return {};
    items.push_back({std::strtof(style.c_str() + colon + 1, nullptr),
                     style.substr(open + 1, close - open - 1)});
    at = colon + 1;
  }
  std::sort(items.begin(), items.end());
  std::vector<std::string> names;
  for (auto& item : items) names.push_back(std::move(item.second));
  return names;
}

struct Zone {
  FAUSTFLOAT* zone;
  ParamSpec spec;
};

// Collects the parameters in declaration order, with the metadata declared before each one.
class ParamCollector final : public UI {
 public:
  std::vector<Zone> zones;

  void declare(FAUSTFLOAT* zone, const char* key, const char* value) override {
    pending_.push_back({zone, key, value});
  }
  void addHorizontalSlider(const char* id, FAUSTFLOAT* zone, FAUSTFLOAT init, FAUSTFLOAT min,
                           FAUSTFLOAT max, FAUSTFLOAT step) override {
    add(id, zone, init, min, max, step);
  }
  void addVerticalSlider(const char* id, FAUSTFLOAT* zone, FAUSTFLOAT init, FAUSTFLOAT min,
                         FAUSTFLOAT max, FAUSTFLOAT step) override {
    add(id, zone, init, min, max, step);
  }
  void addNumEntry(const char* id, FAUSTFLOAT* zone, FAUSTFLOAT init, FAUSTFLOAT min,
                   FAUSTFLOAT max, FAUSTFLOAT step) override {
    add(id, zone, init, min, max, step);
  }
  void addCheckButton(const char* id, FAUSTFLOAT* zone) override { add(id, zone, 0, 0, 1, 1); }

 private:
  struct Pending {
    FAUSTFLOAT* zone;
    std::string key;
    std::string value;
  };
  std::vector<Pending> pending_;

  void add(const char* id, FAUSTFLOAT* zone, float init, float min, float max, float step) {
    ParamSpec spec{id, id, "", min, max, init, step, false};
    for (const Pending& p : pending_) {
      if (p.zone != zone) continue;
      if (p.key == "label") spec.label = p.value;
      if (p.key == "unit") spec.unit = p.value;
      if (p.key == "scale") spec.log_scale = p.value == "log";
      if (p.key == "style") spec.options = menu_options(p.value);
    }
    zones.push_back({zone, std::move(spec)});
  }
};

class MetaCollector final : public Meta {
 public:
  std::string name, label, kind, jargon, family, behavior, columns, inputs, outputs, normals;
  std::string mixes_voices;

  void declare(const char* key, const char* value) override {
    std::string k = key;
    if (k == "name") name = value;
    if (k == "piezo_label") label = value;
    if (k == "piezo_kind") kind = value;
    if (k == "piezo_jargon") jargon = value;
    if (k == "piezo_family") family = value;
    if (k == "piezo_behavior") behavior = value;
    if (k == "piezo_columns") columns = value;
    if (k == "piezo_inputs") inputs = value;
    if (k == "piezo_outputs") outputs = value;
    if (k == "piezo_normals") normals = value;
    if (k == "piezo_mixes_voices") mixes_voices = value;
  }
};

// Parses "in_right=in,b=a" into pairs of input indices: an input left without a cable reads
// the one it names, as a jack's normal on hardware (a right channel takes the left). Empty if
// a name is not an input.
inline std::optional<std::vector<std::pair<int, int>>> parse_normals(
    const std::string& text, const std::vector<PortSpec>& inputs) {
  auto index = [&](const std::string& id) {
    for (size_t i = 0; i < inputs.size(); ++i) {
      if (inputs[i].id == id) return static_cast<int>(i);
    }
    return -1;
  };
  std::vector<std::pair<int, int>> pairs;
  size_t start = 0;
  while (start < text.size()) {
    size_t end = text.find(',', start);
    if (end == std::string::npos) end = text.size();
    std::string item = text.substr(start, end - start);
    size_t eq = item.find('=');
    if (eq == std::string::npos) return std::nullopt;
    int to = index(item.substr(0, eq));
    int from = index(item.substr(eq + 1));
    if (to < 0 || from < 0 || to == from) return std::nullopt;
    pairs.push_back({to, from});
    start = end + 1;
  }
  return pairs;
}

inline std::optional<Signal> parse_signal(const std::string& text) {
  if (text == "audio") return Signal::kAudio;
  if (text == "control") return Signal::kControl;
  if (text == "gate") return Signal::kGate;
  return std::nullopt;
}

// Parses "id=Label:signal,id=Label:signal" into ports; empty if an item lacks its label or
// its signal, or names an unknown signal: every port must say what it carries.
inline std::optional<std::vector<PortSpec>> parse_ports(const std::string& text) {
  std::vector<PortSpec> ports;
  size_t start = 0;
  while (start < text.size()) {
    size_t end = text.find(',', start);
    if (end == std::string::npos) end = text.size();
    std::string item = text.substr(start, end - start);
    size_t eq = item.find('=');
    size_t colon = item.rfind(':');
    if (eq == std::string::npos || colon == std::string::npos || colon < eq) return std::nullopt;
    std::optional<Signal> signal = parse_signal(item.substr(colon + 1));
    if (!signal) return std::nullopt;
    ports.push_back({item.substr(0, eq), item.substr(eq + 1, colon - eq - 1), *signal});
    start = end + 1;
  }
  return ports;
}

}  // namespace faust_detail

using PortList = std::vector<PortSpec>;

template <class Dsp>
class FaustModule final : public Module {
 public:
  void init(float sample_rate) override {
    dsp_.init(static_cast<int>(sample_rate));
    faust_detail::ParamCollector collector;
    dsp_.buildUserInterface(&collector);
    zones_ = std::move(collector.zones);
    // describe_faust() refused the type if these did not parse.
    faust_detail::MetaCollector meta;
    dsp_.metadata(&meta);
    auto inputs = faust_detail::parse_ports(meta.inputs);
    auto normals = faust_detail::parse_normals(meta.normals, inputs ? *inputs : PortList{});
    if (normals) normals_ = std::move(*normals);
    for (size_t i = 0; i < zones_.size(); ++i) {
      if (zones_[i].spec.id == "seed") seed_ = static_cast<int>(i);
    }
    inputs_.assign(dsp_.getNumInputs(), nullptr);
    use_.assign(normals_.size(), false);
  }

  void set_param(int index, float value) override {
    if (index < 0 || index >= static_cast<int>(zones_.size())) return;
    const ParamSpec& spec = zones_[index].spec;
    float v = std::clamp(value, spec.min, spec.max);
    // Each voice draws its own random sequence: the seed moves on by the voice, wrapping in
    // its range. The first voice keeps the seed as set, so a single voice sounds as before.
    if (index == seed_ && voice_ > 0) {
      float span = spec.max - spec.min + 1;
      v = spec.min + std::fmod(v - spec.min + static_cast<float>(voice_) * 1543.0f, span);
    }
    *zones_[index].zone = v;
  }

  void set_voice(int voice) override { voice_ = voice; }

  void set_connected(const std::vector<bool>& inputs) override {
    for (size_t n = 0; n < normals_.size(); ++n) {
      int to = normals_[n].first;
      use_[n] = to < static_cast<int>(inputs.size()) && !inputs[to];
    }
  }

  void process(const float* const* in, float* const* out) override {
    const float* const* reads = in;
    if (!normals_.empty()) {
      std::copy(in, in + inputs_.size(), inputs_.begin());
      for (size_t n = 0; n < normals_.size(); ++n) {
        if (use_[n]) inputs_[normals_[n].first] = in[normals_[n].second];
      }
      reads = inputs_.data();
    }
    // Faust reads inputs only; the generated signature is just not const-correct.
    dsp_.compute(kBlock, const_cast<FAUSTFLOAT**>(reads), const_cast<FAUSTFLOAT**>(out));
  }

 private:
  Dsp dsp_;
  std::vector<faust_detail::Zone> zones_;
  std::vector<std::pair<int, int>> normals_;  // (input, the input it reads when unplugged)
  std::vector<bool> use_;
  std::vector<const float*> inputs_;
  int seed_ = -1;
  int voice_ = 0;
};

// Builds the type from the Faust metadata; empty if the declared ports do not match the DSP
// or do not say what signal they carry.
template <class Dsp>
std::optional<ModuleType> describe_faust() {
  // On the heap: a module with a delay line holds megabytes, far more than the stack.
  auto probe = std::make_unique<Dsp>();
  faust_detail::MetaCollector meta;
  probe->metadata(&meta);
  faust_detail::ParamCollector params;
  probe->buildUserInterface(&params);

  ModuleType type;
  type.id = meta.name;
  type.label = meta.label.empty() ? meta.name : meta.label;
  type.kind = meta.kind;
  type.jargon = meta.jargon;
  type.family = meta.family;
  type.behavior = meta.behavior;
  type.columns = meta.columns.empty() ? 0 : std::atoi(meta.columns.c_str());
  // A mix point (a mixer): it sums the voices it receives and runs once, like the output.
  type.mixes_voices = meta.mixes_voices == "true";
  std::optional<std::vector<PortSpec>> inputs = faust_detail::parse_ports(meta.inputs);
  std::optional<std::vector<PortSpec>> outputs = faust_detail::parse_ports(meta.outputs);
  if (!inputs || !outputs) return std::nullopt;
  type.inputs = std::move(*inputs);
  type.outputs = std::move(*outputs);
  for (const faust_detail::Zone& z : params.zones) type.params.push_back(z.spec);
  std::optional<std::vector<std::pair<int, int>>> normals =
      faust_detail::parse_normals(meta.normals, type.inputs);
  if (!normals) return std::nullopt;
  type.create = []() -> std::unique_ptr<Module> { return std::make_unique<FaustModule<Dsp>>(); };

  if (static_cast<int>(type.inputs.size()) != probe->getNumInputs() ||
      static_cast<int>(type.outputs.size()) != probe->getNumOutputs() || type.id.empty()) {
    return std::nullopt;
  }
  return type;
}

}  // namespace piezo
