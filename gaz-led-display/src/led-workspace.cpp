/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#include "led-workspace.hpp"
#include "led-config.hpp"
#include "led-view.hpp"

#include <obs-frontend-api.h>
#include <obs-module.h>
#include <plugin-support.h>

#include <QBoxLayout>
#include <QMainWindow>
#include <QPointer>
#include <QTimer>
#include <QWidget>

#include <vector>

namespace led {

namespace {

QPointer<LedPanel> g_panel;
QPointer<QBoxLayout> g_layout;        /* OBS's "previewLayout" */
bool g_inDock = false;                /* fell back to a dock */
std::vector<QPointer<QWidget>> g_hidden; /* OBS widgets we hid for "LED only" */
std::string g_mode = "studio-led";
std::function<void(const std::string &)> g_listener;

constexpr const char *kDockId = "gaz-led-wall";

bool KnownMode(const std::string &m)
{
	return m == "studio-led" || m == "led-only" || m == "studio-only";
}

void RestoreHidden()
{
	for (auto &w : g_hidden)
		if (w)
			w->setVisible(true);
	g_hidden.clear();
}

void Apply()
{
	if (!g_panel)
		return;

	g_panel->SetWorkspace(g_mode);

	if (g_inDock) {
		/* the dock can't hide OBS's own preview; only show or hide ourselves */
		g_panel->setVisible(g_mode != "studio-only");
		return;
	}
	if (!g_layout)
		return;

	/* keep the LED Wall last, to the right of Program */
	g_layout->removeWidget(g_panel);
	g_layout->addWidget(g_panel, 1);

	RestoreHidden();
	if (g_mode == "led-only") {
		for (int i = 0; i < g_layout->count(); i++) {
			QWidget *w = g_layout->itemAt(i)->widget();
			if (w && w != g_panel && w->isVisible()) {
				w->setVisible(false);
				g_hidden.emplace_back(w);
			}
		}
	}
	g_panel->setVisible(g_mode != "studio-only");
}

} // namespace

void WorkspaceInstall(LedPanel *panel)
{
	g_panel = panel;
	std::string saved = ConfigWorkspace();
	if (KnownMode(saved))
		g_mode = saved;

	auto *main = static_cast<QMainWindow *>(obs_frontend_get_main_window());
	QBoxLayout *layout = main ? main->findChild<QBoxLayout *>(QStringLiteral("previewLayout")) : nullptr;
	if (layout) {
		g_layout = layout;
		layout->addWidget(panel, 1);
		obs_log(LOG_INFO, "LED Wall placed beside Preview and Program");
	} else {
		/* a future OBS may rename its layout: the LED Wall still works as a dock */
		g_inDock = obs_frontend_add_dock_by_id(kDockId, obs_module_text("Led.Title"), panel);
		obs_log(LOG_WARNING, "OBS preview layout not found; LED Wall is a dock instead");
	}
	Apply();
}

void WorkspaceRemove()
{
	RestoreHidden();
	if (g_inDock) {
		obs_frontend_remove_dock(kDockId);
		g_inDock = false;
	} else if (g_layout && g_panel) {
		g_layout->removeWidget(g_panel);
		delete g_panel;
	}
	g_panel = nullptr;
	g_layout = nullptr;
}

std::string Workspace()
{
	return g_mode;
}

bool SetWorkspace(const std::string &mode)
{
	if (!KnownMode(mode))
		return false;
	g_mode = mode;
	SetConfigWorkspace(mode);
	Apply();
	if (g_listener)
		g_listener(mode);
	return true;
}

void WorkspaceStudioModeChanged()
{
	/* OBS adds or removes its Program widgets first; tidy up just after */
	QTimer::singleShot(0, []() {
		/* drop pointers to widgets OBS just deleted */
		std::vector<QPointer<QWidget>> alive;
		for (auto &w : g_hidden)
			if (w)
				alive.push_back(w);
		g_hidden.swap(alive);
		Apply();
	});
}

void SetWorkspaceListener(std::function<void(const std::string &)> listener)
{
	g_listener = std::move(listener);
}

} // namespace led
