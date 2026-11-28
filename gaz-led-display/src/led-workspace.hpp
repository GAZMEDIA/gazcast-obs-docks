/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#pragma once

#include <functional>
#include <string>

namespace led {

class LedPanel;

/*
 * Puts the LED Wall box into OBS's main window, to the right of Preview and
 * Program, and switches between the three workspace modes:
 *   studio-led   Preview, Program and the LED Wall side by side
 *   led-only     only the LED Wall (OBS's Preview and Program are hidden)
 *   studio-only  OBS as usual (the LED Wall box is hidden; the output keeps running)
 * If OBS's layout can't be found, the box goes into a dock instead.
 */
void WorkspaceInstall(LedPanel *panel);
void WorkspaceRemove();
std::string Workspace();
bool SetWorkspace(const std::string &mode); /* false for an unknown mode */
void WorkspaceStudioModeChanged();          /* OBS just added or removed Program */

/* tells the panel page when the mode changes */
void SetWorkspaceListener(std::function<void(const std::string &)> listener);

} // namespace led
