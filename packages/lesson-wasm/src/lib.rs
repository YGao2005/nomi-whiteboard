use nomi_lesson::{ReplayModel, Script, run};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console)]
    fn error(message: &str);
}

#[wasm_bindgen(start)]
fn start() {
    std::panic::set_hook(Box::new(|info| error(&info.to_string())));
}

#[wasm_bindgen]
pub fn run_script(script: &str, fixtures_json: &str) -> Result<String, JsError> {
    let script = Script::parse(script).map_err(|e| JsError::new(&e.to_string()))?;
    let files: Vec<(String, String)> =
        serde_json::from_str(fixtures_json).map_err(|e| JsError::new(&e.to_string()))?;
    let model = ReplayModel::new(files.iter().map(|(kind, text)| (kind.as_str(), text.as_str())));
    serde_json::to_string(&run(&script, model)).map_err(|e| JsError::new(&e.to_string()))
}
