/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#pragma once

#include <QJsonObject>
#include <QString>

/*
 * The calls the panel makes. They have the same names and fields as
 * obs-websocket v5 requests, so the panel's code is the same whether it
 * talks to this plugin or to OBS WebSocket. Scene names are looked up in the
 * LED canvas first, then among OBS's own scenes.
 *
 * Extra calls for the plugin:
 *   GazGetWorkspace / GazSetWorkspace {mode}
 *   GazCloseProjector, GazInfo
 */
namespace led {

QJsonObject ApiCall(const QString &requestType, const QJsonObject &data);

/* frontend events and source signals, forwarded to the panel */
void ApiConnectSignals();
void ApiDisconnectSignals();

} // namespace led
