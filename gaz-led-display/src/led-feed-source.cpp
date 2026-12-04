/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

/*
 * "Live Program / Preview feed" for an LED zone: a small source that draws
 * what OBS shows in Program (the finished picture, transitions included) or
 * the scene waiting in Studio Mode Preview. It sits in the LED canvas like
 * any other source, so the zone follows every cut with nothing to update.
 */

#include <obs-module.h>
#include <obs-frontend-api.h>

#include <mutex>
#include <string>

namespace led {

namespace {

std::mutex g_previewMutex;
obs_weak_source_t *g_previewScene = nullptr; /* Studio Mode preview, or null */

struct Feed {
	obs_source_t *self;
	bool preview;
};

const char *FeedName(void *)
{
	return "GAZ LED feed";
}

void *FeedCreate(obs_data_t *settings, obs_source_t *source)
{
	auto *f = new Feed{source, strcmp(obs_data_get_string(settings, "feed"), "preview") == 0};
	return f;
}

void FeedDestroy(void *data)
{
	delete static_cast<Feed *>(data);
}

void FeedUpdate(void *data, obs_data_t *settings)
{
	static_cast<Feed *>(data)->preview = strcmp(obs_data_get_string(settings, "feed"), "preview") == 0;
}

uint32_t FeedWidth(void *)
{
	obs_video_info ovi = {};
	return obs_get_video_info(&ovi) ? ovi.base_width : 0;
}

uint32_t FeedHeight(void *)
{
	obs_video_info ovi = {};
	return obs_get_video_info(&ovi) ? ovi.base_height : 0;
}

void FeedRender(void *data, gs_effect_t *)
{
	auto *f = static_cast<Feed *>(data);
	if (f->preview) {
		obs_source_t *scene = nullptr;
		{
			std::lock_guard<std::mutex> lock(g_previewMutex);
			if (g_previewScene)
				scene = obs_weak_source_get_source(g_previewScene);
		}
		if (scene) {
			obs_source_video_render(scene);
			obs_source_release(scene);
			return;
		}
		/* Studio Mode is off: Preview and Program are the same picture */
	}
	obs_render_main_texture_src_color_only();
}

} // namespace

void FeedSetPreviewScene(obs_source_t *scene)
{
	std::lock_guard<std::mutex> lock(g_previewMutex);
	obs_weak_source_release(g_previewScene);
	g_previewScene = scene ? obs_source_get_weak_source(scene) : nullptr;
}

/* Called from the frontend event callback (UI thread). */
void FeedRefreshPreview()
{
	if (obs_frontend_preview_program_mode_active()) {
		obs_source_t *scene = obs_frontend_get_current_preview_scene();
		FeedSetPreviewScene(scene);
		obs_source_release(scene);
	} else {
		FeedSetPreviewScene(nullptr);
	}
}

void RegisterFeedSource()
{
	obs_source_info info = {};
	info.id = "gaz_led_feed";
	info.type = OBS_SOURCE_TYPE_INPUT;
	/* hidden from Add Source: the panel makes the two it needs */
	info.output_flags = OBS_SOURCE_VIDEO | OBS_SOURCE_CUSTOM_DRAW | OBS_SOURCE_DO_NOT_DUPLICATE |
			    OBS_SOURCE_CAP_DISABLED;
	info.get_name = FeedName;
	info.create = FeedCreate;
	info.destroy = FeedDestroy;
	info.update = FeedUpdate;
	info.get_width = FeedWidth;
	info.get_height = FeedHeight;
	info.video_render = FeedRender;
	obs_register_source(&info);
}

} // namespace led
