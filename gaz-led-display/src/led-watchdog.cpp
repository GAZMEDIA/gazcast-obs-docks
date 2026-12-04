/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#include "led-watchdog.hpp"

#include <obs-module.h>
#include <util/platform.h>
#include <plugin-support.h>

#include <QPointer>
#include <QTimer>
#include <QUrl>
#include <QUrlQuery>

#include <algorithm>
#include <cstring>
#include <unordered_map>
#include <vector>

namespace led {

namespace {

constexpr uint64_t kSec = 1000000000ULL;
constexpr uint64_t kQuiet = 30 * kSec;   /* no word from a layer on screen for this long: reload it */
constexpr uint64_t kBetween = 90 * kSec; /* at most one reload of a layer this often */

struct LayerState {
	uint64_t lastBeat = 0;    /* when the page last said it was alive */
	uint64_t showingSince = 0; /* when we first saw it on screen without a beat */
	uint64_t lastReload = 0;
};

std::unordered_map<std::string, LayerState> g_layers;
QPointer<QTimer> g_timer;

/* our layer pages: http://127.0.0.1:<port>/display.html?layer=…&token=… */
bool LayerOf(obs_source_t *source, std::string &layer)
{
	const char *id = obs_source_get_unversioned_id(source);
	if (!id || strcmp(id, "browser_source") != 0)
		return false;
	obs_data_t *settings = obs_source_get_settings(source);
	const QUrl url(QString::fromUtf8(obs_data_get_string(settings, "url")));
	obs_data_release(settings);
	if ((url.host() != "127.0.0.1" && url.host() != "localhost") || url.path() != "/display.html")
		return false;
	QUrlQuery q(url);
	if (!q.hasQueryItem("token"))
		return false;
	layer = q.queryItemValue("layer").toStdString();
	if (layer.empty())
		layer = "all";
	return true;
}

void Reload(obs_source_t *source)
{
	obs_properties_t *props = obs_source_properties(source);
	if (!props)
		return;
	obs_property_t *p = obs_properties_get(props, "refreshnocache");
	if (p)
		obs_property_button_clicked(p, source);
	obs_properties_destroy(props);
}

void Check()
{
	const uint64_t now = os_gettime_ns();
	std::vector<std::pair<obs_source_t *, std::string>> stuck;

	auto visit = [&](obs_source_t *source) {
		std::string layer;
		if (!LayerOf(source, layer))
			return;
		LayerState &s = g_layers[layer];
		if (!obs_source_showing(source)) {
			s.showingSince = 0;
			return;
		}
		if (!s.showingSince)
			s.showingSince = now;
		const uint64_t heard = std::max(s.lastBeat, s.showingSince);
		if (now - heard > kQuiet && now - s.lastReload > kBetween)
			stuck.emplace_back(obs_source_get_ref(source), layer);
	};
	obs_enum_sources(
		[](void *param, obs_source_t *source) {
			(*static_cast<decltype(visit) *>(param))(source);
			return true;
		},
		&visit);

	for (auto &[source, layer] : stuck) {
		if (!source)
			continue;
		obs_log(LOG_WARNING, "LED layer '%s' stopped answering; reloading it", layer.c_str());
		g_layers[layer].lastReload = now;
		g_layers[layer].showingSince = now; /* give it time to load again */
		Reload(source);
		obs_source_release(source);
	}
}

} // namespace

void WatchdogBeat(const std::string &layer)
{
	g_layers[layer.empty() ? "all" : layer].lastBeat = os_gettime_ns();
}

void WatchdogStart()
{
	if (g_timer)
		return;
	auto *t = new QTimer();
	t->setInterval(10000);
	QObject::connect(t, &QTimer::timeout, t, []() { Check(); });
	t->start();
	g_timer = t;
}

void WatchdogStop()
{
	if (g_timer) {
		g_timer->stop();
		delete g_timer;
	}
	g_layers.clear();
}

} // namespace led
