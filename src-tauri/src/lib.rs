use base64::Engine;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use walkdir::WalkDir;

const BOOK_EXTS: &[&str] = &["pdf", "epub", "zip", "cbz", "txt"];
const IMG_EXTS: &[&str] = &["jpg", "jpeg", "jfif", "png", "bmp", "gif", "webp", "avif"];

fn ext_of(p: &Path) -> String {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default()
}

fn mtime_ms(md: &fs::Metadata) -> u64 {
    md.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn skip_name(name: &str) -> bool {
    name.starts_with('.')
        || name == "__MACOSX"
        || name.eq_ignore_ascii_case("$RECYCLE.BIN")
        || name.eq_ignore_ascii_case("System Volume Information")
}

fn rel_dir(root: &Path, p: &Path) -> String {
    p.strip_prefix(root)
        .map(|r| r.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default()
}

#[derive(Serialize, Clone)]
struct Entry {
    path: String,
    name: String,
    kind: String,
    dir: String,
    size: u64,
    mtime: u64,
    count: u32,
}

#[derive(Serialize)]
struct ImageFile {
    path: String,
    name: String,
    size: u64,
}

fn scan(root: &str) -> Result<Vec<Entry>, String> {
    let rootp = PathBuf::from(root);
    if !rootp.is_dir() {
        return Err(format!("フォルダが見つかりません: {root}"));
    }
    let mut out: Vec<Entry> = Vec::new();
    // directory -> (count, total size, newest mtime)
    let mut img_dirs: HashMap<PathBuf, (u32, u64, u64)> = HashMap::new();
    let walker = WalkDir::new(&rootp)
        .max_depth(10)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !skip_name(&e.file_name().to_string_lossy()));
    for e in walker.flatten() {
        if out.len() > 50_000 {
            break;
        }
        if !e.file_type().is_file() {
            continue;
        }
        let p = e.path();
        let ext = ext_of(p);
        let md = match e.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        if BOOK_EXTS.contains(&ext.as_str()) {
            out.push(Entry {
                path: p.to_string_lossy().to_string(),
                name: p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
                kind: if ext == "cbz" { "zip".into() } else { ext.clone() },
                dir: p.parent().map(|d| rel_dir(&rootp, d)).unwrap_or_default(),
                size: md.len(),
                mtime: mtime_ms(&md),
                count: 0,
            });
        } else if IMG_EXTS.contains(&ext.as_str()) {
            if let Some(d) = p.parent() {
                let v = img_dirs.entry(d.to_path_buf()).or_insert((0, 0, 0));
                v.0 += 1;
                v.1 += md.len();
                v.2 = v.2.max(mtime_ms(&md));
            }
        }
    }
    for (d, (count, size, mtime)) in img_dirs {
        out.push(Entry {
            path: d.to_string_lossy().to_string(),
            name: d
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| d.to_string_lossy().to_string()),
            kind: "images".into(),
            dir: d.parent().map(|p| rel_dir(&rootp, p)).unwrap_or_default(),
            size,
            mtime,
            count,
        });
    }
    Ok(out)
}

#[tauri::command]
async fn scan_library(root: String) -> Result<Vec<Entry>, String> {
    tauri::async_runtime::spawn_blocking(move || scan(&root))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_images(dir: String) -> Result<Vec<ImageFile>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut v = Vec::new();
        for e in fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
            let p = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            if skip_name(&name) || !p.is_file() || !IMG_EXTS.contains(&ext_of(&p).as_str()) {
                continue;
            }
            let size = e.metadata().map(|m| m.len()).unwrap_or(0);
            v.push(ImageFile { path: p.to_string_lossy().to_string(), name, size });
        }
        Ok(v)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_file(path: String) -> Result<tauri::ipc::Response, String> {
    let data = tauri::async_runtime::spawn_blocking(move || fs::read(&path))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("ファイルを読めません: {e}"))?;
    Ok(tauri::ipc::Response::new(data))
}


/* ---------- archives & partial reads (avoid loading whole files into the UI) ---------- */
type Archive = zip::ZipArchive<std::io::BufReader<fs::File>>;
static ARCHIVES: Mutex<Vec<(String, Archive)>> = Mutex::new(Vec::new());

fn with_archive<T>(path: &str, f: impl FnOnce(&mut Archive) -> Result<T, String>) -> Result<T, String> {
    let mut cache = ARCHIVES.lock().map_err(|e| e.to_string())?;
    let pos = cache.iter().position(|(p, _)| p == path);
    let idx = match pos {
        Some(i) => i,
        None => {
            let file = fs::File::open(path).map_err(|e| format!("ファイルを開けません: {e}"))?;
            let ar = zip::ZipArchive::new(std::io::BufReader::new(file)).map_err(|e| format!("ZIPを読めません: {e}"))?;
            if cache.len() >= 4 {
                cache.remove(0);
            }
            cache.push((path.to_string(), ar));
            cache.len() - 1
        }
    };
    f(&mut cache[idx].1)
}

fn decode_name(raw: &[u8]) -> String {
    match std::str::from_utf8(raw) {
        Ok(s) => s.to_string(),
        Err(_) => encoding_rs::SHIFT_JIS.decode(raw).0.into_owned(),
    }
}

#[derive(Serialize)]
struct ZipEntry {
    i: usize,
    name: String,
    size: u64,
    dir: bool,
}

#[tauri::command]
async fn zip_list(path: String) -> Result<Vec<ZipEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        // reopen so a changed file is not served from a stale cache
        if let Ok(mut c) = ARCHIVES.lock() {
            c.retain(|(p, _)| p != &path);
        }
        with_archive(&path, |ar| {
            let mut v = Vec::with_capacity(ar.len());
            for i in 0..ar.len() {
                let f = ar.by_index_raw(i).map_err(|e| e.to_string())?;
                v.push(ZipEntry { i, name: decode_name(f.name_raw()), size: f.size(), dir: f.is_dir() });
            }
            Ok(v)
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn zip_read(path: String, index: usize) -> Result<tauri::ipc::Response, String> {
    let data = tauri::async_runtime::spawn_blocking(move || {
        with_archive(&path, |ar| {
            let mut f = ar.by_index(index).map_err(|e| format!("ZIP内のファイルを読めません: {e}"))?;
            let mut buf = Vec::with_capacity(f.size() as usize);
            f.read_to_end(&mut buf).map_err(|e| e.to_string())?;
            Ok(buf)
        })
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(data))
}

#[tauri::command]
async fn read_range(path: String, offset: u64, length: u64) -> Result<tauri::ipc::Response, String> {
    let data = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let mut f = fs::File::open(&path).map_err(|e| e.to_string())?;
        f.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
        let mut buf = vec![0u8; length as usize];
        let mut got = 0;
        while got < buf.len() {
            let n = f.read(&mut buf[got..]).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            got += n;
        }
        buf.truncate(got);
        Ok(buf)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(data))
}

#[derive(Serialize)]
struct FileStat {
    exists: bool,
    is_dir: bool,
    size: u64,
    mtime: u64,
}

#[tauri::command]
fn stat_path(path: String) -> FileStat {
    match fs::metadata(&path) {
        Ok(m) => FileStat { exists: true, is_dir: m.is_dir(), size: m.len(), mtime: mtime_ms(&m) },
        Err(_) => FileStat { exists: false, is_dir: false, size: 0, mtime: 0 },
    }
}

fn data_file(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d.join("bookview-data.json"))
}

/* ---------- shared data store: one copy for all windows, changes broadcast to every window ---------- */
struct StoreState {
    data: Mutex<Option<serde_json::Value>>,
    books_open: Mutex<HashMap<String, Vec<String>>>,
}

fn empty_store() -> serde_json::Value {
    serde_json::json!({"books": {}, "prefs": {}, "folders": []})
}

fn ensure_loaded(app: &AppHandle, st: &StoreState) -> Result<(), String> {
    let mut g = st.data.lock().map_err(|e| e.to_string())?;
    if g.is_none() {
        let f = data_file(app)?;
        let v = fs::read_to_string(&f)
            .ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            .filter(|v| v.is_object())
            .unwrap_or_else(empty_store);
        *g = Some(v);
    }
    Ok(())
}

fn write_store(app: &AppHandle, v: &serde_json::Value) -> Result<(), String> {
    let f = data_file(app)?;
    let tmp = f.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_string(v).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &f).map_err(|e| e.to_string())
}

#[tauri::command]
fn store_load(app: AppHandle, st: tauri::State<'_, StoreState>) -> Result<Option<String>, String> {
    ensure_loaded(&app, &st)?;
    let g = st.data.lock().map_err(|e| e.to_string())?;
    Ok(g.as_ref().map(|v| v.to_string()))
}

#[derive(serde::Deserialize, Serialize, Clone)]
struct StoreOp {
    op: String,
    path: Vec<String>,
    #[serde(default)]
    value: serde_json::Value,
}

#[tauri::command]
async fn store_patch(app: AppHandle, window: tauri::Window, st: tauri::State<'_, StoreState>, ops: Vec<StoreOp>) -> Result<(), String> {
    ensure_loaded(&app, &st)?;
    let snapshot = {
        let mut g = st.data.lock().map_err(|e| e.to_string())?;
        let root = g.get_or_insert_with(empty_store);
        for op in &ops {
            if op.path.is_empty() {
                continue;
            }
            if op.path.len() == 1 {
                if op.op == "set" {
                    root[&op.path[0]] = op.value.clone();
                }
                continue;
            }
            let top = &op.path[0];
            if !root[top].is_object() {
                root[top] = serde_json::json!({});
            }
            let obj = root[top].as_object_mut().unwrap();
            if op.op == "del" {
                obj.remove(&op.path[1]);
            } else {
                obj.insert(op.path[1].clone(), op.value.clone());
            }
        }
        root.clone()
    };
    let app2 = app.clone();
    tauri::async_runtime::spawn_blocking(move || write_store(&app2, &snapshot))
        .await
        .map_err(|e| e.to_string())??;
    let _ = app.emit("store-changed", serde_json::json!({"from": window.label(), "ops": ops}));
    Ok(())
}

/* ---------- windows and which books each window has open ---------- */
#[tauri::command]
fn set_open_books(window: tauri::Window, st: tauri::State<'_, StoreState>, keys: Vec<String>) -> Result<(), String> {
    st.books_open.lock().map_err(|e| e.to_string())?.insert(window.label().to_string(), keys);
    Ok(())
}

#[tauri::command]
fn find_book(window: tauri::Window, st: tauri::State<'_, StoreState>, key: String) -> Result<Option<String>, String> {
    let g = st.books_open.lock().map_err(|e| e.to_string())?;
    Ok(g.iter()
        .find(|(label, keys)| label.as_str() != window.label() && keys.iter().any(|k| k == &key))
        .map(|(label, _)| label.clone()))
}

#[derive(Serialize)]
struct WinInfo {
    label: String,
    title: String,
}

#[tauri::command]
fn list_windows(app: AppHandle, window: tauri::Window) -> Vec<WinInfo> {
    app.webview_windows()
        .into_iter()
        .filter(|(l, _)| l.as_str() != window.label())
        .map(|(label, w)| WinInfo { title: w.title().unwrap_or_default(), label })
        .collect()
}

#[tauri::command]
fn focus_window(app: AppHandle, label: String) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.unminimize();
        w.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn send_to_window(app: AppHandle, label: String, event: String, payload: serde_json::Value) -> Result<(), String> {
    // every window's listener sees the event, so the payload names the window it is meant for
    let mut p = payload;
    if let Some(o) = p.as_object_mut() {
        o.insert("_to".into(), serde_json::Value::String(label.clone()));
    }
    app.emit_to(label.as_str(), event.as_str(), p).map_err(|e| e.to_string())
}

#[tauri::command]
fn my_label(window: tauri::Window) -> String {
    window.label().to_string()
}

#[tauri::command]
fn close_self(window: tauri::Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

static WIN_SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(1);

#[tauri::command]
async fn open_window(app: AppHandle, open: serde_json::Value, x: Option<f64>, y: Option<f64>) -> Result<String, String> {
    let n = WIN_SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let label = format!("w{n}");
    let q: String = open.to_string().bytes().map(|b| {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }
    }).collect();
    let mut b = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(format!("index.html?open={q}").into()))
        .title("BookView")
        .inner_size(1180.0, 820.0)
        .min_inner_size(640.0, 480.0)
        .disable_drag_drop_handler();
    if let (Some(x), Some(y)) = (x, y) {
        b = b.position((x - 120.0).max(0.0), (y - 20.0).max(0.0));
    }
    b.build().map_err(|e| e.to_string())?;
    Ok(label)
}

fn thumb_path(app: &AppHandle, key: &str) -> Result<PathBuf, String> {
    let safe: String = key.chars().filter(|c| c.is_ascii_alphanumeric()).take(64).collect();
    if safe.is_empty() {
        return Err("bad key".into());
    }
    let d = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("thumbs");
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d.join(format!("{safe}.jpg")))
}

// ---- page notes (stickies / ink): kept in the app data folder, one JSON file per book ----
fn note_path(app: &AppHandle, key: &str) -> Result<PathBuf, String> {
    let safe: String = key.chars().filter(|c| c.is_ascii_alphanumeric()).take(64).collect();
    if safe.is_empty() {
        return Err("bad key".into());
    }
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?.join("notes");
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d.join(format!("{safe}.json")))
}

// one folder only (never recursive): used to find the next / previous book next to the open one
#[derive(Serialize)]
struct DirEnt {
    name: String,
    is_dir: bool,
}

#[tauri::command]
fn list_dir(path: String) -> Result<Vec<DirEnt>, String> {
    let rd = fs::read_dir(&path).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
        out.push(DirEnt { name, is_dir });
    }
    Ok(out)
}

#[tauri::command]
fn note_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
    let p = note_path(&app, &key)?;
    match fs::read_to_string(&p) {
        Ok(s) => Ok(Some(s)),
        Err(_) => Ok(None),
    }
}

#[tauri::command]
fn note_put(app: AppHandle, key: String, json: String) -> Result<(), String> {
    let p = note_path(&app, &key)?;
    if json.is_empty() {
        let _ = fs::remove_file(&p);
        return Ok(());
    }
    let tmp = p.with_extension("tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &p).map_err(|e| e.to_string())
}

#[tauri::command]
fn notes_clear(app: AppHandle) -> Result<u32, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?.join("notes");
    let mut n = 0;
    if let Ok(rd) = fs::read_dir(&d) {
        for e in rd.flatten() {
            if fs::remove_file(e.path()).is_ok() {
                n += 1;
            }
        }
    }
    Ok(n)
}

#[tauri::command]
fn thumb_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
    let p = thumb_path(&app, &key)?;
    match fs::read(&p) {
        Ok(b) => Ok(Some(base64::engine::general_purpose::STANDARD.encode(b))),
        Err(_) => Ok(None),
    }
}

#[tauri::command]
fn thumb_put(app: AppHandle, key: String, b64: String) -> Result<(), String> {
    let p = thumb_path(&app, &key)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.as_bytes())
        .map_err(|e| e.to_string())?;
    fs::write(p, bytes).map_err(|e| e.to_string())
}

#[tauri::command]
fn thumbs_clear(app: AppHandle, prefix: String) -> Result<u32, String> {
    let d = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("thumbs");
    let mut n = 0;
    if let Ok(rd) = fs::read_dir(&d) {
        for e in rd.flatten() {
            if e.file_name().to_string_lossy().starts_with(&prefix) && fs::remove_file(e.path()).is_ok() {
                n += 1;
            }
        }
    }
    Ok(n)
}


#[tauri::command]
fn thumb_del(app: AppHandle, key: String) -> Result<(), String> {
    let p = thumb_path(&app, &key)?;
    let _ = fs::remove_file(p);
    Ok(())
}

static DIALOG_OPEN: AtomicBool = AtomicBool::new(false);

struct DialogGuard;
impl Drop for DialogGuard {
    fn drop(&mut self) {
        DIALOG_OPEN.store(false, Ordering::SeqCst);
    }
}

#[tauri::command]
async fn pick_folder(app: AppHandle) -> Option<String> {
    if DIALOG_OPEN.swap(true, Ordering::SeqCst) {
        return None;
    }
    let _guard = DialogGuard;
    let mut dlg = app.dialog().file().set_title("本のフォルダを選択");
    if let Some(w) = app.get_webview_window("main") {
        dlg = dlg.set_parent(&w);
    }
    dlg.blocking_pick_folder()
        .and_then(|p| p.into_path().ok())
        .map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
async fn pick_files(app: AppHandle) -> Vec<String> {
    if DIALOG_OPEN.swap(true, Ordering::SeqCst) {
        return Vec::new();
    }
    let _guard = DialogGuard;
    let mut dlg = app
        .dialog()
        .file()
        .set_title("本を開く")
        .add_filter("本・画像", &["pdf", "epub", "zip", "cbz", "txt", "jpg", "jpeg", "jfif", "png", "bmp", "gif", "webp", "avif"])
        .add_filter("すべてのファイル", &["*"]);
    if let Some(w) = app.get_webview_window("main") {
        dlg = dlg.set_parent(&w);
    }
    dlg.blocking_pick_files()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|p| p.into_path().ok())
        .map(|p| p.to_string_lossy().to_string())
        .collect()
}

#[tauri::command]
async fn move_file(src: String, dest_dir: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let src_p = PathBuf::from(&src);
        let dst_dir = PathBuf::from(&dest_dir);
        if !src_p.exists() {
            return Err(format!("移動元のファイルが見つかりません: {src}"));
        }
        if !dst_dir.is_dir() {
            return Err(format!("移動先フォルダが見つかりません: {dest_dir}"));
        }
        let fname = src_p.file_name().ok_or_else(|| "ファイル名を取得できません".to_string())?;
        let dst_p = dst_dir.join(fname);
        if src_p == dst_p {
            return Ok(dst_p.to_string_lossy().to_string());
        }
        if dst_p.exists() {
            return Err(format!("移動先に同名のファイルが既に存在します: {}", fname.to_string_lossy()));
        }
        if let Err(e) = fs::rename(&src_p, &dst_p) {
            if src_p.is_file() {
                fs::copy(&src_p, &dst_p).map_err(|ce| format!("移動に失敗しました: {ce}"))?;
                fs::remove_file(&src_p).map_err(|re| format!("元ファイルの削除に失敗しました: {re}"))?;
            } else {
                return Err(format!("フォルダの移動に失敗しました（別ドライブ間など）: {e}"));
            }
        }
        Ok(dst_p.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn delete_path(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(&path);
        if !p.exists() {
            return Err(format!("ファイルが見つかりません: {path}"));
        }
        trash::delete(&p).map_err(|e| format!("ゴミ箱への移動に失敗しました: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("invalid url".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn reveal_path(app: AppHandle, path: String) -> Result<(), String> {
    app.opener().reveal_item_in_dir(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_with_archiver(app: AppHandle, path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("ファイルが見つかりません".into());
    }
    let ext = ext_of(&p);
    let mut cands: Vec<(&str, PathBuf)> = Vec::new();
    for env_k in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
        if let Ok(base) = std::env::var(env_k) {
            cands.push(("Bandizip", PathBuf::from(&base).join("Bandizip").join("Bandizip.exe")));
        }
    }
    for env_k in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Ok(base) = std::env::var(env_k) {
            cands.push(("7-Zip", PathBuf::from(&base).join("7-Zip").join("7zFM.exe")));
        }
    }
    for (name, exe) in cands {
        if exe.is_file() {
            std::process::Command::new(&exe)
                .arg(&p)
                .spawn()
                .map_err(|e| format!("{name} を起動できませんでした: {e}"))?;
            return Ok(name.into());
        }
    }
    // Avoid infinite loop if .cbz is associated with BookView itself
    if ext == "zip" {
        app.opener()
            .open_path(&path, None::<&str>)
            .map_err(|e| format!("既定のアプリで開けませんでした: {e}"))?;
        return Ok("既定のアプリ".into());
    }
    Err("対応する解凍アプリが見つかりませんでした".into())
}

#[tauri::command]
fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
async fn download_and_run_installer(url: String) -> Result<(), String> {
    if !url.starts_with("https://github.com/nagamine-rgb/bookview/releases/download/") || !url.ends_with(".exe") {
        return Err("許可されていないURLです".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let fname = url.rsplit('/').next().unwrap_or("BookView-setup.exe");
        let safe: String = fname.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-' || *c == '_').collect();
        let dst = std::env::temp_dir().join(if safe.ends_with(".exe") { safe } else { "BookView-setup.exe".into() });
        let mut cmd = std::process::Command::new("curl.exe");
        cmd.args(["-fsSL", "-o", dst.to_string_lossy().as_ref(), &url]);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }
        let st = cmd.status().map_err(|e| format!("ダウンロードに失敗しました: {e}"))?;
        if !st.success() || !dst.exists() {
            return Err("インストーラーのダウンロードに失敗しました".into());
        }
        std::process::Command::new(&dst).spawn().map_err(|e| format!("インストーラーの起動に失敗しました: {e}"))?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn file_args(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-') && Path::new(a).exists())
        .cloned()
        .collect()
}

#[tauri::command]
fn initial_files() -> Vec<String> {
    let args: Vec<String> = std::env::args().collect();
    file_args(&args)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let files = file_args(&argv);
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            if !files.is_empty() {
                let target = if app.get_webview_window("main").is_some() { "main".to_string() } else { app.webview_windows().keys().next().cloned().unwrap_or_default() };
                let _ = app.emit_to(target.as_str(), "open-files", serde_json::json!({"_to": target, "files": files}));
            }
        }))
        .manage(StoreState { data: Mutex::new(None), books_open: Mutex::new(HashMap::new()) })
        .on_window_event(|w, ev| {
            if let tauri::WindowEvent::Destroyed = ev {
                let st = w.state::<StoreState>();
                if let Ok(mut g) = st.books_open.lock() {
                    g.remove(w.label());
                }
                let _ = w.app_handle().emit("windows-changed", ());
            }
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            scan_library,
            list_images,
            read_file,
            zip_list,
            zip_read,
            read_range,
            stat_path,
            store_load,
            store_patch,
            set_open_books,
            find_book,
            list_windows,
            focus_window,
            send_to_window,
            open_window,
            my_label,
            close_self,
            thumb_get,
            thumb_put,
            thumb_del,
            thumbs_clear,
            note_get,
            list_dir,
            note_put,
            notes_clear,
            pick_folder,
            pick_files,
            move_file,
            delete_path,
            open_url,
            reveal_path,
            open_with_archiver,
            app_version,
            download_and_run_installer,
            initial_files
        ])
        .run(tauri::generate_context!())
        .expect("error while running BookView");
}
