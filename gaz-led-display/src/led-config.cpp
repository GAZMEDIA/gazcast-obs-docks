/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#include "led-config.hpp"

#include <obs-module.h>
#include <util/platform.h>
#include <util/util.hpp>

#include <plugin-support.h>

#include <QTimer>
#include <QUuid>

namespace led {

namespace {

obs_data_t *g_config = nullptr;
QTimer *g_saveTimer = nullptr;

std::string NewToken()
{
	/* two UUIDs without dashes: 64 hex characters */
	QString t = QUuid::createUuid().toString(QUuid::Id128) + QUuid::createUuid().toString(QUuid::Id128);
	return t.toStdString();
}

} // namespace

void ConfigLoad()
{
	if (g_config)
		obs_data_release(g_config);
	g_config = nullptr;

	BPtr<char> path = obs_module_config_path("config.json");
	if (path)
		g_config = obs_data_create_from_json_file_safe(path, "bak");
	if (!g_config)
		g_config = obs_data_create();

	obs_data_set_default_int(g_config, "port", 4466);
	obs_data_set_default_int(g_config, "width", 1920);
	obs_data_set_default_int(g_config, "height", 1080);
	obs_data_set_default_string(g_config, "workspace", "studio-led");

	if (!*obs_data_get_string(g_config, "token")) {
		obs_data_set_string(g_config, "token", NewToken().c_str());
		ConfigSave();
	}
}

void ConfigSave()
{
	if (!g_config)
		return;
	BPtr<char> dir = obs_module_config_path("");
	if (dir)
		os_mkdirs(dir);
	BPtr<char> path = obs_module_config_path("config.json");
	if (!path || !obs_data_save_json_safe(g_config, path, "tmp", "bak"))
		obs_log(LOG_WARNING, "could not save config.json");
}

void ConfigSaveSoon()
{
	if (!g_saveTimer) {
		g_saveTimer = new QTimer();
		g_saveTimer->setSingleShot(true);
		g_saveTimer->setInterval(700);
		QObject::connect(g_saveTimer, &QTimer::timeout, []() { ConfigSave(); });
	}
	g_saveTimer->start();
}

obs_data_t *Config()
{
	if (!g_config)
		ConfigLoad();
	return g_config;
}

int ConfigPort()
{
	long long port = obs_data_get_int(Config(), "port");
	return port > 0 && port < 65536 ? (int)port : 4466;
}

std::string ConfigToken()
{
	return obs_data_get_string(Config(), "token");
}

std::string ConfigWorkspace()
{
	return obs_data_get_string(Config(), "workspace");
}

void SetConfigWorkspace(const std::string &mode)
{
	obs_data_set_string(Config(), "workspace", mode.c_str());
	ConfigSaveSoon();
}

} // namespace led
