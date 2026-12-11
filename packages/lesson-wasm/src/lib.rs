mod json;
mod lesson;
mod out;
mod prompt;

use nomi_board::Point;
use nomi_lesson::{
    camera_policy, default_mode, run, Camera, CameraMode, CameraTune, PersonState, ReplayModel,
    Report, Script, SessionKind, Signals,
};
use serde_json::json;
use wasm_bindgen::prelude::*;

use json::{named, parse, write};

pub use lesson::Lesson;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console)]
    fn error(message: &str);
}

#[wasm_bindgen(start)]
fn start() {
    std::panic::set_hook(Box::new(|info| error(&info.to_string())));
}

fn model(fixtures: &str) -> Result<ReplayModel, JsError> {
    let files: Vec<(String, String)> = parse(fixtures)?;
    Ok(ReplayModel::new(
        files
            .iter()
            .map(|(kind, text)| (kind.as_str(), text.as_str())),
    ))
}

#[wasm_bindgen]
pub fn run_script(script: &str, fixtures_json: &str) -> Result<String, JsError> {
    let script = Script::parse(script).map_err(|e| JsError::new(&e.to_string()))?;
    write(&run(&script, model(fixtures_json)?))
}

#[wasm_bindgen]
pub struct Replay(ReplayModel);

#[wasm_bindgen]
impl Replay {
    #[wasm_bindgen(constructor)]
    pub fn new(fixtures: &str) -> Result<Replay, JsError> {
        Ok(Replay(model(fixtures)?))
    }

    pub fn reply(&mut self, brief: &str) -> Result<String, JsError> {
        write(&self.0.reply(&parse(brief)?))
    }
}

#[wasm_bindgen]
pub fn camera(signals: &str, person: &str, mode: &str) -> Result<String, JsError> {
    let signals: Signals = parse(signals)?;
    let person: PersonState = named(person)?;
    let mode: CameraMode = named(mode)?;
    let camera: Camera = camera_policy(&signals, person, mode, &CameraTune::default());
    write(&camera)
}

#[wasm_bindgen]
pub fn circle(circle: &str, report: Option<String>) -> Result<String, JsError> {
    let circle: Vec<[f64; 2]> = parse(circle)?;
    let circle: Vec<Point> = circle.into_iter().map(|[x, y]| Point::new(x, y)).collect();
    let report = report.and_then(|r| Report::parse(&r).ok());
    let found = nomi_lesson::circle(&circle, report.as_ref());
    write(&json!({
        "hit": found
            .hit
            .map(|h| json!({ "thing": h.thing, "part": h.part, "label": h.label, "area": h.area })),
        "area": found.area,
        "question": found.question,
        "near": found.near,
    }))
}

#[wasm_bindgen]
pub fn picture_needs(action: &str) -> Result<String, JsError> {
    let action: serde_json::Value = parse(action)?;
    let needs: Vec<_> = nomi_lesson::needs_of_action(&action)
        .into_iter()
        .map(|n| json!({ "what": n.what, "name": n.name, "parts": n.parts }))
        .collect();
    write(&needs)
}

#[wasm_bindgen]
pub fn camera_tune() -> Result<String, JsError> {
    write(&CameraTune::default())
}

#[wasm_bindgen]
pub fn speeds() -> Result<String, JsError> {
    write(&nomi_lesson::LESSON_SPEEDS)
}

#[wasm_bindgen(js_name = default_mode)]
pub fn default_mode_for(session: &str, stage: &str) -> Result<String, JsError> {
    let session: SessionKind = named(session)?;
    write(&default_mode(session, stage))
}
