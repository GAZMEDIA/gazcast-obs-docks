/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#pragma once

#include <QByteArray>
#include <QJsonObject>
#include <QString>

#include <functional>

/*
 * A small web server on 127.0.0.1 (this computer only) for the panel and the
 * wall's browser layers, on the UI thread:
 *
 *   GET  /control.html, /display.html, …  the pages in data/web
 *   GET  /api/hello?token=…              { app, version }
 *   GET  /api/poll?since=N&token=…       { seq, events: [{ eventType, eventData }], reset? }
 *   GET  /api/media?path=…&token=…       a picture or video on this PC (Range supported)
 *   GET  /api/events?token=…             server-sent events (kept for old pages; holds a connection)
 *   POST /api/call   X-Gaz-Token: …      { requestType, requestData } → { ok, responseData | error }
 *
 * Every /api/ request needs the token from config.json, and the Host header
 * must be 127.0.0.1 or localhost, so web pages elsewhere can't use it.
 */
namespace led {

using CallHandler = std::function<QJsonObject(const QString &requestType, const QJsonObject &requestData)>;

bool ServerStart(int port, const QString &token, const QString &webRoot, CallHandler handler);
void ServerStop();
int ServerPort(); /* the port actually in use, 0 when stopped */

/* to every open /api/events stream */
void ServerBroadcast(const QString &eventType, const QJsonObject &eventData);

/* thrown by a handler: answered as { ok: false, error } */
struct CallError {
	QString message;
};

} // namespace led
