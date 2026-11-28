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

namespace led {

namespace {

constexpr qint64 kMaxRequest = 8 * 1024 * 1024; /* the panel's settings, with logos, can be a few MB */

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
	if (ext == "woff2")
		return "font/woff2";
	return "application/octet-stream";
}

void Send(QTcpSocket *s, int status, const QByteArray &type, const QByteArray &body,
	  const QByteArray &extraHeaders = QByteArray())
{
	static const QHash<int, QByteArray> reasons = {{200, "OK"},          {204, "No Content"},
						       {302, "Found"},       {400, "Bad Request"},
						       {403, "Forbidden"},   {404, "Not Found"},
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
		SendJson(s, 200, QJsonObject{{"ok", true}, {"app", "gaz-led-display"}, {"version", PLUGIN_VERSION}});
		return;
	}
	if (r.path == "/api/events") {
		OpenStream(s);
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
	Handle(s, r);
}

void OnConnection()
{
	while (g_server && g_server->hasPendingConnections()) {
		QTcpSocket *s = g_server->nextPendingConnection();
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
