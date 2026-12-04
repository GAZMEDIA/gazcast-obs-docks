/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#include "led-canvas.hpp"
#include "led-config.hpp"

#include <obs-frontend-api.h>
#include <plugin-support.h>

#include <util/platform.h>

#include <atomic>
#include <mutex>

namespace led {

namespace {

obs_canvas_t *g_canvas = nullptr; /* strong reference while attached */
obs_scene_t *g_scene = nullptr;   /* strong reference while attached */
std::mutex g_renderMutex;         /* guards g_canvas and g_scene for the render thread */
std::atomic<uint32_t> g_cfgW{1920}, g_cfgH{1080};
obs_source_t *g_pinned = nullptr; /* the scene we keep showing while the canvas has no video */
uint64_t g_lastRetry = 0;

obs_video_info VideoInfoFor(uint32_t width, uint32_t height)
{
	obs_video_info ovi = {};
	obs_get_video_info(&ovi); /* same fps, colour format and scaler as the main canvas */
	ovi.base_width = width;
	ovi.base_height = height;
	ovi.output_width = width;
	ovi.output_height = height;
	return ovi;
}

void ConfigSize(uint32_t &width, uint32_t &height)
{
	long long w = obs_data_get_int(Config(), "width");
	long long h = obs_data_get_int(Config(), "height");
	width = (uint32_t)(w >= 16 && w <= 16384 ? w : 1920);
	height = (uint32_t)(h >= 16 && h <= 16384 ? h : 1080);
}

obs_canvas_t *FindFrontendCanvas()
{
	obs_frontend_canvas_list list = {};
	obs_frontend_get_canvases(&list);
	obs_canvas_t *found = nullptr;
	for (size_t i = 0; i < list.canvases.num; i++) {
		obs_canvas_t *c = list.canvases.array[i];
		const char *name = obs_canvas_get_name(c);
		if (!found && name && strcmp(name, kCanvasName) == 0)
			found = obs_canvas_get_ref(c);
	}
	obs_frontend_canvas_list_free(&list);
	return found;
}

/* while the canvas has no video, nothing marks the wall's sources as on
 * screen, so videos and browser layers would sit still: do it ourselves */
void Unpin()
{
	if (!g_pinned)
		return;
	obs_source_dec_showing(g_pinned);
	obs_source_dec_active(g_pinned);
	obs_source_release(g_pinned);
	g_pinned = nullptr;
}

void Pin()
{
	if (g_pinned || !g_scene)
		return;
	g_pinned = obs_source_get_ref(obs_scene_get_source(g_scene));
	if (!g_pinned)
		return;
	obs_source_inc_active(g_pinned);
	obs_source_inc_showing(g_pinned);
	obs_log(LOG_WARNING, "LED canvas has no video yet (an output was running); drawing the wall scene directly");
}

void SetScene(obs_scene_t *scene)
{
	if (scene == g_scene)
		return;
	Unpin();
	obs_scene_t *old;
	{
		std::lock_guard<std::mutex> lock(g_renderMutex);
		old = g_scene;
		g_scene = scene ? obs_scene_get_ref(scene) : nullptr;
	}
	if (old)
		obs_scene_release(old);
	if (g_canvas)
		obs_canvas_set_channel(g_canvas, 0, g_scene ? obs_scene_get_source(g_scene) : nullptr);
}

} // namespace

void CanvasAttach()
{
	CanvasDetach();

	uint32_t width, height;
	ConfigSize(width, height);
	g_cfgW = width;
	g_cfgH = height;

	obs_canvas_t *canvas = FindFrontendCanvas();
	if (!canvas) {
		obs_video_info ovi = VideoInfoFor(width, height);
		/* ACTIVATE: sources on the wall play. SCENE_REF: the canvas keeps its scenes.
		 * No MIX_AUDIO: the wall is silent, so nothing is heard twice. */
		canvas = obs_frontend_add_canvas(kCanvasName, &ovi, ACTIVATE | SCENE_REF);
		if (!canvas) {
			obs_log(LOG_ERROR, "could not create the LED canvas");
			return;
		}
		obs_log(LOG_INFO, "created the LED canvas (%ux%u)", width, height);
	} else if (!obs_canvas_has_video(canvas)) {
		/* a canvas loaded with the scene collection has no video mix yet */
		obs_video_info ovi = VideoInfoFor(width, height);
		if (!obs_canvas_reset_video(canvas, &ovi))
			obs_log(LOG_WARNING, "could not start the LED canvas video");
	}

	{
		std::lock_guard<std::mutex> lock(g_renderMutex);
		g_canvas = canvas;
	}

	/* the scene on the wall: the one the panel last used, else "LED Wall" */
	std::string name = obs_data_get_string(Config(), "scene");
	if (name.empty())
		name = kDefaultSceneName;
	CanvasScene(name.c_str(), true);
}

void CanvasDetach()
{
	Unpin();
	std::lock_guard<std::mutex> lock(g_renderMutex);
	if (g_scene) {
		obs_scene_release(g_scene);
		g_scene = nullptr;
	}
	if (g_canvas) {
		obs_canvas_release(g_canvas);
		g_canvas = nullptr;
	}
}

obs_canvas_t *Canvas()
{
	return g_canvas;
}

obs_scene_t *Scene()
{
	return g_scene;
}

std::string SceneName()
{
	return g_scene ? obs_source_get_name(obs_scene_get_source(g_scene)) : kDefaultSceneName;
}

obs_scene_t *CanvasScene(const char *name, bool create)
{
	if (!g_canvas || !name || !*name)
		return nullptr;

	obs_scene_t *scene = obs_canvas_get_scene_by_name(g_canvas, name); /* new reference */
	if (!scene && create) {
		scene = obs_canvas_scene_create(g_canvas, name); /* new reference */
		obs_log(LOG_INFO, "created LED scene '%s'", name);
	}
	if (!scene)
		return nullptr;

	if (create) {
		SetScene(scene);
		obs_data_set_string(Config(), "scene", name);
		ConfigSaveSoon();
	}
	obs_scene_release(scene);
	/* still alive: the canvas holds scene references (SCENE_REF) */
	return scene;
}

obs_canvas_t *CanvasRefForRender()
{
	std::lock_guard<std::mutex> lock(g_renderMutex);
	return g_canvas ? obs_canvas_get_ref(g_canvas) : nullptr;
}

obs_source_t *SceneSourceRefForRender(uint32_t &width, uint32_t &height)
{
	width = g_cfgW;
	height = g_cfgH;
	std::lock_guard<std::mutex> lock(g_renderMutex);
	return g_scene ? obs_source_get_ref(obs_scene_get_source(g_scene)) : nullptr;
}

void CanvasTick()
{
	if (!g_canvas)
		return;
	if (obs_canvas_has_video(g_canvas)) {
		Unpin();
		return;
	}
	Pin();
	const uint64_t now = os_gettime_ns();
	if (now - g_lastRetry < 5000000000ULL)
		return;
	g_lastRetry = now;
	uint32_t width = g_cfgW, height = g_cfgH;
	obs_video_info ovi = VideoInfoFor(width, height);
	if (obs_canvas_reset_video(g_canvas, &ovi)) {
		obs_log(LOG_INFO, "LED canvas video started (%ux%u)", width, height);
		Unpin();
	}
}

bool CanvasSize(uint32_t &width, uint32_t &height)
{
	obs_video_info ovi = {};
	if (g_canvas && obs_canvas_get_video_info(g_canvas, &ovi)) {
		width = ovi.base_width;
		height = ovi.base_height;
		return true;
	}
	ConfigSize(width, height);
	return false;
}

bool SetCanvasSize(uint32_t width, uint32_t height)
{
	if (width < 16 || height < 16 || width > 16384 || height > 16384)
		return false;
	if (!g_canvas)
		return false;
	obs_video_info ovi = VideoInfoFor(width, height);
	/* libobs refuses while any output (stream, recording, virtual camera) runs */
	if (!obs_canvas_reset_video(g_canvas, &ovi))
		return false;
	g_cfgW = width;
	g_cfgH = height;
	obs_data_set_int(Config(), "width", width);
	obs_data_set_int(Config(), "height", height);
	ConfigSave();
	return true;
}

} // namespace led
