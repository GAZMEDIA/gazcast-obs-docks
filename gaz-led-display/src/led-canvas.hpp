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
 * The LED wall's own canvas (like Aitum Vertical): its own size, its own
 * scene, its own video mix. OBS saves it with the scene collection, so it
 * comes back by itself; we only give it its video size again after loading.
 */
namespace led {

constexpr const char *kCanvasName = "GAZ LED Display";
constexpr const char *kDefaultSceneName = "LED Wall";

/* Find (or make) the canvas and its scene. Call on FINISHED_LOADING and
 * SCENE_COLLECTION_CHANGED. */
void CanvasAttach();
/* Let go of everything before OBS frees the scene collection. */
void CanvasDetach();

/* Borrowed pointers, UI thread only. nullptr when there is no canvas. */
obs_canvas_t *Canvas();
obs_scene_t *Scene();
std::string SceneName();

/* A scene in the LED canvas by name; creates it and makes it the one on the
 * wall when create is true. Borrowed pointer. */
obs_scene_t *CanvasScene(const char *name, bool create);

/* A new reference for the render thread (release with obs_canvas_release). */
obs_canvas_t *CanvasRefForRender();

/* The wall's scene, for the render thread, when the canvas has no video of
 * its own (libobs would not start it because an output was already running).
 * The LED Wall box and the LED output then draw the scene directly, so the
 * wall is never blank. New reference, or nullptr; release with obs_source_release. */
obs_source_t *SceneSourceRefForRender(uint32_t &width, uint32_t &height);

/* Once a second, UI thread: try again to start the canvas video if it is missing. */
void CanvasTick();

bool CanvasSize(uint32_t &width, uint32_t &height);
bool SetCanvasSize(uint32_t width, uint32_t height);

} // namespace led
