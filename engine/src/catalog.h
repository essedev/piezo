// The module types the engine knows, and their description as JSON for hosts and the LLM.
#pragma once

#include <string>
#include <vector>

#include "module.h"

namespace piezo {

// Null if a Faust module declares ports that do not match its DSP.
const std::vector<ModuleType>* catalog();

std::string catalog_json(const std::vector<ModuleType>& types);

}  // namespace piezo
