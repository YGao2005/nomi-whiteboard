use nomi_lesson::{Brief, Effect, Event, Lane, Mark, Millis, ModelRequest, TurnId};
use serde::Serialize;
use serde_json::Value;

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Out {
    Step {
        event: Event,
        lane: Lane,
        session: String,
        t: Millis,
    },
    Action {
        turn: TurnId,
        mark: Mark,
        json: String,
    },
    Call {
        turn: TurnId,
        brief: Brief,
        request: ModelRequest,
        chat: Option<Value>,
    },
    Effect(Effect),
}
