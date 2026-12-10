use std::collections::HashMap;

use nomi_board::{agent_view, Board, Rect};
use nomi_lesson::{
    build, step, At, Brief, Effect, Event, FakeLearner, Mark, Millis, PersonDiff, Plays, Report,
    Session, Source, State, Tune, TurnId,
};
use serde::Deserialize;
use wasm_bindgen::prelude::*;

use crate::json::{parse, write};
use crate::out::Out;

#[derive(Deserialize)]
struct Start {
    pace: Option<nomi_lesson::Pace>,
    #[serde(default)]
    learner: FakeLearner,
    #[serde(default)]
    sources: Vec<Source>,
    #[serde(default)]
    session_id: String,
}

#[derive(Deserialize)]
struct View {
    view: [f64; 4],
    focus: Option<[f64; 4]>,
}

fn rect([x, y, w, h]: [f64; 4]) -> Rect {
    Rect::new(x, y, x + w, y + h)
}

fn name<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|v| v.as_str().map(str::to_string))
        .unwrap_or_default()
}

fn session_name(session: &Session) -> String {
    match session {
        Session::Free => "free".into(),
        Session::Lesson(l) => name(&l.stage),
        Session::Lecture(l) => name(&l.phase),
        Session::Brainstorm(b) => name(&b.phase),
        Session::Interview(_) => "interview".into(),
    }
}

#[wasm_bindgen]
pub struct Lesson {
    state: State,
    learner: FakeLearner,
    sources: Vec<Source>,
    did: PersonDiff,
    early: HashMap<TurnId, PersonDiff>,
    plays: Plays,
    board: Board,
    view: (Rect, Option<Rect>),
}

#[wasm_bindgen]
impl Lesson {
    #[wasm_bindgen(constructor)]
    pub fn new(start: &str) -> Result<Lesson, JsError> {
        let start: Start = parse(start)?;
        let mut state = State::new(
            start.pace.unwrap_or(nomi_lesson::Pace::Now),
            Tune::default(),
        );
        state.session_id = start.session_id;
        Ok(Lesson {
            state,
            learner: start.learner,
            sources: start.sources,
            did: PersonDiff::default(),
            early: HashMap::new(),
            plays: Plays::default(),
            board: Board::default(),
            view: (rect([0.0, 0.0, 1280.0, 720.0]), None),
        })
    }

    pub fn set_view(&mut self, view: &str) -> Result<(), JsError> {
        let view: View = parse(view)?;
        self.view = (rect(view.view), view.focus.map(rect));
        Ok(())
    }

    pub fn event(&mut self, event: &str, now: f64) -> Result<String, JsError> {
        let event: Event = parse(event)?;
        let mut out = Vec::new();
        self.handle(event, now as Millis, &mut out);
        write(&out)
    }

    pub fn person_did(&mut self, diff: &str) -> Result<(), JsError> {
        self.did.merge(parse(diff)?);
        Ok(())
    }

    pub fn slide_report(&mut self, slide: &str, report: &str) -> bool {
        let Ok(report) = Report::parse(report) else {
            return false;
        };
        self.state.memory.reported(slide, &report)
    }

    pub fn has_ink(&self) -> bool {
        self.state.memory.view(&self.state.touched).has_ink()
    }

    pub fn slides(&self) -> Result<String, JsError> {
        write(&self.state.memory.slides().collect::<Vec<_>>())
    }

    pub fn fast_may_say(&self, text: &str) -> bool {
        self.state.fast_may_say(text)
    }

    pub fn snapshot(&self) -> Result<String, JsError> {
        write(&self.state)
    }

    pub fn tape_marks(&self, from: &str, to: Option<String>) -> Result<String, JsError> {
        let from: At = parse(from)?;
        let tape = &self.state.tape;
        let marks = match to {
            Some(to) => tape.between(from, parse(&to)?),
            None => tape.later(from),
        };
        write(&marks)
    }
}

impl Lesson {
    fn handle(&mut self, event: Event, now: Millis, out: &mut Vec<Out>) {
        let state = std::mem::replace(
            &mut self.state,
            State::new(nomi_lesson::Pace::Now, Tune::default()),
        );
        let (state, effects) = step(state, &event, now, &self.learner);
        self.state = state;
        out.push(Out::Step {
            session: session_name(&self.state.session),
            lane: self.state.lane.clone(),
            t: now,
            event: event.clone(),
        });
        if let Event::SlideDrawn { slide, .. } = &event {
            let played = self.plays.played(&slide.id);
            self.state.memory.arranged(&slide.id, &played);
        }
        for effect in effects {
            match &effect {
                Effect::Request { turn, brief } => self.call(*turn, brief, out),
                Effect::CancelStream { turn } => self.cancel(*turn),
                Effect::SaveVersion { turn } => {
                    self.early.remove(turn);
                }
                _ => {}
            }
            if let Effect::Apply { turn, mark, .. } = &effect {
                self.play(*turn, mark, out);
            }
            out.push(Out::Effect(effect));
        }
    }

    fn cancel(&mut self, turn: TurnId) {
        if let Some(did) = self.early.remove(&turn) {
            self.did.merge(did);
        }
    }

    fn play(&mut self, turn: TurnId, mark: &Mark, out: &mut Vec<Out>) {
        let Some(numbered) = self.plays.play(turn, mark) else {
            return;
        };
        self.state.memory.arranged(&numbered.slide, &numbered.parts);
        out.push(Out::Action {
            turn,
            mark: mark.clone(),
            json: numbered.action.to_string(),
        });
    }

    fn call(&mut self, turn: TurnId, brief: &Brief, out: &mut Vec<Out>) {
        let (seen, focus) = self.view;
        let view = agent_view(&self.board, seen, focus);
        let did = std::mem::take(&mut self.did);
        if self.state.turn.as_ref().is_none_or(|t| t.id != turn) {
            self.early.insert(turn, did.clone());
        }
        let memory = self.state.memory.view(&self.state.touched);
        let request = build(brief, &view, &did, &self.sources, &self.state.plan, &memory);
        out.push(Out::Call {
            turn,
            brief: brief.clone(),
            request,
            chat: None,
        });
    }
}
