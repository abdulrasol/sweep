//! The Mac shell around the app: glass windows, app menus, and the menu bar icon with
//! its panel (PLAN 4.16 and 4.19).
//!
//! Nothing in this file removes files. Menus and the panel only open the main window and
//! tell it which screen to show; removal starts there, after the user confirms it.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, Rect, Theme, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry,
};
use tauri_plugin_liquid_glass::{LiquidGlassConfig, LiquidGlassExt};

pub const MAIN: &str = "main";
const PANEL: &str = "panel";
const TRAY: &str = "sweep-tray";
/// Sent to the main window with one of `ACTIONS`.
const ACTION_EVENT: &str = "shell-action";
const PANEL_WIDTH: f64 = 348.0;
const PANEL_RADIUS: f64 = 24.0;
const TITLE_REFRESH: Duration = Duration::from_secs(60);
/// A click on the icon first takes focus from an open panel, which hides it. Without this
/// pause the same click would open it again.
const REOPEN_PAUSE: Duration = Duration::from_millis(300);

/// Everything a menu or the panel may ask the main window to do.
const ACTIONS: &[&str] = &[
    "about",
    "updates",
    "settings",
    "choose-folder",
    "rescan",
    "select-safe",
    "clear-selection",
    "find",
    "remove-selected",
    "scan",
    "review",
    "large",
    "chats",
    "uninstall",
    "map",
    "history",
    "toggle-theme",
    "website",
    "open",
];

#[derive(Default)]
pub struct ShellState {
    tray_on: AtomicBool,
    panel_hidden_at: Mutex<Option<Instant>>,
}

/// Only the main window may remove files, whatever another window asks for.
pub fn may_remove(window_label: &str) -> bool {
    window_label == MAIN
}

fn is_action(name: &str) -> bool {
    ACTIONS.contains(&name)
}

/// Free space as shown next to the menu bar icon: whole gigabytes, decimal like Finder.
fn space_label(bytes: u64) -> String {
    match bytes {
        b if b >= 1_000_000_000_000 => format!("{:.1} TB", b as f64 / 1e12),
        b if b >= 1_000_000_000 => format!("{:.0} GB", b as f64 / 1e9),
        b => format!("{:.0} MB", b as f64 / 1e6),
    }
}

/// Left edge of the panel: centred under the icon and kept inside the screen.
fn panel_x(icon_x: f64, icon_w: f64, panel_w: f64, screen_x: f64, screen_w: f64, gap: f64) -> f64 {
    let centred = icon_x + icon_w / 2.0 - panel_w / 2.0;
    let max = screen_x + screen_w - panel_w - gap;
    centred.min(max).max(screen_x + gap)
}

// ----- Windows -----------------------------------------------------------------

/// Puts system glass behind a window. Older macOS versions get the ordinary blur.
fn apply_glass(window: &WebviewWindow, corner_radius: f64) {
    let config = LiquidGlassConfig {
        corner_radius,
        ..Default::default()
    };
    if let Err(e) = window.liquid_glass().set_effect(window, config) {
        eprintln!("Sweep: no glass effect for {}: {e}", window.label());
    }
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn hide_panel(app: &AppHandle) {
    let Some(panel) = app.get_webview_window(PANEL) else {
        return;
    };
    if panel.is_visible().unwrap_or(false) {
        let _ = panel.hide();
        if let Ok(mut at) = app.state::<ShellState>().panel_hidden_at.lock() {
            *at = Some(Instant::now());
        }
    }
}

fn panel_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    if let Some(panel) = app.get_webview_window(PANEL) {
        return Ok(panel);
    }
    let builder = WebviewWindowBuilder::new(app, PANEL, WebviewUrl::App("index.html".into()))
        .title("Sweep")
        .inner_size(PANEL_WIDTH, 560.0)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .transparent(true);
    let panel = builder.build()?;
    if let Some(main) = app.get_webview_window(MAIN) {
        let _ = panel.set_theme(main.theme().ok());
    }
    apply_glass(&panel, PANEL_RADIUS);
    Ok(panel)
}

fn toggle_panel(app: &AppHandle, icon: Rect) {
    let open = app
        .get_webview_window(PANEL)
        .is_some_and(|p| p.is_visible().unwrap_or(false));
    if open {
        hide_panel(app);
        return;
    }
    let just_hidden = app
        .state::<ShellState>()
        .panel_hidden_at
        .lock()
        .ok()
        .and_then(|at| *at)
        .is_some_and(|at| at.elapsed() < REOPEN_PAUSE);
    if just_hidden {
        return;
    }

    let panel = match panel_window(app) {
        Ok(panel) => panel,
        Err(e) => {
            // The icon must never be a dead end: fall back to the main window.
            eprintln!("Sweep: could not open the menu bar panel: {e}");
            show_main(app);
            return;
        }
    };
    let icon_at = icon.position.to_physical::<f64>(1.0);
    let icon_size = icon.size.to_physical::<f64>(1.0);
    let monitor = app
        .available_monitors()
        .unwrap_or_default()
        .into_iter()
        .find(|m| {
            let left = f64::from(m.position().x);
            icon_at.x >= left && icon_at.x < left + f64::from(m.size().width)
        });
    let y = icon_at.y + icon_size.height;
    let x = match monitor {
        Some(m) => panel_x(
            icon_at.x,
            icon_size.width,
            PANEL_WIDTH * m.scale_factor(),
            f64::from(m.position().x),
            f64::from(m.size().width),
            8.0 * m.scale_factor(),
        ),
        None => icon_at.x,
    };
    let _ = panel.set_position(PhysicalPosition::new(x, y));
    let _ = panel.show();
    let _ = panel.set_focus();
}

/// Closing the main window keeps Sweep in the menu bar while its icon is on, like other
/// menu bar apps. Without the icon the app quits, so it never runs out of sight.
pub fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    let app = window.app_handle();
    match (window.label(), event) {
        (MAIN, WindowEvent::CloseRequested { api, .. }) => {
            if app.state::<ShellState>().tray_on.load(Ordering::Relaxed) {
                api.prevent_close();
                let _ = window.hide();
            } else {
                app.exit(0);
            }
        }
        (PANEL, WindowEvent::Focused(false)) => hide_panel(app),
        _ => {}
    }
}

// ----- Menus -------------------------------------------------------------------

/// Shows the main window and hands it an action.
fn dispatch(app: &AppHandle, action: &str) {
    if !is_action(action) {
        return;
    }
    hide_panel(app);
    show_main(app);
    if let Err(e) = app.emit_to(MAIN, ACTION_EVENT, action) {
        eprintln!("Sweep: could not send {action} to the window: {e}");
    }
}

fn build_menu(app: &AppHandle, labels: &HashMap<String, String>) -> tauri::Result<Menu<Wry>> {
    let text = |key: &str| labels.get(key).cloned().unwrap_or_else(|| key.to_string());
    let item = |id: &str, keys: Option<&str>| {
        MenuItem::with_id(app, id, text(&format!("menu.{id}")), true, keys)
    };
    let line = || PredefinedMenuItem::separator(app);
    let native = |key: &str| Some(text(&format!("menu.{key}")));

    let sweep = Submenu::with_items(
        app,
        "Sweep",
        true,
        &[
            &item("about", None)?,
            &item("updates", None)?,
            &line()?,
            &item("settings", Some("CmdOrCtrl+,"))?,
            &line()?,
            &PredefinedMenuItem::hide(app, native("hide").as_deref())?,
            &PredefinedMenuItem::hide_others(app, native("hide-others").as_deref())?,
            &line()?,
            &PredefinedMenuItem::quit(app, native("quit").as_deref())?,
        ],
    )?;
    let file = Submenu::with_items(
        app,
        text("menu.file"),
        true,
        &[
            &item("choose-folder", Some("CmdOrCtrl+O"))?,
            &item("rescan", Some("CmdOrCtrl+R"))?,
            &line()?,
            &PredefinedMenuItem::close_window(app, native("close").as_deref())?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        text("menu.edit"),
        true,
        &[
            // Without these, copy and paste do not work in the app's text fields.
            &PredefinedMenuItem::undo(app, native("undo").as_deref())?,
            &PredefinedMenuItem::redo(app, native("redo").as_deref())?,
            &line()?,
            &PredefinedMenuItem::cut(app, native("cut").as_deref())?,
            &PredefinedMenuItem::copy(app, native("copy").as_deref())?,
            &PredefinedMenuItem::paste(app, native("paste").as_deref())?,
            &PredefinedMenuItem::select_all(app, native("select-all").as_deref())?,
            &line()?,
            &item("select-safe", Some("CmdOrCtrl+Shift+A"))?,
            &item("clear-selection", Some("CmdOrCtrl+Shift+D"))?,
            &item("find", Some("CmdOrCtrl+F"))?,
            &line()?,
            // No shortcut on purpose: ⌘⌫ is also "delete to start of line" while typing.
            &item("remove-selected", None)?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        text("menu.view"),
        true,
        &[
            &item("scan", Some("CmdOrCtrl+1"))?,
            &item("review", Some("CmdOrCtrl+2"))?,
            &item("large", Some("CmdOrCtrl+3"))?,
            &item("chats", Some("CmdOrCtrl+4"))?,
            &item("uninstall", Some("CmdOrCtrl+5"))?,
            &item("map", Some("CmdOrCtrl+6"))?,
            &item("history", Some("CmdOrCtrl+7"))?,
            &line()?,
            &item("toggle-theme", None)?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        text("menu.window"),
        true,
        &[
            &PredefinedMenuItem::minimize(app, native("minimize").as_deref())?,
            &PredefinedMenuItem::maximize(app, native("zoom").as_deref())?,
        ],
    )?;
    let help = Submenu::with_items(app, text("menu.help"), true, &[&item("website", None)?])?;
    Menu::with_items(app, &[&sweep, &file, &edit, &view, &window, &help])
}

/// Builds the app menus from the interface language's texts.
#[tauri::command]
pub fn set_app_menu(app: AppHandle, labels: HashMap<String, String>) -> Result<(), String> {
    // Other systems draw menus inside the window, over the app's own header.
    if !cfg!(target_os = "macos") {
        return Ok(());
    }
    build_menu(&app, &labels)
        .and_then(|menu| app.set_menu(menu).map(|_| ()))
        .map_err(|e| format!("Could not set the menus: {e}"))
}

// ----- Menu bar icon -----------------------------------------------------------

fn refresh_title(app: &AppHandle) {
    if !app.state::<ShellState>().tray_on.load(Ordering::Relaxed) {
        return;
    }
    if let Some(tray) = app.tray_by_id(TRAY) {
        let (_, free) = crate::home_disk_space();
        if free > 0 {
            let _ = tray.set_title(Some(space_label(free)));
        }
    }
}

/// Shows or hides the menu bar icon. It exists only on macOS. Not async: macOS only
/// allows the icon to be made on the main thread, where plain commands run.
#[tauri::command]
pub fn set_menu_bar_icon(app: AppHandle, visible: bool) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Ok(());
    }
    let failed = |e: tauri::Error| format!("Could not change the menu bar icon: {e}");
    match app.tray_by_id(TRAY) {
        Some(tray) => tray.set_visible(visible).map_err(failed)?,
        None if visible => {
            TrayIconBuilder::with_id(TRAY)
                .icon(tauri::include_image!("icons/tray.png"))
                .icon_as_template(true)
                .tooltip("Sweep")
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        rect,
                        ..
                    } = event
                    {
                        toggle_panel(tray.app_handle(), rect);
                    }
                })
                .build(&app)
                .map_err(failed)?;
        }
        None => {}
    }
    app.state::<ShellState>()
        .tray_on
        .store(visible, Ordering::Relaxed);
    if visible {
        refresh_title(&app);
    } else {
        hide_panel(&app);
    }
    Ok(())
}

/// A click inside the panel: open a screen of the main window, or quit.
#[tauri::command]
pub fn panel_action(app: AppHandle, action: String) -> Result<(), String> {
    if action == "quit" {
        app.exit(0);
        return Ok(());
    }
    if !is_action(&action) {
        return Err("Unknown action.".to_string());
    }
    dispatch(&app, &action);
    Ok(())
}

/// Fits the panel window to its content.
#[tauri::command]
pub fn resize_panel(app: AppHandle, height: f64) -> Result<(), String> {
    let Some(panel) = app.get_webview_window(PANEL) else {
        return Ok(());
    };
    if !height.is_finite() {
        return Err("Unknown panel size.".to_string());
    }
    panel
        .set_size(LogicalSize::new(PANEL_WIDTH, height.clamp(200.0, 900.0)))
        .map_err(|e| format!("Could not resize the panel: {e}"))
}

/// Makes the system glass and window buttons follow the theme chosen in Sweep.
#[tauri::command]
pub fn set_window_theme(app: AppHandle, dark: bool) -> Result<(), String> {
    let theme = if dark { Theme::Dark } else { Theme::Light };
    for window in app.webview_windows().values() {
        window
            .set_theme(Some(theme))
            .map_err(|e| format!("Could not change the window theme: {e}"))?;
    }
    Ok(())
}

pub fn setup(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        apply_glass(&window, 0.0);
    }
    app.on_menu_event(|app, event| dispatch(app, event.id().as_ref()));
    let handle = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(TITLE_REFRESH);
        refresh_title(&handle);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_main_window_may_remove_files() {
        assert!(may_remove(MAIN));
        assert!(!may_remove(PANEL));
        assert!(!may_remove(""));
    }

    #[test]
    fn menus_and_the_panel_have_no_removal_action() {
        assert!(is_action("review"));
        // This one opens the confirmation dialog in the main window.
        assert!(is_action("remove-selected"));
        assert!(!is_action("cleanup_item"));
        assert!(!is_action("quit"));
        assert!(!is_action(""));
    }

    #[test]
    fn free_space_is_short_and_decimal() {
        assert_eq!(space_label(48_200_000_000), "48 GB");
        assert_eq!(space_label(1_250_000_000_000), "1.2 TB");
        assert_eq!(space_label(740_000_000), "740 MB");
    }

    #[test]
    fn panel_stays_on_the_screen() {
        // Centred under the icon.
        assert_eq!(panel_x(700.0, 40.0, 340.0, 0.0, 1440.0, 8.0), 550.0);
        // Icon near the right edge.
        assert_eq!(panel_x(1400.0, 40.0, 340.0, 0.0, 1440.0, 8.0), 1092.0);
        // Second screen to the left of the main one.
        assert_eq!(panel_x(-1440.0, 40.0, 340.0, -1440.0, 1440.0, 8.0), -1432.0);
    }
}
