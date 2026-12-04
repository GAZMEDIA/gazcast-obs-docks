/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License along
with this program. If not, see <https://www.gnu.org/licenses/>
*/

/*
 * GAZ LED Display for OBS: a three-zone LED wall with its own canvas.
 *
 *  - led-canvas     the LED canvas and its "LED Wall" scene (saved with the scene collection)
 *  - led-view       the LED Wall box beside Preview/Program, and the full-screen LED output
 *  - led-workspace  Studio + LED / LED only / Studio only
 *  - led-server     a local web server for the control panel and the wall's layers
 *  - led-api        what the panel can ask for (obs-websocket-style calls)
 *  - data/web       the control panel and the wall itself (HTML)
 */

#include <obs-module.h>
#include <obs-frontend-api.h>
#include <util/platform.h>
#include <util/util.hpp>

#include <plugin-support.h>

#include "led-api.hpp"
#include "led-canvas.hpp"
#include "led-config.hpp"
#include "led-server.hpp"
#include "led-view.hpp"
#include "led-watchdog.hpp"
#include "led-workspace.hpp"
#include "obs-browser/browser-panel.hpp"

#include <QDockWidget>
#include <QJsonObject>
#include <QLabel>
#include <QMainWindow>
#include <QPointer>
#include <QTimer>
#include <QUrl>
#include <QUrlQuery>
#include <QVBoxLayout>
#include <QWidget>

#include <cstring>

OBS_DECLARE_MODULE()
OBS_MODULE_USE_DEFAULT_LOCALE(PLUGIN_NAME, "en-US")

MODULE_EXPORT const char *obs_module_name(void)
{
	return "GAZ LED Display";
}

MODULE_EXPORT const char *obs_module_description(void)
{
	return "Three-zone LED wall with its own canvas, lyrics, templates, NDI and GazPresenter.";
}

namespace led {
void RegisterFeedSource();
void FeedRefreshPreview();
} // namespace led

namespace {

constexpr const char *kControlDockId = "gaz-led-controls";

QCef *g_cef = nullptr;
QPointer<QWidget> g_controlsContainer;
QPointer<QCefWidget> g_controlsBrowser;
QPointer<led::LedPanel> g_panel;
QPointer<QTimer> g_cefTimer;
bool g_controlsAdded = false;
bool g_loaded = false;
bool g_shuttingDown = false;

QString ControlsUrl()
{
	return QStringLiteral("http://127.0.0.1:%1/control.html?token=%2")
		.arg(led::ServerPort())
		.arg(QString::fromStdString(led::ConfigToken()));
}

/* ---------- the control panel dock (obs-browser) ---------- */

void AttachControlsBrowser()
{
	if (!g_cef || !g_controlsContainer || g_controlsBrowser || !led::ServerPort())
		return;
	QCefWidget *browser = g_cef->create_widget(g_controlsContainer, ControlsUrl().toStdString(), nullptr);
	if (!browser) {
		obs_log(LOG_ERROR, "obs-browser could not make the control panel");
		return;
	}
	browser->allowAllPopups(false);
	for (QLabel *l : g_controlsContainer->findChildren<QLabel *>())
		delete l;
	g_controlsContainer->layout()->addWidget(browser);
	g_controlsBrowser = browser;
}

void StartBrowserWhenReady()
{
	if (!g_cef)
		return;
	if (g_cef->init_browser()) {
		AttachControlsBrowser();
		return;
	}
	auto *timer = new QTimer();
	timer->setInterval(100);
	QObject::connect(timer, &QTimer::timeout, timer, [timer]() {
		if (g_shuttingDown || (g_cef && g_cef->initialized())) {
			timer->stop();
			timer->deleteLater();
			if (!g_shuttingDown)
				AttachControlsBrowser();
		}
	});
	g_cefTimer = timer;
	timer->start();
}

void CreateControlsDock()
{
	auto *container = new QWidget();
	container->setObjectName("gaz-led-controls-container");
	container->setMinimumSize(320, 200);
	container->setAttribute(Qt::WA_NativeWindow);
	auto *layout = new QVBoxLayout(container);
	layout->setContentsMargins(0, 0, 0, 0);
	auto *label = new QLabel(QString::fromUtf8(obs_module_text(g_cef ? "Led.Loading" : "Led.NoBrowser")),
				 container);
	label->setAlignment(Qt::AlignCenter);
	label->setWordWrap(true);
	label->setMargin(12);
	layout->addWidget(label);
	g_controlsContainer = container;

	/* added before OBS restores the window layout, so where you put it is remembered */
	g_controlsAdded = obs_frontend_add_dock_by_id(kControlDockId, obs_module_text("Led.Controls.Dock"), container);
	if (!g_controlsAdded) {
		delete container;
		g_controlsContainer = nullptr;
	}
}

void ShowControls()
{
	if (!g_controlsContainer)
		return;
	for (QWidget *w = g_controlsContainer; w; w = w->parentWidget()) {
		if (auto *dock = qobject_cast<QDockWidget *>(w)) {
			dock->show();
			dock->raise();
			return;
		}
	}
}

/* ---------- the LED Wall box beside Preview / Program ---------- */

void UpdatePanel()
{
	if (!g_panel)
		return;
	uint32_t w = 0, h = 0;
	led::CanvasSize(w, h);
	g_panel->SetCanvasLabel(w, h);
	g_panel->SetOutputOpen(led::ProjectorOpen());
}

void ToggleOutput()
{
	if (led::ProjectorOpen()) {
		led::CloseProjector();
	} else {
		obs_data_t *proj = obs_data_get_obj(led::Config(), "projector");
		const int monitor = proj && obs_data_has_user_value(proj, "monitor") ? (int)obs_data_get_int(proj, "monitor")
										      : -1;
		obs_data_release(proj);
		if (!led::OpenProjector(monitor))
			led::OpenProjector(-1);
	}
	UpdatePanel();
}

void CreatePanel()
{
	if (g_panel)
		return;
	led::LedPanel::Actions actions;
	actions.setWorkspace = [](const std::string &mode) { led::SetWorkspace(mode); };
	actions.toggleOutput = []() { ToggleOutput(); };
	actions.openControls = []() { ShowControls(); };
	g_panel = new led::LedPanel(actions);
	led::WorkspaceInstall(g_panel);
	UpdatePanel();

	/* keep the Output button right when the projector closes by itself (Esc) */
	auto *timer = new QTimer(g_panel);
	timer->setInterval(1000);
	QObject::connect(timer, &QTimer::timeout, []() {
		led::CanvasTick();
		UpdatePanel();
	});
	timer->start();
}

void RestoreProjector()
{
	obs_data_t *proj = obs_data_get_obj(led::Config(), "projector");
	if (!proj)
		return;
	const bool open = obs_data_get_bool(proj, "open");
	const int monitor = (int)obs_data_get_int(proj, "monitor");
	obs_data_release(proj);
	if (open && monitor >= 0)
		led::OpenProjector(monitor);
	UpdatePanel();
}

/* ---------- keep the wall's layers pointed at the running server ---------- */

/* The wall's browser layers load display.html from the local server. If the
 * saved port was taken when OBS started, the server moved to the next free
 * port and the saved layer URLs went stale (a white wall). Point every layer
 * at the port and token in use now. */
void RepairLayerUrls()
{
	const int port = led::ServerPort();
	if (!port)
		return;
	struct Ctx {
		int port;
		QString token;
		int fixed;
	} ctx{port, QString::fromStdString(led::ConfigToken()), 0};

	obs_enum_sources(
		[](void *param, obs_source_t *source) {
			auto *c = static_cast<Ctx *>(param);
			const char *id = obs_source_get_unversioned_id(source);
			if (!id || strcmp(id, "browser_source") != 0)
				return true;
			obs_data_t *settings = obs_source_get_settings(source);
			const QUrl url(QString::fromUtf8(obs_data_get_string(settings, "url")));
			const bool ours = (url.host() == "127.0.0.1" || url.host() == "localhost") &&
					  url.path() == "/display.html" && QUrlQuery(url).hasQueryItem("token");
			if (ours) {
				QUrlQuery q(url);
				const QString layer = q.queryItemValue("layer");
				QUrlQuery nq;
				if (!layer.isEmpty())
					nq.addQueryItem("layer", layer);
				nq.addQueryItem("token", c->token);
				QUrl fixed;
				fixed.setScheme("http");
				fixed.setHost("127.0.0.1");
				fixed.setPort(c->port);
				fixed.setPath("/display.html");
				fixed.setQuery(nq);
				const bool fixedFps = obs_data_get_bool(settings, "fps_custom");
				if (fixed != url || fixedFps) {
					obs_data_t *upd = obs_data_create();
					obs_data_set_string(upd, "url", fixed.toString(QUrl::FullyEncoded).toUtf8().constData());
					/* earlier versions fixed the layers at 30 fps: follow OBS's frame rate instead */
					obs_data_set_bool(upd, "fps_custom", false);
					obs_source_update(source, upd);
					obs_data_release(upd);
					c->fixed++;
				}
			}
			obs_data_release(settings);
			return true;
		},
		&ctx);
	if (ctx.fixed)
		obs_log(LOG_INFO, "pointed %d LED layer(s) at http://127.0.0.1:%d", ctx.fixed, port);
}

/* ---------- the wall's two layers, made here so the output is never empty ---------- */

/* The LED Wall scene starts empty. Until now its two browser layers were
 * added by the control panel; if the panel never connected, or the scene
 * already existed, the LED output stayed blank. Make them here. */
void EnsureLayers()
{
	const int port = led::ServerPort();
	obs_scene_t *scene = led::Scene();
	if (!port || !scene)
		return;
	uint32_t w = 1920, h = 1080;
	led::CanvasSize(w, h);
	const QString token = QString::fromStdString(led::ConfigToken());
	const struct {
		const char *name;
		const char *layer;
	} layers[2] = {{"LED Zones · Background", "bg"}, {"LED Zones · Frames", "fg"}};

	for (const auto &l : layers) {
		if (obs_scene_find_source(scene, l.name))
			continue;
		const QString url = QStringLiteral("http://127.0.0.1:%1/display.html?layer=%2&token=%3")
					    .arg(port)
					    .arg(QString::fromUtf8(l.layer))
					    .arg(QString::fromUtf8(QUrl::toPercentEncoding(token)));
		obs_data_t *settings = obs_data_create();
		obs_data_set_bool(settings, "is_local_file", false);
		obs_data_set_string(settings, "url", url.toUtf8().constData());
		obs_data_set_int(settings, "width", w);
		obs_data_set_int(settings, "height", h);
		/* follow OBS's own frame rate: a fixed 30 made videos on the wall stutter next to Program */
		obs_data_set_bool(settings, "fps_custom", false);
		obs_data_set_bool(settings, "reroute_audio", false);
		obs_data_set_bool(settings, "shutdown", false);
		obs_data_set_bool(settings, "restart_when_active", false);
		obs_data_set_string(settings, "css", "");

		obs_source_t *source = obs_get_source_by_name(l.name); /* from an earlier install */
		if (source)
			obs_source_update(source, settings);
		else
			source = obs_source_create("browser_source", l.name, settings, nullptr);
		obs_data_release(settings);
		if (!source)
			continue;
		obs_sceneitem_t *item = obs_scene_add(scene, source);
		if (item)
			obs_sceneitem_set_locked(item, true);
		obs_source_release(source);
		obs_log(LOG_INFO, "added the '%s' layer to the LED wall", l.name);
	}
}

/* ---------- start and stop ---------- */

void Shutdown()
{
	if (g_shuttingDown)
		return;
	g_shuttingDown = true;

	/* remember whether the LED output was open, for next time */
	obs_data_t *proj = obs_data_get_obj(led::Config(), "projector");
	if (proj) {
		obs_data_set_bool(proj, "open", led::ProjectorOpen());
		obs_data_release(proj);
	}
	led::ConfigSave();

	led::WatchdogStop();
	led::CloseProjector();
	led::ApiDisconnectSignals();
	led::WorkspaceRemove();
	led::ServerStop();

	if (g_cefTimer) {
		g_cefTimer->stop();
		delete g_cefTimer;
	}
	if (g_controlsBrowser)
		g_controlsBrowser->closeBrowser();
	if (g_controlsAdded) {
		obs_frontend_remove_dock(kControlDockId);
		g_controlsAdded = false;
	}
	delete g_cef;
	g_cef = nullptr;

	led::CanvasDetach();
}

void OnFrontendEvent(enum obs_frontend_event event, void *)
{
	switch (event) {
	case OBS_FRONTEND_EVENT_FINISHED_LOADING:
		g_loaded = true;
		led::CanvasAttach();
		RepairLayerUrls();
		EnsureLayers();
		CreatePanel();
		led::ApiConnectSignals();
		led::FeedRefreshPreview();
		RestoreProjector();
		led::WatchdogStart();
		break;
	case OBS_FRONTEND_EVENT_SCENE_COLLECTION_CLEANUP:
		/* OBS is about to free every scene and canvas */
		led::CanvasDetach();
		break;
	case OBS_FRONTEND_EVENT_SCENE_COLLECTION_CHANGED:
		if (g_loaded) {
			led::CanvasAttach();
			RepairLayerUrls();
			EnsureLayers();
			led::ServerBroadcast("GazCanvasChanged", QJsonObject());
			UpdatePanel();
		}
		break;
	case OBS_FRONTEND_EVENT_STUDIO_MODE_ENABLED:
	case OBS_FRONTEND_EVENT_STUDIO_MODE_DISABLED:
		led::FeedRefreshPreview();
		led::WorkspaceStudioModeChanged();
		break;
	case OBS_FRONTEND_EVENT_PREVIEW_SCENE_CHANGED:
		led::FeedRefreshPreview();
		break;
	case OBS_FRONTEND_EVENT_EXIT:
		Shutdown();
		break;
	default:
		break;
	}
}

} // namespace

bool obs_module_load(void)
{
	led::RegisterFeedSource();
	obs_log(LOG_INFO, "GAZ LED Display loaded (version %s)", PLUGIN_VERSION);
	return true;
}

void obs_module_post_load(void)
{
	led::ConfigLoad();

	BPtr<char> web = obs_module_file("web");
	BPtr<char> webAbs = web ? os_get_abs_path_ptr(web) : nullptr;
	const QString webRoot = QString::fromUtf8(webAbs ? webAbs.Get() : (web ? web.Get() : ""));
	led::ServerStart(led::ConfigPort(), QString::fromStdString(led::ConfigToken()), webRoot,
			 [](const QString &type, const QJsonObject &data) { return led::ApiCall(type, data); });

	led::SetWorkspaceListener([](const std::string &mode) {
		led::ServerBroadcast("GazWorkspaceChanged", QJsonObject{{"mode", QString::fromStdString(mode)}});
	});

	g_cef = obs_browser_init_panel();
	if (!g_cef)
		obs_log(LOG_WARNING, "obs-browser panels unavailable; the control panel shows a notice");
	CreateControlsDock();
	StartBrowserWhenReady();

	obs_frontend_add_tools_menu_item(obs_module_text("Led.Menu.Output"), [](void *) { ToggleOutput(); }, nullptr);
	obs_frontend_add_tools_menu_item(
		obs_module_text("Led.Menu.StudioLed"), [](void *) { led::SetWorkspace("studio-led"); }, nullptr);
	obs_frontend_add_tools_menu_item(
		obs_module_text("Led.Menu.LedOnly"), [](void *) { led::SetWorkspace("led-only"); }, nullptr);
	obs_frontend_add_tools_menu_item(
		obs_module_text("Led.Menu.StudioOnly"), [](void *) { led::SetWorkspace("studio-only"); }, nullptr);

	obs_frontend_add_event_callback(OnFrontendEvent, nullptr);
}

void obs_module_unload(void)
{
	if (!g_shuttingDown)
		obs_frontend_remove_event_callback(OnFrontendEvent, nullptr);
	obs_log(LOG_INFO, "GAZ LED Display unloaded");
}
