/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#pragma once

#include <obs.h>

#include <string>

/*
 * <OBS config>/plugin_config/gaz-led-display/config.json
 *
 *   port        the local server's port (4466)
 *   token       a random key the panel and the wall layers use
 *   width/height  the LED canvas size (1920 x 1080)
 *   workspace   studio-led | led-only | studio-only
 *   projector   { monitor, open } the LED output last used
 *   data        { slot: value } what the panel saves (its settings, LED scenes)
 *
 * UI thread only.
 */
namespace led {

void ConfigLoad();
void ConfigSave();
void ConfigSaveSoon(); /* coalesces bursts of changes into one write */

obs_data_t *Config(); /* borrowed */

int ConfigPort();
std::string ConfigToken();
std::string ConfigWorkspace();
void SetConfigWorkspace(const std::string &mode);

} // namespace led
