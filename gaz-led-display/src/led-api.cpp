/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#include "led-api.hpp"
#include "led-canvas.hpp"
#include "led-config.hpp"
#include "led-server.hpp"
#include "led-view.hpp"
#include "led-watchdog.hpp"
#include "led-workspace.hpp"

#include <obs-frontend-api.h>
#include <obs-module.h>
#include <obs.hpp>
#include <util/util.hpp>
#include <plugin-support.h>

#include <QCoreApplication>
#include <QFile>
#include <QGuiApplication>
#include <QJsonArray>
#include <QJsonDocument>
#include <QMetaObject>
#include <QPointer>
#include <QRegularExpression>
#include <QSaveFile>
#include <QScreen>
#include <QTimer>

#include <algorithm>
#include <functional>
#include <unordered_map>

namespace led {

namespace {

using Handler = std::function<QJsonObject(const QJsonObject &)>;

[[noreturn]] void Fail(const QString &message)
{
	throw CallError{message};
}

QString S(const QJsonObject &d, const char *key)
{
	return d.value(QLatin1String(key)).toString();
}

std::string U(const QString &s)
{
	return s.toUtf8().toStdString();
}

QString Q(const char *s)
{
	return QString::fromUtf8(s ? s : "");
}

/* ---------- JSON <-> obs_data ---------- */

obs_data_t *ToData(const QJsonObject &obj)
{
	const QByteArray json = QJsonDocument(obj).toJson(QJsonDocument::Compact);
	obs_data_t *d = obs_data_create_from_json(json.constData());
	return d ? d : obs_data_create();
}

QJsonObject FromData(obs_data_t *d)
{
	if (!d)
		return {};
	const char *json = obs_data_get_json(d);
	return QJsonDocument::fromJson(QByteArray(json ? json : "{}")).object();
}

/* ---------- finding things ---------- */

/* a scene: the LED canvas first, then OBS's scenes. Borrowed pointer. */
obs_scene_t *FindScene(const QString &name)
{
	obs_scene_t *scene = CanvasScene(U(name).c_str(), false);
	if (scene)
		return scene;
	OBSSourceAutoRelease src = obs_get_source_by_name(U(name).c_str());
	scene = obs_scene_from_source(src);
	if (!scene)
		Fail("No scene called \"" + name + "\"");
	return scene; /* OBS's scene list keeps it alive */
}

/* a source by name, the LED canvas's scenes included. New reference. */
obs_source_t *FindSource(const QString &name)
{
	obs_canvas_t *canvas = Canvas();
	if (canvas) {
		obs_source_t *s = obs_canvas_get_source_by_name(canvas, U(name).c_str());
		if (s)
			return s;
	}
	obs_source_t *s = obs_get_source_by_name(U(name).c_str());
	if (!s)
		Fail("No source called \"" + name + "\"");
	return s;
}

obs_sceneitem_t *FindItem(const QJsonObject &d, obs_scene_t **sceneOut = nullptr)
{
	obs_scene_t *scene = FindScene(S(d, "sceneName"));
	obs_sceneitem_t *item = obs_scene_find_sceneitem_by_id(scene, (int64_t)d.value("sceneItemId").toDouble(-1));
	if (!item)
		Fail("No such scene item");
	if (sceneOut)
		*sceneOut = scene;
	return item;
}

int ItemIndex(obs_scene_t *scene, obs_sceneitem_t *target)
{
	struct Find {
		obs_sceneitem_t *target;
		int index;
		int at;
	} f{target, -1, 0};
	obs_scene_enum_items(
		scene,
		[](obs_scene_t *, obs_sceneitem_t *item, void *p) {
			auto *f = static_cast<Find *>(p);
			if (item == f->target)
				f->index = f->at;
			f->at++;
			return true;
		},
		&f);
	return f.index;
}

/* ---------- transforms (obs-websocket field names) ---------- */

const char *kBounds[] = {"OBS_BOUNDS_NONE",         "OBS_BOUNDS_STRETCH",         "OBS_BOUNDS_SCALE_INNER",
			 "OBS_BOUNDS_SCALE_OUTER",  "OBS_BOUNDS_SCALE_TO_WIDTH",  "OBS_BOUNDS_SCALE_TO_HEIGHT",
			 "OBS_BOUNDS_MAX_ONLY"};

QJsonObject Transform(obs_sceneitem_t *item)
{
	obs_transform_info info = {};
	obs_sceneitem_get_info2(item, &info);
	obs_sceneitem_crop crop = {};
	obs_sceneitem_get_crop(item, &crop);
	obs_source_t *src = obs_sceneitem_get_source(item);
	const double sw = src ? obs_source_get_width(src) : 0;
	const double sh = src ? obs_source_get_height(src) : 0;
	return QJsonObject{{"positionX", info.pos.x},
			   {"positionY", info.pos.y},
			   {"rotation", info.rot},
			   {"scaleX", info.scale.x},
			   {"scaleY", info.scale.y},
			   {"alignment", (int)info.alignment},
			   {"boundsType", kBounds[std::min((int)info.bounds_type, 6)]},
			   {"boundsAlignment", (int)info.bounds_alignment},
			   {"boundsWidth", info.bounds.x},
			   {"boundsHeight", info.bounds.y},
			   {"cropLeft", crop.left},
			   {"cropRight", crop.right},
			   {"cropTop", crop.top},
			   {"cropBottom", crop.bottom},
			   {"cropToBounds", info.crop_to_bounds},
			   {"sourceWidth", sw},
			   {"sourceHeight", sh},
			   {"width", sw * info.scale.x},
			   {"height", sh * info.scale.y}};
}

void SetTransform(obs_sceneitem_t *item, const QJsonObject &t)
{
	obs_transform_info info = {};
	obs_sceneitem_get_info2(item, &info);
	auto num = [&t](const char *k, float &v) {
		if (t.contains(QLatin1String(k)))
			v = (float)t.value(QLatin1String(k)).toDouble();
	};
	num("positionX", info.pos.x);
	num("positionY", info.pos.y);
	num("rotation", info.rot);
	num("scaleX", info.scale.x);
	num("scaleY", info.scale.y);
	num("boundsWidth", info.bounds.x);
	num("boundsHeight", info.bounds.y);
	if (t.contains("alignment"))
		info.alignment = (uint32_t)t.value("alignment").toInt();
	if (t.contains("boundsAlignment"))
		info.bounds_alignment = (uint32_t)t.value("boundsAlignment").toInt();
	if (t.contains("cropToBounds"))
		info.crop_to_bounds = t.value("cropToBounds").toBool();
	if (t.contains("boundsType")) {
		const QString b = t.value("boundsType").toString();
		for (int i = 0; i < 7; i++)
			if (b == QLatin1String(kBounds[i]))
				info.bounds_type = (obs_bounds_type)i;
	}
	obs_sceneitem_defer_update_begin(item);
	obs_sceneitem_set_info2(item, &info);

	obs_sceneitem_crop crop = {};
	obs_sceneitem_get_crop(item, &crop);
	bool cropChanged = false;
	auto c = [&](const char *k, int &v) {
		if (t.contains(QLatin1String(k))) {
			v = std::max(0, t.value(QLatin1String(k)).toInt());
			cropChanged = true;
		}
	};
	c("cropLeft", crop.left);
	c("cropRight", crop.right);
	c("cropTop", crop.top);
	c("cropBottom", crop.bottom);
	if (cropChanged)
		obs_sceneitem_set_crop(item, &crop);
	obs_sceneitem_defer_update_end(item);
}

/* ---------- the panel's saved data (settings, LED scenes) ---------- */

QJsonObject g_slots;
bool g_slotsLoaded = false;

QString SlotsPath()
{
	BPtr<char> p = obs_module_config_path("panel-data.json");
	return Q(p);
}

QJsonObject &Slots()
{
	if (!g_slotsLoaded) {
		g_slotsLoaded = true;
		QFile f(SlotsPath());
		if (f.open(QIODevice::ReadOnly))
			g_slots = QJsonDocument::fromJson(f.readAll()).object();
	}
	return g_slots;
}

void SaveSlotsSoon()
{
	static QTimer *timer = nullptr;
	if (!timer) {
		timer = new QTimer();
		timer->setSingleShot(true);
		timer->setInterval(800);
		QObject::connect(timer, &QTimer::timeout, []() {
			ConfigSave(); /* makes the folder if it isn't there yet */
			QSaveFile f(SlotsPath());
			if (f.open(QIODevice::WriteOnly)) {
				f.write(QJsonDocument(Slots()).toJson(QJsonDocument::Compact));
				f.commit();
			}
		});
	}
	timer->start();
}

/* ---------- the calls ---------- */

QString CurrentProgramName()
{
	OBSSourceAutoRelease s = obs_frontend_get_current_scene();
	return Q(s ? obs_source_get_name(s) : "");
}

QString CurrentPreviewName()
{
	if (!obs_frontend_preview_program_mode_active())
		return QString();
	OBSSourceAutoRelease s = obs_frontend_get_current_preview_scene();
	return Q(s ? obs_source_get_name(s) : "");
}

QJsonObject SceneList()
{
	QJsonArray scenes;
	obs_frontend_source_list list = {};
	obs_frontend_get_scenes(&list);
	for (size_t i = 0; i < list.sources.num; i++)
		scenes.append(QJsonObject{{"sceneName", Q(obs_source_get_name(list.sources.array[i]))},
					  {"sceneIndex", (int)i}});
	obs_frontend_source_list_free(&list);

	if (Canvas()) {
		obs_canvas_enum_scenes(
			Canvas(),
			[](void *p, obs_source_t *src) {
				static_cast<QJsonArray *>(p)->append(
					QJsonObject{{"sceneName", Q(obs_source_get_name(src))}, {"ledCanvas", true}});
				return true;
			},
			&scenes);
	}
	return QJsonObject{{"scenes", scenes},
			   {"currentProgramSceneName", CurrentProgramName()},
			   {"currentPreviewSceneName", CurrentPreviewName()}};
}

QJsonObject SceneItemList(const QJsonObject &d)
{
	obs_scene_t *scene = FindScene(S(d, "sceneName"));
	QJsonArray items;
	obs_scene_enum_items(
		scene,
		[](obs_scene_t *, obs_sceneitem_t *item, void *p) {
			auto *arr = static_cast<QJsonArray *>(p);
			obs_source_t *src = obs_sceneitem_get_source(item);
			arr->append(QJsonObject{{"sceneItemId", (double)obs_sceneitem_get_id(item)},
						{"sceneItemIndex", arr->size()},
						{"sourceName", Q(obs_source_get_name(src))},
						{"inputKind", Q(obs_source_get_id(src))},
						{"sceneItemEnabled", obs_sceneitem_visible(item)},
						{"sceneItemLocked", obs_sceneitem_locked(item)},
						{"isGroup", obs_sceneitem_is_group(item)}});
			return true;
		},
		&items);
	return QJsonObject{{"sceneItems", items}};
}

QJsonObject InputList()
{
	QJsonArray inputs;
	obs_enum_sources(
		[](void *p, obs_source_t *src) {
			if (obs_source_get_type(src) != OBS_SOURCE_TYPE_INPUT)
				return true;
			if (strcmp(obs_source_get_id(src), "gaz_led_feed") == 0)
				return true; /* the plugin's own feeds: offered as buttons instead */
			static_cast<QJsonArray *>(p)->append(
				QJsonObject{{"inputName", Q(obs_source_get_name(src))},
					    {"inputKind", Q(obs_source_get_id(src))},
					    {"unversionedInputKind", Q(obs_source_get_unversioned_id(src))}});
			return true;
		},
		&inputs);
	return QJsonObject{{"inputs", inputs}};
}

QJsonObject InputKinds(const QJsonObject &d)
{
	const bool unversioned = d.value("unversioned").toBool();
	QJsonArray kinds;
	const char *id = nullptr;
	for (size_t i = 0; obs_enum_input_types(i, &id); i++) {
		QString k = Q(id);
		if (unversioned)
			k.remove(QRegularExpression("_v\\d+$"));
		if (!kinds.contains(k))
			kinds.append(k);
	}
	return QJsonObject{{"inputKinds", kinds}};
}

/* the Program / Preview feed sources, made on first use */
obs_source_t *FeedSource(const QString &name)
{
	const bool preview = name == QStringLiteral("GAZ LED · Preview feed");
	if (!preview && name != QStringLiteral("GAZ LED · Program feed"))
		return nullptr;
	obs_source_t *s = obs_get_source_by_name(U(name).c_str());
	if (s)
		return s;
	obs_data_t *settings = obs_data_create();
	obs_data_set_string(settings, "feed", preview ? "preview" : "program");
	s = obs_source_create("gaz_led_feed", U(name).c_str(), settings, nullptr);
	obs_data_release(settings);
	return s;
}

QJsonObject CreateSceneItem(const QJsonObject &d)
{
	obs_scene_t *scene = FindScene(S(d, "sceneName"));
	const QString name = S(d, "sourceName");
	obs_source_t *src = FeedSource(name);
	if (!src)
		src = FindSource(name);
	if (obs_scene_from_source(src) == scene) {
		obs_source_release(src);
		Fail("A scene can't contain itself");
	}
	obs_sceneitem_t *item = obs_scene_add(scene, src);
	obs_source_release(src);
	if (!item)
		Fail("Could not add \"" + name + "\"");
	if (d.contains("sceneItemEnabled"))
		obs_sceneitem_set_visible(item, d.value("sceneItemEnabled").toBool());
	return QJsonObject{{"sceneItemId", (double)obs_sceneitem_get_id(item)}};
}

QJsonObject CreateInput(const QJsonObject &d)
{
	const QString name = S(d, "inputName");
	if (name.isEmpty())
		Fail("inputName is missing");
	OBSSourceAutoRelease existing = obs_get_source_by_name(U(name).c_str());
	if (existing)
		Fail("A source called \"" + name + "\" already exists");

	obs_scene_t *scene = d.contains("sceneName") ? FindScene(S(d, "sceneName")) : nullptr;
	obs_data_t *settings = ToData(d.value("inputSettings").toObject());
	obs_source_t *src = obs_source_create(U(S(d, "inputKind")).c_str(), U(name).c_str(), settings, nullptr);
	obs_data_release(settings);
	if (!src)
		Fail("Could not create a \"" + S(d, "inputKind") + "\" source");

	QJsonObject out{{"inputUuid", Q(obs_source_get_uuid(src))}};
	if (scene) {
		obs_sceneitem_t *item = obs_scene_add(scene, src);
		if (item) {
			if (d.contains("sceneItemEnabled"))
				obs_sceneitem_set_visible(item, d.value("sceneItemEnabled").toBool());
			out["sceneItemId"] = (double)obs_sceneitem_get_id(item);
		}
	}
	obs_source_release(src);
	return out;
}

QJsonObject ListItems(const QJsonObject &d)
{
	OBSSourceAutoRelease src = FindSource(S(d, "inputName"));
	obs_properties_t *props = obs_source_properties(src);
	if (!props)
		Fail("This source has no properties");
	obs_property_t *p = obs_properties_get(props, U(S(d, "propertyName")).c_str());
	QJsonArray items;
	if (p && obs_property_get_type(p) == OBS_PROPERTY_LIST) {
		const obs_combo_format fmt = obs_property_list_format(p);
		const size_t n = obs_property_list_item_count(p);
		for (size_t i = 0; i < n; i++) {
			QJsonValue value;
			if (fmt == OBS_COMBO_FORMAT_INT)
				value = (double)obs_property_list_item_int(p, i);
			else if (fmt == OBS_COMBO_FORMAT_FLOAT)
				value = obs_property_list_item_float(p, i);
			else
				value = Q(obs_property_list_item_string(p, i));
			items.append(QJsonObject{{"itemName", Q(obs_property_list_item_name(p, i))},
						 {"itemValue", value},
						 {"itemEnabled", !obs_property_list_item_disabled(p, i)}});
		}
	}
	obs_properties_destroy(props);
	if (!p)
		Fail("No property called \"" + S(d, "propertyName") + "\"");
	return QJsonObject{{"propertyItems", items}};
}

QJsonObject Monitors()
{
	QJsonArray list;
	const QList<QScreen *> screens = QGuiApplication::screens();
	for (int i = 0; i < screens.size(); i++) {
		QScreen *s = screens[i];
		const qreal r = s->devicePixelRatio();
		const QRect g = s->geometry();
		list.append(QJsonObject{{"monitorIndex", i},
					{"monitorName", s->name() + QStringLiteral(" (%1x%2)")
										.arg((int)(g.width() * r))
										.arg((int)(g.height() * r))},
					{"monitorWidth", (int)(g.width() * r)},
					{"monitorHeight", (int)(g.height() * r)},
					{"monitorPositionX", g.x()},
					{"monitorPositionY", g.y()}});
	}
	return QJsonObject{{"monitors", list}};
}

QJsonObject VideoSettings()
{
	uint32_t w = 1920, h = 1080;
	CanvasSize(w, h);
	obs_video_info ovi = {};
	obs_get_video_info(&ovi);
	return QJsonObject{{"baseWidth", (int)w},           {"baseHeight", (int)h},
			   {"outputWidth", (int)w},         {"outputHeight", (int)h},
			   {"fpsNumerator", (int)ovi.fps_num}, {"fpsDenominator", (int)ovi.fps_den}};
}

const std::unordered_map<std::string, Handler> &Handlers()
{
	static const std::unordered_map<std::string, Handler> h = {
		/* ---- events and saved data ---- */
		{"BroadcastCustomEvent",
		 [](const QJsonObject &d) {
			 ServerBroadcast("CustomEvent", d.value("eventData").toObject());
			 return QJsonObject();
		 }},
		{"GetPersistentData",
		 [](const QJsonObject &d) { return QJsonObject{{"slotValue", Slots().value(S(d, "slotName"))}}; }},
		{"SetPersistentData",
		 [](const QJsonObject &d) {
			 Slots().insert(S(d, "slotName"), d.value("slotValue"));
			 SaveSlotsSoon();
			 return QJsonObject();
		 }},

		/* ---- scenes ---- */
		{"GetSceneList", [](const QJsonObject &) { return SceneList(); }},
		{"GetCurrentProgramScene",
		 [](const QJsonObject &) {
			 const QString n = CurrentProgramName();
			 return QJsonObject{{"currentProgramSceneName", n}, {"sceneName", n}};
		 }},
		{"GetCurrentPreviewScene",
		 [](const QJsonObject &) {
			 if (!obs_frontend_preview_program_mode_active())
				 Fail("Studio Mode is off");
			 const QString n = CurrentPreviewName();
			 return QJsonObject{{"currentPreviewSceneName", n}, {"sceneName", n}};
		 }},
		{"CreateScene",
		 [](const QJsonObject &d) {
			 /* the panel only makes its LED scene, so it goes in the LED canvas */
			 obs_scene_t *scene = CanvasScene(U(S(d, "sceneName")).c_str(), true);
			 if (!scene)
				 Fail("Could not make the LED scene");
			 return QJsonObject{{"sceneUuid", Q(obs_source_get_uuid(obs_scene_get_source(scene)))}};
		 }},

		/* ---- scene items ---- */
		{"GetSceneItemList", [](const QJsonObject &d) { return SceneItemList(d); }},
		{"GetSceneItemId",
		 [](const QJsonObject &d) {
			 obs_scene_t *scene = FindScene(S(d, "sceneName"));
			 OBSSourceAutoRelease src = FindSource(S(d, "sourceName"));
			 struct F {
				 obs_source_t *src;
				 int64_t id;
			 } f{src, -1};
			 obs_scene_enum_items(
				 scene,
				 [](obs_scene_t *, obs_sceneitem_t *item, void *p) {
					 auto *f = static_cast<F *>(p);
					 if (obs_sceneitem_get_source(item) == f->src) {
						 f->id = obs_sceneitem_get_id(item);
						 return false;
					 }
					 return true;
				 },
				 &f);
			 if (f.id < 0)
				 Fail("Not in that scene");
			 return QJsonObject{{"sceneItemId", (double)f.id}};
		 }},
		{"CreateSceneItem", [](const QJsonObject &d) { return CreateSceneItem(d); }},
		{"GetSceneItemTransform",
		 [](const QJsonObject &d) { return QJsonObject{{"sceneItemTransform", Transform(FindItem(d))}}; }},
		{"SetSceneItemTransform",
		 [](const QJsonObject &d) {
			 SetTransform(FindItem(d), d.value("sceneItemTransform").toObject());
			 return QJsonObject();
		 }},
		{"SetSceneItemEnabled",
		 [](const QJsonObject &d) {
			 obs_sceneitem_set_visible(FindItem(d), d.value("sceneItemEnabled").toBool());
			 return QJsonObject();
		 }},
		{"SetSceneItemLocked",
		 [](const QJsonObject &d) {
			 obs_sceneitem_set_locked(FindItem(d), d.value("sceneItemLocked").toBool());
			 return QJsonObject();
		 }},
		{"SetSceneItemIndex",
		 [](const QJsonObject &d) {
			 obs_sceneitem_set_order_position(FindItem(d), d.value("sceneItemIndex").toInt());
			 return QJsonObject();
		 }},
		{"GetSceneItemIndex",
		 [](const QJsonObject &d) {
			 obs_scene_t *scene = nullptr;
			 obs_sceneitem_t *item = FindItem(d, &scene);
			 return QJsonObject{{"sceneItemIndex", ItemIndex(scene, item)}};
		 }},

		/* ---- inputs ---- */
		{"GetInputList", [](const QJsonObject &) { return InputList(); }},
		{"GetInputKindList", [](const QJsonObject &d) { return InputKinds(d); }},
		{"CreateInput", [](const QJsonObject &d) { return CreateInput(d); }},
		{"GetInputSettings",
		 [](const QJsonObject &d) {
			 OBSSourceAutoRelease src = FindSource(S(d, "inputName"));
			 OBSDataAutoRelease settings = obs_source_get_settings(src);
			 return QJsonObject{{"inputSettings", FromData(settings)},
					    {"inputKind", Q(obs_source_get_id(src))}};
		 }},
		{"SetInputSettings",
		 [](const QJsonObject &d) {
			 OBSSourceAutoRelease src = FindSource(S(d, "inputName"));
			 obs_data_t *settings = ToData(d.value("inputSettings").toObject());
			 if (d.contains("overlay") && !d.value("overlay").toBool())
				 obs_source_reset_settings(src, settings);
			 else
				 obs_source_update(src, settings);
			 obs_data_release(settings);
			 return QJsonObject();
		 }},
		{"GetInputPropertiesListPropertyItems", [](const QJsonObject &d) { return ListItems(d); }},

		/* ---- filters (NDI output on the LED scene) ---- */
		{"GetSourceFilter",
		 [](const QJsonObject &d) {
			 OBSSourceAutoRelease src = FindSource(S(d, "sourceName"));
			 OBSSourceAutoRelease f = obs_source_get_filter_by_name(src, U(S(d, "filterName")).c_str());
			 if (!f)
				 Fail("No filter called \"" + S(d, "filterName") + "\"");
			 OBSDataAutoRelease settings = obs_source_get_settings(f);
			 return QJsonObject{{"filterEnabled", obs_source_enabled(f)},
					    {"filterIndex", obs_source_filter_get_index(src, f)},
					    {"filterKind", Q(obs_source_get_id(f))},
					    {"filterSettings", FromData(settings)}};
		 }},
		{"CreateSourceFilter",
		 [](const QJsonObject &d) {
			 OBSSourceAutoRelease src = FindSource(S(d, "sourceName"));
			 obs_data_t *settings = ToData(d.value("filterSettings").toObject());
			 obs_source_t *f = obs_source_create_private(U(S(d, "filterKind")).c_str(),
								     U(S(d, "filterName")).c_str(), settings);
			 obs_data_release(settings);
			 if (!f)
				 Fail("Could not create a \"" + S(d, "filterKind") + "\" filter (is the plugin installed?)");
			 obs_source_filter_add(src, f);
			 obs_source_release(f);
			 return QJsonObject();
		 }},
		{"SetSourceFilterEnabled",
		 [](const QJsonObject &d) {
			 OBSSourceAutoRelease src = FindSource(S(d, "sourceName"));
			 OBSSourceAutoRelease f = obs_source_get_filter_by_name(src, U(S(d, "filterName")).c_str());
			 if (!f)
				 Fail("No such filter");
			 obs_source_set_enabled(f, d.value("filterEnabled").toBool());
			 return QJsonObject();
		 }},
		{"SetSourceFilterSettings",
		 [](const QJsonObject &d) {
			 OBSSourceAutoRelease src = FindSource(S(d, "sourceName"));
			 OBSSourceAutoRelease f = obs_source_get_filter_by_name(src, U(S(d, "filterName")).c_str());
			 if (!f)
				 Fail("No such filter");
			 obs_data_t *settings = ToData(d.value("filterSettings").toObject());
			 if (d.contains("overlay") && !d.value("overlay").toBool())
				 obs_source_reset_settings(f, settings);
			 else
				 obs_source_update(f, settings);
			 obs_data_release(settings);
			 return QJsonObject();
		 }},

		/* ---- the LED canvas and its output ---- */
		{"GetVideoSettings", [](const QJsonObject &) { return VideoSettings(); }},
		{"SetVideoSettings",
		 [](const QJsonObject &d) {
			 const int w = d.value("baseWidth").toInt(), h = d.value("baseHeight").toInt();
			 if (!SetCanvasSize((uint32_t)w, (uint32_t)h))
				 Fail("Could not change the LED canvas now. Stop streaming, recording and the "
				      "virtual camera, then try again.");
			 return QJsonObject();
		 }},
		{"GetMonitorList", [](const QJsonObject &) { return Monitors(); }},
		{"OpenSourceProjector",
		 [](const QJsonObject &d) {
			 const int monitor = d.contains("monitorIndex") ? d.value("monitorIndex").toInt() : -1;
			 if (!OpenProjector(monitor))
				 Fail("That monitor isn't connected");
			 ServerBroadcast("GazOutputChanged", QJsonObject{{"open", true}, {"monitor", monitor}});
			 return QJsonObject();
		 }},
		{"GazCloseProjector",
		 [](const QJsonObject &) {
			 CloseProjector();
			 return QJsonObject();
		 }},
		{"GazGetWorkspace", [](const QJsonObject &) { return QJsonObject{{"mode", Q(Workspace().c_str())}}; }},
		{"GazSetWorkspace",
		 [](const QJsonObject &d) {
			 if (!SetWorkspace(U(S(d, "mode"))))
				 Fail("Unknown workspace mode");
			 return QJsonObject{{"mode", Q(Workspace().c_str())}};
		 }},
		{"GazHeartbeat",
		 [](const QJsonObject &d) {
			 WatchdogBeat(U(S(d, "layer")));
			 return QJsonObject();
		 }},
		{"GazInfo",
		 [](const QJsonObject &) {
			 return QJsonObject{{"version", PLUGIN_VERSION},
					    {"scene", Q(SceneName().c_str())},
					    {"output", ProjectorOpen()}};
		 }},
	};
	return h;
}

/* ---------- events for the panel ---------- */

void OnFrontendEvent(enum obs_frontend_event event, void *)
{
	switch (event) {
	case OBS_FRONTEND_EVENT_SCENE_CHANGED:
		ServerBroadcast("CurrentProgramSceneChanged", QJsonObject{{"sceneName", CurrentProgramName()}});
		break;
	case OBS_FRONTEND_EVENT_PREVIEW_SCENE_CHANGED:
		ServerBroadcast("CurrentPreviewSceneChanged", QJsonObject{{"sceneName", CurrentPreviewName()}});
		break;
	case OBS_FRONTEND_EVENT_STUDIO_MODE_ENABLED:
	case OBS_FRONTEND_EVENT_STUDIO_MODE_DISABLED:
		ServerBroadcast("StudioModeStateChanged",
				QJsonObject{{"studioModeEnabled", event == OBS_FRONTEND_EVENT_STUDIO_MODE_ENABLED}});
		break;
	case OBS_FRONTEND_EVENT_SCENE_LIST_CHANGED:
		ServerBroadcast("SceneCreated", QJsonObject());
		break;
	default:
		break;
	}
}

/* source signals come from any thread: hop to the UI thread, and send one
 * "something changed" a moment later instead of one per source */
QTimer *g_sourcesTimer = nullptr;

void SourcesChanged(void *, calldata_t *)
{
	QMetaObject::invokeMethod(
		qApp,
		[]() {
			if (g_sourcesTimer)
				g_sourcesTimer->start();
		},
		Qt::QueuedConnection);
}

} // namespace

QJsonObject ApiCall(const QString &requestType, const QJsonObject &data)
{
	const auto &h = Handlers();
	auto it = h.find(U(requestType));
	if (it == h.end())
		Fail("\"" + requestType + "\" isn't supported by GAZ LED Display");
	return it->second(data);
}

void ApiConnectSignals()
{
	obs_frontend_add_event_callback(OnFrontendEvent, nullptr);
	if (!g_sourcesTimer) {
		g_sourcesTimer = new QTimer();
		g_sourcesTimer->setSingleShot(true);
		g_sourcesTimer->setInterval(300);
		QObject::connect(g_sourcesTimer, &QTimer::timeout,
				 []() { ServerBroadcast("InputCreated", QJsonObject()); });
	}
	signal_handler_t *sh = obs_get_signal_handler();
	signal_handler_connect(sh, "source_create", SourcesChanged, nullptr);
	signal_handler_connect(sh, "source_destroy", SourcesChanged, nullptr);
	signal_handler_connect(sh, "source_rename", SourcesChanged, nullptr);
}

void ApiDisconnectSignals()
{
	signal_handler_t *sh = obs_get_signal_handler();
	signal_handler_disconnect(sh, "source_create", SourcesChanged, nullptr);
	signal_handler_disconnect(sh, "source_destroy", SourcesChanged, nullptr);
	signal_handler_disconnect(sh, "source_rename", SourcesChanged, nullptr);
	delete g_sourcesTimer;
	g_sourcesTimer = nullptr;
}

} // namespace led
