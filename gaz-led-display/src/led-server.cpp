/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#include "led-server.hpp"

#include <obs-module.h>
#include <plugin-support.h>

#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QHash>
#include <QHostAddress>
#include <QJsonDocument>
#include <QList>
#include <QPointer>
#include <QTcpServer>
#include <QTcpSocket>
#include <QTimer>
#include <QUrl>
#include <QUrlQuery>

#include <algorithm>
#include <memory>

namespace led {

namespace {

constexpr qint64 kMaxRequest = 32 * 1024 * 1024; /* the panel's settings, with logos, can be several MB */
constexpr int kMaxEvents = 200;                  /* events kept for pages that poll */
constexpr qint64 kChunk = 256 * 1024;            /* media is sent in pieces, so OBS never waits on a big file */
constexpr int kIdleMs = 20000;                   /* a connection that sends nothing for this long is closed */

struct Request {
	QByteArray method;
	QString path;
	QUrlQuery query;
	QHash<QByteArray, QByteArray> headers; /* lower-case names */
	QByteArray body;
};

QTcpServer *g_server = nullptr;
QTimer *g_pingTimer = nullptr;
QList<QPointer<QTcpSocket>> g_streams;

/* Events for pages that poll (/api/poll). Pages never hold a connection open:
 * Chromium allows only 6 connections to one host for all of OBS's browser
 * sources and docks together, and long-lived streams used them all up, so
 * pages stopped loading and the panel stopped connecting. Only the newest
 * event of each kind is kept, so a page that polls late still gets the
 * latest settings without the ones in between. */
struct Event {
	qint64 seq;
	QString key;
	QByteArray json;
};
QList<Event> g_events;
qint64 g_seq = 0;
qint64 g_floor = 0; /* events at or below this were dropped */
QHash<QTcpSocket *, QByteArray> g_buffers;
QString g_token;
QString g_webRoot;
CallHandler g_handler;
int g_port = 0;

bool SameToken(const QString &a, const QString &b)
{
	if (a.isEmpty() || a.size() != b.size())
		return false;
	int diff = 0;
	for (int i = 0; i < a.size(); i++)
		diff |= a[i].unicode() ^ b[i].unicode();
	return diff == 0;
}

QByteArray Mime(const QString &file)
{
	const QString ext = QFileInfo(file).suffix().toLower();
	if (ext == "html")
		return "text/html; charset=utf-8";
	if (ext == "js")
		return "text/javascript; charset=utf-8";
	if (ext == "css")
		return "text/css; charset=utf-8";
	if (ext == "json")
		return "application/json";
	if (ext == "svg")
		return "image/svg+xml";
	if (ext == "png")
		return "image/png";
	if (ext == "jpg" || ext == "jpeg")
		return "image/jpeg";
	if (ext == "webp")
		return "image/webp";
	static const QHash<QString, QByteArray> media = {
		{"mp4", "video/mp4"},  {"m4v", "video/mp4"},  {"webm", "video/webm"}, {"mov", "video/quicktime"},
		{"mkv", "video/x-matroska"}, {"ogv", "video/ogg"}, {"gif", "image/gif"}, {"bmp", "image/bmp"},
		{"mp3", "audio/mpeg"}, {"wav", "audio/wav"}, {"ogg", "audio/ogg"}, {"m4a", "audio/mp4"}};
	if (media.contains(ext))
		return media.value(ext);
	if (ext == "woff2")
		return "font/woff2";
	return "application/octet-stream";
}

void Send(QTcpSocket *s, int status, const QByteArray &type, const QByteArray &body,
	  const QByteArray &extraHeaders = QByteArray())
{
	static const QHash<int, QByteArray> reasons = {{200, "OK"},          {204, "No Content"},
						       {302, "Found"},       {400, "Bad Request"},
						       {403, "Forbidden"},   {404, "Not Found"},  {416, "Range Not Satisfiable"},
						       {405, "Not Allowed"}, {413, "Too Large"}};
	QByteArray out = "HTTP/1.1 " + QByteArray::number(status) + " " + reasons.value(status, "Error") + "\r\n";
	out += "Content-Type: " + type + "\r\n";
	out += "Content-Length: " + QByteArray::number(body.size()) + "\r\n";
	out += "Cache-Control: no-store\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\n";
	out += extraHeaders;
	out += "\r\n";
	out += body;
	s->write(out);
	s->disconnectFromHost();
}

void SendJson(QTcpSocket *s, int status, const QJsonObject &obj)
{
	Send(s, status, "application/json", QJsonDocument(obj).toJson(QJsonDocument::Compact));
}

bool HostAllowed(const Request &r)
{
	const QByteArray host = r.headers.value("host");
	const QByteArray port = QByteArray::number(g_port);
	return host == "127.0.0.1:" + port || host == "localhost:" + port;
}

bool TokenOk(const Request &r)
{
	QString t = r.query.queryItemValue("token", QUrl::FullyDecoded);
	if (t.isEmpty())
		t = QString::fromUtf8(r.headers.value("x-gaz-token"));
	return SameToken(t, g_token);
}

void ServeFile(QTcpSocket *s, const Request &r)
{
	QString rel = r.path;
	if (rel == "/" || rel.isEmpty()) {
		Send(s, 302, "text/plain", "", "Location: /control.html\r\n");
		return;
	}
	rel = rel.mid(1);
	if (rel.contains("..") || rel.contains('\\') || rel.contains(':')) {
		Send(s, 404, "text/plain", "Not found");
		return;
	}
	const QString full = QDir(g_webRoot).filePath(rel);
	QFile f(full);
	if (!QFileInfo(full).isFile() || !f.open(QIODevice::ReadOnly)) {
		Send(s, 404, "text/plain", "Not found");
		return;
	}
	Send(s, 200, Mime(full), f.readAll());
}

/* Pictures and videos the panel points at by path (C:\\Videos\\loop.mp4).
 * Pages served from http:// may not open file:/// links, so they come
 * through here, in pieces, with Range support so videos loop and seek. */
void ServeMedia(QTcpSocket *s, const Request &r)
{
	static const QStringList kinds = {"mp4", "webm", "mov", "m4v", "mkv", "ogv", "png",  "jpg", "jpeg",
					  "gif", "webp", "bmp", "svg", "mp3", "wav", "ogg",  "m4a"};
	const QString path = r.query.queryItemValue("path", QUrl::FullyDecoded);
	const QFileInfo info(path);
	if (path.isEmpty() || !info.isAbsolute() || !info.isFile() || !kinds.contains(info.suffix().toLower())) {
		Send(s, 404, "text/plain", "Not found");
		return;
	}
	auto *f = new QFile(path, s);
	if (!f->open(QIODevice::ReadOnly)) {
		Send(s, 404, "text/plain", "Not found");
		return;
	}
	const qint64 size = f->size();
	qint64 from = 0, to = size - 1;
	int status = 200;
	const QByteArray range = r.headers.value("range");
	if (range.startsWith("bytes=")) {
		const QList<QByteArray> se = range.mid(6).split(',').value(0).split('-');
		bool okA = false, okB = false;
		const qint64 a = se.value(0).trimmed().toLongLong(&okA);
		const qint64 b = se.value(1).trimmed().toLongLong(&okB);
		if (okA) {
			from = a;
			if (okB)
				to = std::min(b, size - 1);
		} else if (okB) {
			from = std::max<qint64>(0, size - b);
		}
		if (from > to || from >= size) {
			Send(s, 416, "text/plain", "", "Content-Range: bytes */" + QByteArray::number(size) + "\r\n");
			return;
		}
		status = 206;
	}
	QByteArray head = status == 206 ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n";
	head += "Content-Type: " + Mime(path) + "\r\n";
	head += "Content-Length: " + QByteArray::number(to - from + 1) + "\r\n";
	head += "Accept-Ranges: bytes\r\nCache-Control: no-store\r\nConnection: close\r\n";
	if (status == 206)
		head += "Content-Range: bytes " + QByteArray::number(from) + "-" + QByteArray::number(to) + "/" +
			QByteArray::number(size) + "\r\n";
	head += "\r\n";
	s->write(head);
	if (r.method == "HEAD") {
		s->disconnectFromHost();
		return;
	}
	f->seek(from);
	auto left = std::make_shared<qint64>(to - from + 1);
	auto pump = [s, f, left]() {
		while (*left > 0 && s->bytesToWrite() < 2 * kChunk) {
			const QByteArray piece = f->read(std::min(kChunk, *left));
			if (piece.isEmpty()) {
				*left = 0;
				break;
			}
			*left -= piece.size();
			s->write(piece);
		}
		if (*left <= 0) {
			QObject::disconnect(s, &QTcpSocket::bytesWritten, s, nullptr);
			s->disconnectFromHost();
		}
	};
	QObject::connect(s, &QTcpSocket::bytesWritten, s, [pump](qint64) { pump(); });
	pump();
}

void OpenStream(QTcpSocket *s)
{
	s->write("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\n"
		 "Connection: keep-alive\r\n\r\nretry: 2000\n\n");
	g_streams.append(QPointer<QTcpSocket>(s));
}

void Handle(QTcpSocket *s, const Request &r)
{
	if (!HostAllowed(r)) {
		Send(s, 403, "text/plain", "Forbidden");
		return;
	}

	if (!r.path.startsWith("/api/")) {
		if (r.method != "GET" && r.method != "HEAD") {
			Send(s, 405, "text/plain", "Use GET");
			return;
		}
		ServeFile(s, r);
		return;
	}

	if (!TokenOk(r)) {
		SendJson(s, 403, QJsonObject{{"ok", false}, {"error", "Wrong or missing token"}});
		return;
	}

	if (r.path == "/api/hello") {
		SendJson(s, 200,
			 QJsonObject{{"ok", true}, {"app", "gaz-led-display"}, {"version", PLUGIN_VERSION}, {"seq", g_seq}});
		return;
	}
	if (r.path == "/api/events") {
		OpenStream(s);
		return;
	}
	if (r.path == "/api/poll") {
		bool ok = false;
		const qint64 since = r.query.queryItemValue("since").toLongLong(&ok);
		QByteArray out = "{\"ok\":true,\"seq\":" + QByteArray::number(g_seq);
		if (!ok || since < g_floor) {
			out += ",\"reset\":true,\"events\":[]}";
		} else {
			out += ",\"events\":[";
			bool first = true;
			for (const Event &e : g_events) {
				if (e.seq <= since)
					continue;
				if (!first)
					out += ',';
				out += e.json;
				first = false;
			}
			out += "]}";
		}
		Send(s, 200, "application/json", out);
		return;
	}
	if (r.path == "/api/media") {
		ServeMedia(s, r);
		return;
	}
	if (r.path == "/api/call" && r.method == "POST") {
		QJsonParseError err;
		QJsonDocument doc = QJsonDocument::fromJson(r.body, &err);
		if (!doc.isObject()) {
			SendJson(s, 400, QJsonObject{{"ok", false}, {"error", "Send JSON"}});
			return;
		}
		const QJsonObject req = doc.object();
		const QString type = req.value("requestType").toString();
		QJsonObject reply;
		try {
			QJsonObject data = g_handler ? g_handler(type, req.value("requestData").toObject())
						     : QJsonObject();
			reply = QJsonObject{{"ok", true}, {"responseData", data}};
		} catch (const CallError &e) {
			reply = QJsonObject{{"ok", false}, {"error", e.message}};
		} catch (const std::exception &e) {
			reply = QJsonObject{{"ok", false}, {"error", QString::fromUtf8(e.what())}};
		}
		SendJson(s, 200, reply);
		return;
	}
	SendJson(s, 404, QJsonObject{{"ok", false}, {"error", "Not found"}});
}

/* Parses what has arrived so far; handles the request once it is complete. */
void OnReadable(QTcpSocket *s)
{
	QByteArray &buf = g_buffers[s];
	buf += s->readAll();
	if (buf.size() > kMaxRequest) {
		g_buffers.remove(s);
		Send(s, 413, "text/plain", "Too large");
		return;
	}
	const int headerEnd = buf.indexOf("\r\n\r\n");
	if (headerEnd < 0)
		return;

	Request r;
	const QList<QByteArray> lines = buf.left(headerEnd).split('\n');
	const QList<QByteArray> first = lines.value(0).trimmed().split(' ');
	if (first.size() < 2) {
		g_buffers.remove(s);
		Send(s, 400, "text/plain", "Bad request");
		return;
	}
	r.method = first[0];
	for (int i = 1; i < lines.size(); i++) {
		const int colon = lines[i].indexOf(':');
		if (colon > 0)
			r.headers.insert(lines[i].left(colon).trimmed().toLower(), lines[i].mid(colon + 1).trimmed());
	}
	const qint64 length = r.headers.value("content-length", "0").toLongLong();
	if (length < 0 || length > kMaxRequest) {
		g_buffers.remove(s);
		Send(s, 413, "text/plain", "Too large");
		return;
	}
	if (buf.size() < headerEnd + 4 + length)
		return; /* the body is still coming */

	r.body = buf.mid(headerEnd + 4, (int)length);
	const QUrl url(QString::fromUtf8(first[1]));
	r.path = url.path(QUrl::FullyDecoded);
	r.query = QUrlQuery(url);
	g_buffers.remove(s);
	s->setProperty("gazBusy", true);
	Handle(s, r);
}

void OnConnection()
{
	while (g_server && g_server->hasPendingConnections()) {
		QTcpSocket *s = g_server->nextPendingConnection();
		/* a page that connects and then says nothing must not hold a connection forever */
		auto *idle = new QTimer(s);
		idle->setSingleShot(true);
		idle->setInterval(kIdleMs);
		QObject::connect(idle, &QTimer::timeout, s, [s]() {
			if (!s->property("gazBusy").toBool()) /* once answering (a video, a stream), leave it */
				s->abort();
		});
		idle->start();
		QObject::connect(s, &QTcpSocket::readyRead, idle, [idle]() { idle->start(); });
		QObject::connect(s, &QTcpSocket::readyRead, s, [s]() { OnReadable(s); });
		QObject::connect(s, &QTcpSocket::disconnected, s, [s]() {
			g_buffers.remove(s);
			s->deleteLater();
		});
	}
}

} // namespace

bool ServerStart(int port, const QString &token, const QString &webRoot, CallHandler handler)
{
	ServerStop();
	g_token = token;
	g_webRoot = webRoot;
	g_handler = std::move(handler);

	g_server = new QTcpServer();
	/* try the saved port, then the next few if another program has it */
	for (int p = port; p < port + 10; p++) {
		if (g_server->listen(QHostAddress::LocalHost, (quint16)p)) {
			g_port = p;
			break;
		}
	}
	if (!g_port) {
		obs_log(LOG_ERROR, "could not open the local server on ports %d-%d", port, port + 9);
		delete g_server;
		g_server = nullptr;
		return false;
	}
	QObject::connect(g_server, &QTcpServer::newConnection, g_server, OnConnection);

	g_pingTimer = new QTimer();
	g_pingTimer->setInterval(15000);
	QObject::connect(g_pingTimer, &QTimer::timeout, []() {
		for (auto &s : g_streams)
			if (s)
				s->write(": ping\n\n");
	});
	g_pingTimer->start();

	obs_log(LOG_INFO, "panel server on http://127.0.0.1:%d", g_port);
	return true;
}

void ServerStop()
{
	if (g_pingTimer) {
		g_pingTimer->stop();
		delete g_pingTimer;
		g_pingTimer = nullptr;
	}
	for (auto &s : g_streams)
		if (s)
			s->abort();
	g_streams.clear();
	g_buffers.clear();
	g_events.clear();
	g_floor = g_seq;
	if (g_server) {
		g_server->close();
		delete g_server;
		g_server = nullptr;
	}
	g_port = 0;
}

int ServerPort()
{
	return g_port;
}

void ServerBroadcast(const QString &eventType, const QJsonObject &eventData)
{
	const QByteArray json =
		QJsonDocument(QJsonObject{{"eventType", eventType}, {"eventData", eventData}}).toJson(QJsonDocument::Compact);

	/* for pages that poll: keep only the newest event of each kind */
	QString key = eventType;
	if (eventType == "CustomEvent")
		key += ":" + eventData.value("app").toString() + ":" + eventData.value("type").toString();
	for (int i = 0; i < g_events.size(); i++) {
		if (g_events[i].key == key) {
			g_events.removeAt(i);
			break;
		}
	}
	g_events.append(Event{++g_seq, key, json});
	while (g_events.size() > kMaxEvents) {
		g_floor = g_events.first().seq;
		g_events.removeFirst();
	}

	const QByteArray msg = "data: " + json + "\n\n";
	QList<QPointer<QTcpSocket>> alive;
	for (auto &s : g_streams) {
		if (s && s->state() == QAbstractSocket::ConnectedState) {
			s->write(msg);
			alive.append(s);
		}
	}
	g_streams = alive;
}

} // namespace led
