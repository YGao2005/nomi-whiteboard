use nomi_lesson::{Brief, Effect, Event, Lane, Mark, Millis, ModelRequest, TurnId};
use serde::Serialize;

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
        chat: Option<Chat>,
    },
    Effect(Effect),
}

#[derive(Serialize)]
pub struct Chat {
    pub role: String,
    pub system: String,
    pub user: String,
}
