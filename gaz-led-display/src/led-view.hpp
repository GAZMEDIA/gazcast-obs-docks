/*
GAZ LED Display for OBS
Copyright (C) 2026 GAZ Media

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.
*/

#pragma once

#include <obs.h>

#include <QWidget>

#include <functional>
#include <string>

class QLabel;
class QPushButton;

namespace led {

/* Draws the LED canvas, letterboxed, the way OBS draws its own Preview. */
class LedView : public QWidget {
public:
	explicit LedView(QWidget *parent = nullptr, Qt::WindowFlags flags = Qt::WindowFlags());
	~LedView() override;

	QPaintEngine *paintEngine() const override { return nullptr; }

protected:
	void paintEvent(QPaintEvent *event) override;
	void resizeEvent(QResizeEvent *event) override;
	void showEvent(QShowEvent *event) override;
	bool event(QEvent *event) override;

	void CreateDisplay();
	void DestroyDisplay();
	QSize PixelSize() const;

private:
	static void Draw(void *param, uint32_t cx, uint32_t cy);
	obs_display_t *display = nullptr;
	bool hookedWindow = false;
};

/* The LED Wall box that sits beside OBS's Preview and Program: a title row
 * with the workspace modes and the output button, and the live LED canvas. */
class LedPanel : public QWidget {
public:
	struct Actions {
		std::function<void(const std::string &)> setWorkspace;
		std::function<void()> toggleOutput;
		std::function<void()> openControls;
	};

	LedPanel(const Actions &actions, QWidget *parent = nullptr);

	void SetWorkspace(const std::string &mode);
	void SetOutputOpen(bool open);
	void SetCanvasLabel(uint32_t width, uint32_t height);

private:
	QLabel *title = nullptr;
	QPushButton *modeButtons[3] = {};
	QPushButton *outputButton = nullptr;
};

/* The LED output: a borderless full-screen window on the LED processor's
 * monitor (or a normal window when monitor < 0). */
bool OpenProjector(int monitor);
void CloseProjector();
bool ProjectorOpen();
int ProjectorMonitor();

} // namespace led
