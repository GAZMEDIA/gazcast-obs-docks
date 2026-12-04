/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#include "led-view.hpp"
#include "led-canvas.hpp"
#include "led-config.hpp"

#include <obs-frontend-api.h>
#include <obs-module.h>
#include <plugin-support.h>

#if !defined(_WIN32) && !defined(__APPLE__)
#include <obs-nix-platform.h>
#endif

#include <QAction>
#include <QApplication>
#include <QGuiApplication>
#include <QHBoxLayout>
#include <QKeyEvent>
#include <QLabel>
#include <QMainWindow>
#include <QMenu>
#include <QMetaObject>
#include <QPointer>
#include <QPushButton>
#include <QScreen>
#include <QTimer>
#include <QVBoxLayout>
#include <QWindow>

#include <algorithm>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <Windows.h>
#endif

namespace led {

namespace {

bool ToGsWindow(QWindow *window, gs_window &gswindow)
{
#ifdef _WIN32
	gswindow.hwnd = (HWND)window->winId();
	return true;
#elif defined(__APPLE__)
	gswindow.view = (id)window->winId();
	return true;
#else
	if (obs_get_nix_platform() != OBS_NIX_PLATFORM_X11_EGL)
		return false; /* Wayland: not supported by this build */
	gswindow.id = window->winId();
	gswindow.display = obs_get_nix_platform_display();
	return true;
#endif
}

} // namespace

/* ------------------------------------------------------------------------- */
/* LedView */

LedView::LedView(QWidget *parent, Qt::WindowFlags flags) : QWidget(parent, flags)
{
	setAttribute(Qt::WA_PaintOnScreen);
	setAttribute(Qt::WA_StaticContents);
	setAttribute(Qt::WA_NoSystemBackground);
	setAttribute(Qt::WA_OpaquePaintEvent);
	setAttribute(Qt::WA_DontCreateNativeAncestors);
	setAttribute(Qt::WA_NativeWindow);
	setMinimumSize(160, 90);
	setSizePolicy(QSizePolicy::Expanding, QSizePolicy::Expanding);

	/* A window of its own (the LED output) may never get a paint event
	 * once it is on screen, so its display was never made and it stayed
	 * blank. Keep trying while it is visible and has none. */
	auto *retry = new QTimer(this);
	retry->setInterval(250);
	connect(retry, &QTimer::timeout, this, [this]() {
		if (!display && isVisible())
			CreateDisplay();
	});
	retry->start();
}

LedView::~LedView()
{
	DestroyDisplay();
}

QSize LedView::PixelSize() const
{
	return size() * devicePixelRatioF();
}

void LedView::CreateDisplay()
{
	if (display || !isVisible() || !windowHandle() || !windowHandle()->isExposed())
		return;

	QSize sz = PixelSize();
	gs_init_data info = {};
	info.cx = (uint32_t)sz.width();
	info.cy = (uint32_t)sz.height();
	info.format = GS_BGRA;
	info.zsformat = GS_ZS_NONE;
	if (!ToGsWindow(windowHandle(), info.window))
		return;

	display = obs_display_create(&info, 0xFF000000);
	if (display)
		obs_display_add_draw_callback(display, Draw, this);
}

void LedView::DestroyDisplay()
{
	if (!display)
		return;
	obs_display_remove_draw_callback(display, Draw, this);
	obs_display_destroy(display);
	display = nullptr;
}

void LedView::paintEvent(QPaintEvent *)
{
	CreateDisplay();
}

void LedView::showEvent(QShowEvent *event)
{
	QWidget::showEvent(event);
	CreateDisplay();
	if (windowHandle() && !hookedWindow) {
		hookedWindow = true;
		/* make the display as soon as the window is really on screen */
		connect(windowHandle(), &QWindow::visibleChanged, this, [this](bool visible) {
			if (visible)
				CreateDisplay();
		});
		connect(windowHandle(), &QWindow::screenChanged, this, [this](QScreen *) {
			CreateDisplay();
			if (display) {
				QSize sz = PixelSize();
				obs_display_resize(display, (uint32_t)sz.width(), (uint32_t)sz.height());
			}
		});
	}
}

/* The native window under this widget can be replaced (moving a window to
 * another screen, going full screen, a DPI change). The display drew into
 * the old one, so the LED output stayed blank: make it again. */
bool LedView::event(QEvent *event)
{
	if (event->type() == QEvent::WinIdChange || event->type() == QEvent::ScreenChangeInternal) {
		DestroyDisplay();
		const bool r = QWidget::event(event);
		QMetaObject::invokeMethod(this, [this]() { CreateDisplay(); }, Qt::QueuedConnection);
		return r;
	}
	return QWidget::event(event);
}

void LedView::resizeEvent(QResizeEvent *event)
{
	QWidget::resizeEvent(event);
	CreateDisplay();
	if (display) {
		QSize sz = PixelSize();
		obs_display_resize(display, (uint32_t)sz.width(), (uint32_t)sz.height());
	}
}

/* render thread */
void LedView::Draw(void *, uint32_t cx, uint32_t cy)
{
	obs_canvas_t *canvas = CanvasRefForRender();
	if (!canvas)
		return;

	obs_video_info ovi = {};
	if (!obs_canvas_has_video(canvas) || !obs_canvas_get_video_info(canvas, &ovi)) {
		/* no canvas video (an output was running when OBS started): draw the scene itself */
		uint32_t w = 0, h = 0;
		obs_source_t *scene = SceneSourceRefForRender(w, h);
		if (scene && w && h && cx && cy) {
			double scale = std::min((double)cx / w, (double)cy / h);
			int vw = (int)(w * scale), vh = (int)(h * scale);
			gs_projection_push();
			gs_viewport_push();
			gs_ortho(0.0f, (float)w, 0.0f, (float)h, -100.0f, 100.0f);
			gs_set_viewport(((int)cx - vw) / 2, ((int)cy - vh) / 2, vw, vh);
			obs_source_video_render(scene);
			gs_viewport_pop();
			gs_projection_pop();
		}
		obs_source_release(scene);
		obs_canvas_release(canvas);
		return;
	}
	if (ovi.base_width && ovi.base_height && cx && cy) {
		/* fit the canvas inside the window, centred */
		double scale = std::min((double)cx / ovi.base_width, (double)cy / ovi.base_height);
		int w = (int)(ovi.base_width * scale);
		int h = (int)(ovi.base_height * scale);
		int x = ((int)cx - w) / 2;
		int y = ((int)cy - h) / 2;

		gs_projection_push();
		gs_viewport_push();
		gs_ortho(0.0f, (float)ovi.base_width, 0.0f, (float)ovi.base_height, -100.0f, 100.0f);
		gs_set_viewport(x, y, w, h);
		obs_render_canvas_texture(canvas);
		gs_viewport_pop();
		gs_projection_pop();
	}
	obs_canvas_release(canvas);
}

/* ------------------------------------------------------------------------- */
/* LedPanel */

namespace {
constexpr const char *kModes[3] = {"studio-led", "led-only", "studio-only"};
}

LedPanel::LedPanel(const Actions &actions, QWidget *parent) : QWidget(parent)
{
	setObjectName("gazLedPanel");
	setSizePolicy(QSizePolicy::Expanding, QSizePolicy::Expanding);

	auto *layout = new QVBoxLayout(this);
	layout->setContentsMargins(0, 0, 0, 0);
	layout->setSpacing(2);

	auto *bar = new QHBoxLayout();
	bar->setContentsMargins(4, 0, 4, 0);
	bar->setSpacing(4);

	title = new QLabel(QString::fromUtf8(obs_module_text("Led.Title")), this);
	title->setStyleSheet("font-weight: bold;");
	bar->addWidget(title);
	bar->addStretch(1);

	const char *keys[3] = {"Led.Mode.StudioLed", "Led.Mode.LedOnly", "Led.Mode.StudioOnly"};
	for (int i = 0; i < 3; i++) {
		auto *b = new QPushButton(QString::fromUtf8(obs_module_text(keys[i])), this);
		b->setCheckable(true);
		b->setFocusPolicy(Qt::NoFocus);
		std::string mode = kModes[i];
		auto set = actions.setWorkspace;
		connect(b, &QPushButton::clicked, this, [set, mode]() {
			if (set)
				set(mode);
		});
		bar->addWidget(b);
		modeButtons[i] = b;
	}

	outputButton = new QPushButton(QString::fromUtf8(obs_module_text("Led.Output.Open")), this);
	outputButton->setFocusPolicy(Qt::NoFocus);
	auto toggle = actions.toggleOutput;
	connect(outputButton, &QPushButton::clicked, this, [toggle]() {
		if (toggle)
			toggle();
	});
	bar->addWidget(outputButton);

	auto *controls = new QPushButton(QString::fromUtf8(obs_module_text("Led.Controls")), this);
	controls->setFocusPolicy(Qt::NoFocus);
	auto open = actions.openControls;
	connect(controls, &QPushButton::clicked, this, [open]() {
		if (open)
			open();
	});
	bar->addWidget(controls);

	layout->addLayout(bar);
	layout->addWidget(new LedView(this), 1);
}

void LedPanel::SetWorkspace(const std::string &mode)
{
	for (int i = 0; i < 3; i++)
		modeButtons[i]->setChecked(mode == kModes[i]);
}

void LedPanel::SetOutputOpen(bool open)
{
	outputButton->setText(QString::fromUtf8(obs_module_text(open ? "Led.Output.Close" : "Led.Output.Open")));
}

void LedPanel::SetCanvasLabel(uint32_t width, uint32_t height)
{
	title->setText(QString::fromUtf8(obs_module_text("Led.Title")) + QStringLiteral("  %1×%2").arg(width).arg(height));
}

/* ------------------------------------------------------------------------- */
/* Projector */

namespace {

class Projector : public LedView {
public:
	Projector() : LedView(nullptr, Qt::Window)
	{
		setAttribute(Qt::WA_DeleteOnClose);
		setWindowTitle(QString::fromUtf8(obs_module_text("Led.Output.WindowTitle")));
		setContextMenuPolicy(Qt::CustomContextMenu);
		connect(this, &QWidget::customContextMenuRequested, this, [this](const QPoint &pos) {
			QMenu menu(this);
			menu.addAction(QString::fromUtf8(obs_module_text("Led.Output.Close")), this,
				       [this]() { close(); });
			menu.exec(mapToGlobal(pos));
		});
	}

protected:
	void keyPressEvent(QKeyEvent *event) override
	{
		if (event->key() == Qt::Key_Escape)
			close();
		else
			LedView::keyPressEvent(event);
	}
};

QPointer<Projector> g_projector;
int g_projectorMonitor = -1;

} // namespace

bool OpenProjector(int monitor)
{
	CloseProjector();

	QList<QScreen *> screens = QGuiApplication::screens();
	if (monitor >= (int)screens.size())
		return false;

	auto *p = new Projector();
	g_projector = p;
	g_projectorMonitor = monitor;

	if (monitor >= 0) {
		QScreen *screen = screens[monitor];
		p->setWindowFlags(Qt::Window | Qt::FramelessWindowHint | Qt::WindowStaysOnTopHint);
		p->setCursor(Qt::BlankCursor);
		/* pick the screen before the window first shows: moving a shown
		 * window to another screen gives it a new native window, and the
		 * output kept drawing into the old one (a blank LED screen) */
		p->winId();
		if (p->windowHandle())
			p->windowHandle()->setScreen(screen);
		p->setGeometry(screen->geometry());
		p->showFullScreen();
	} else {
		uint32_t w, h;
		CanvasSize(w, h);
		p->resize((int)(w / 2), (int)(h / 2));
		p->show();
	}

	obs_data_t *proj = obs_data_create();
	obs_data_set_int(proj, "monitor", monitor);
	obs_data_set_bool(proj, "open", true);
	obs_data_set_obj(Config(), "projector", proj);
	obs_data_release(proj);
	ConfigSaveSoon();
	return true;
}

void CloseProjector()
{
	if (g_projector) {
		Projector *p = g_projector;
		g_projector = nullptr;
		p->close();
	}
}

bool ProjectorOpen()
{
	return !g_projector.isNull();
}

int ProjectorMonitor()
{
	return g_projectorMonitor;
}

} // namespace led
