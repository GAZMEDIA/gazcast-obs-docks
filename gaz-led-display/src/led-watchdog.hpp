/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#pragma once

#include <string>

/*
 * Keeps the wall's browser layers alive. Each layer page says "still here"
 * every few seconds (GazHeartbeat). A layer that is on screen but has gone
 * quiet, or never loaded (a white wall), is reloaded.
 */
namespace led {

void WatchdogBeat(const std::string &layer);
void WatchdogStart();
void WatchdogStop();

} // namespace led
