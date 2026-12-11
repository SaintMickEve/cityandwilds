// City and Wilds Info desktop app.
// The whole app is the website's front end (desktop/dist). Word and Excel files
// are built in JavaScript (assets/js/offline.js), so the Rust side only needs
// the Save dialog, writing the chosen file, and opening outside links.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error while running City and Wilds Info");
}
