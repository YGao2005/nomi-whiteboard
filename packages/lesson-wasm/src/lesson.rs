use std::collections::HashMap;

use nomi_board::{
    agent_view, Binding, Board, Edit, End, Id, Kind, Mode, Owner, Point, Record, Rect, Shape,
    State as InkState, Style, Target,
};
use nomi_lesson::{
    build, step, At, Brief, Effect, Event, FakeLearner, Mark, Millis, ModelRequest, PersonDiff,
    Plan, Plays, Read, Repair, ReplyReader, Report, Session, Source, State, Targets, Tune, TurnId,
    repair_mark,
};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

use crate::json::{parse, write};
use crate::out::{Chat, Out};
use crate::prompt::{topic_of, Assets, Canvas, Gates};

const PROMPT_VERSION: u32 = 17;

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "snake_case")]
enum ReaderKind {
    Tags,
    #[default]
    Sniff,
}

#[derive(Deserialize)]
struct Start {
    #[serde(default)]
    concept: String,
    #[serde(default)]
    plan: Plan,
    #[serde(default = "yes")]
    webgl: bool,
    pace: Option<nomi_lesson::Pace>,
    #[serde(default)]
    learner: FakeLearner,
    #[serde(default)]
    sources: Vec<Source>,
    #[serde(default)]
    session_id: String,
    #[serde(default)]
    reader: ReaderKind,
}

#[derive(Serialize)]
struct Asked {
    ask: Repair,
    chat: Chat,
}

#[derive(Default, Serialize)]
struct Reported {
    known: bool,
    out: Vec<Out>,
    repair: Option<Asked>,
}

#[derive(Serialize)]
struct Pushed {
    out: Vec<Out>,
    open: bool,
}

struct Stream {
    kind: ReaderKind,
    targets: Targets,
    reader: Option<ReplyReader>,
}

impl Stream {
    fn reader(&mut self, turn: TurnId, first: &str) -> &mut ReplyReader {
        let (kind, targets) = (self.kind, &mut self.targets);
        self.reader.get_or_insert_with(|| {
            let targets = std::mem::take(targets);
            match kind {
                ReaderKind::Tags => ReplyReader::tags(turn, targets),
                ReaderKind::Sniff => ReplyReader::of_text(first, turn, targets),
            }
        })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum SketchKind {
    Pen,
    Rect,
    Ellipse,
    Diamond,
    Arrow,
    Line,
    Text,
    Note,
}

#[derive(Deserialize)]
struct Sketch {
    id: String,
    kind: SketchKind,
    #[serde(default)]
    x: f64,
    #[serde(default)]
    y: f64,
    #[serde(default)]
    w: f64,
    #[serde(default)]
    h: f64,
    #[serde(default)]
    points: Vec<[f64; 2]>,
    #[serde(default)]
    text: String,
    #[serde(default = "text_size")]
    size: f64,
    #[serde(default)]
    color: u32,
    #[serde(default = "stroke_width")]
    width: f64,
    #[serde(default)]
    dashed: bool,
    #[serde(default)]
    fill: Option<u32>,
    #[serde(default)]
    from: Option<String>,
    #[serde(default)]
    to: Option<String>,
}

fn text_size() -> f64 {
    20.0
}

fn stroke_width() -> f64 {
    3.0
}

impl Sketch {
    fn edits(self, board: &Board) -> Vec<Edit> {
        let points: Vec<Point> = self.points.iter().map(|p| Point::new(p[0], p[1])).collect();
        let kind = match self.kind {
            SketchKind::Pen => Kind::Pen { points: Vec::new() },
            SketchKind::Rect => Kind::Rect,
            SketchKind::Ellipse => Kind::Ellipse,
            SketchKind::Diamond => Kind::Diamond,
            SketchKind::Arrow => Kind::Arrow {
                points: Vec::new(),
                start_head: false,
                end_head: true,
            },
            SketchKind::Line => Kind::Line { points: Vec::new() },
            SketchKind::Text => Kind::Text {
                text: self.text.clone(),
                size: self.size,
            },
            SketchKind::Note => Kind::Sticky {
                text: self.text.clone(),
                size: self.size,
            },
        };
        let id = Id(self.id.clone());
        let mut shape = Shape {
            id: id.clone(),
            kind,
            x: self.x,
            y: self.y,
            w: self.w,
            h: self.h,
            rotation: 0.0,
            style: Style {
                color: self.color,
                fill: self.fill,
                dashed: self.dashed,
                width: self.width,
                ..Style::default()
            },
            owner: Owner::Person,
            state: InkState::Shown,
            locked: false,
            touched: false,
            index: board.shape(&id).map(|s| s.index.clone()).unwrap_or_default(),
            frame: None,
            groups: Vec::new(),
        };
        shape.set_points(&points);
        let mut edits = vec![Edit::Put(Record::Shape(shape))];
        for (end, target) in [(End::Start, self.from), (End::End, self.to)] {
            let binding = Binding::id_for(&id, end);
            match target.filter(|t| board.shape(&Id(t.clone())).is_some()) {
                Some(t) => edits.push(Edit::Put(Record::Binding(Binding::new(
                    &id,
                    end,
                    Target::Shape {
                        id: Id(t),
                        mode: Mode::Orbit,
                        fixed: [0.5, 0.5],
                    },
                )))),
                None if board.get(&binding).is_some() => edits.push(Edit::Remove(binding)),
                None => {}
            }
        }
        edits
    }
}

#[derive(Deserialize)]
struct View {
    view: [f64; 4],
    focus: Option<[f64; 4]>,
}

fn yes() -> bool {
    true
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
    streams: HashMap<TurnId, Stream>,
    reader: ReaderKind,
    topic: String,
    webgl: bool,
    canvas: Option<Canvas>,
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
            streams: HashMap::new(),
            reader: start.reader,
            topic: topic_of(&start.concept, &start.plan),
            webgl: start.webgl,
            canvas: None,
            board: Board::default(),
            view: (rect([0.0, 0.0, 1280.0, 720.0]), None),
        })
    }

    pub fn set_prompt(&mut self, assets: &str) -> Result<(), JsError> {
        let assets: Assets = parse(assets)?;
        self.canvas = Some(
            Canvas::for_lesson(assets, &self.topic, PROMPT_VERSION)
                .map_err(|e| JsError::new(&e))?,
        );
        Ok(())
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

    pub fn push(&mut self, turn: TurnId, delta: &str, now: f64) -> Result<String, JsError> {
        let mut out = Vec::new();
        let reads = match self.streams.get_mut(&turn) {
            Some(stream)
                if stream.reader.is_none()
                    && matches!(stream.kind, ReaderKind::Sniff)
                    && delta.trim().is_empty() =>
            {
                Vec::new()
            }
            Some(stream) => stream.reader(turn, delta).push(delta),
            None => return write(&Pushed { out, open: false }),
        };
        let open = self.read(turn, reads, now as Millis, &mut out);
        if !open {
            self.streams.remove(&turn);
        }
        write(&Pushed { out, open })
    }

    pub fn finish(&mut self, turn: TurnId, now: f64) -> Result<String, JsError> {
        let mut out = Vec::new();
        let Some(stream) = self.streams.get_mut(&turn) else {
            return write(&Pushed { out, open: false });
        };
        let reader = stream.reader(turn, "");
        let (reads, closing) = (reader.finish(), reader.close());
        let now = now as Millis;
        if self.read(turn, reads, now, &mut out) {
            self.handle(closing, now, &mut out);
        }
        self.streams.remove(&turn);
        write(&Pushed { out, open: false })
    }

    pub fn fail(
        &mut self,
        turn: TurnId,
        message: &str,
        limit: bool,
        now: f64,
    ) -> Result<String, JsError> {
        let mut out = Vec::new();
        let event = if limit && !self.early.contains_key(&turn) {
            Event::LimitReached
        } else {
            Event::StreamError {
                turn,
                message: message.to_string(),
            }
        };
        self.streams.remove(&turn);
        self.handle(event, now as Millis, &mut out);
        write(&out)
    }

    pub fn board_put(&mut self, sketches: &str) -> Result<(), JsError> {
        let sketches: Vec<Sketch> = parse(sketches)?;
        for sketch in sketches {
            let edits = sketch.edits(&self.board);
            self.board
                .apply(edits, false)
                .map_err(|e| JsError::new(&e.to_string()))?;
        }
        Ok(())
    }

    pub fn board_remove(&mut self, ids: &str) -> Result<(), JsError> {
        let ids: Vec<String> = parse(ids)?;
        self.board
            .apply(ids.into_iter().map(|id| Edit::Remove(Id(id))), false)
            .map_err(|e| JsError::new(&e.to_string()))?;
        Ok(())
    }

    pub fn person_did(&mut self, diff: &str) -> Result<(), JsError> {
        self.did.merge(parse(diff)?);
        Ok(())
    }

    pub fn slide_report(&mut self, slide: &str, report: &str) -> bool {
        let Ok(report) = Report::parse(report) else {
            return false;
        };
        if report.webgl == Some(false) {
            self.webgl = false;
        }
        self.state.memory.reported(slide, &report)
    }

    pub fn report(&mut self, slide: &str, report: &str) -> Result<String, JsError> {
        let Ok(parsed) = Report::parse(report) else {
            return write(&Reported::default());
        };
        if parsed.webgl == Some(false) {
            self.webgl = false;
        }
        let known = self.state.memory.reported(slide, &parsed);
        let mut reported = Reported {
            known,
            ..Reported::default()
        };
        if known {
            match self.plays.checked(slide, &parsed) {
                Some(undo) => {
                    self.state.memory.mended(&undo);
                    reported.out.push(Out::Action {
                        turn: 0,
                        mark: format!("{}-undo", repair_mark(slide, undo.step)),
                        json: undo.action.to_string(),
                    });
                }
                None => {
                    reported.repair = self.plays.repairs(slide, &parsed).map(|ask| Asked {
                        chat: Chat {
                            role: "fast".into(),
                            system: ask.system.clone(),
                            user: ask.user.clone(),
                        },
                        ask,
                    });
                }
            }
        }
        write(&reported)
    }

    pub fn repaired(&mut self, ask: &str, reply: &str) -> Result<String, JsError> {
        let ask: Repair = parse(ask)?;
        let mut out = Vec::new();
        if let Some(fix) = self.plays.repaired(&ask, reply) {
            self.state.memory.mended(&fix);
            out.push(Out::Action {
                turn: ask.turn,
                mark: repair_mark(&ask.slide, ask.step),
                json: fix.action.to_string(),
            });
        }
        write(&out)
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
                Effect::Request { turn, brief } => self.call(*turn, brief, now, out),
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

    fn read(&mut self, turn: TurnId, reads: Vec<Read>, now: Millis, out: &mut Vec<Out>) -> bool {
        for (event, actions) in reads {
            if !self.streams.contains_key(&turn) {
                return false;
            }
            for (mark, action) in actions {
                if let Some(action) = self.plays.keep(turn, &mark, action) {
                    out.push(Out::Action {
                        turn,
                        mark,
                        json: action.to_string(),
                    });
                }
            }
            let ended = matches!(event, Event::StreamEnd { .. });
            self.handle(event, now, out);
            if ended {
                return false;
            }
        }
        self.streams.contains_key(&turn)
    }

    fn cancel(&mut self, turn: TurnId) {
        self.streams.remove(&turn);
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

    fn call(&mut self, turn: TurnId, brief: &Brief, now: Millis, out: &mut Vec<Out>) {
        self.plays.begin(turn);
        let (seen, focus) = self.view;
        let view = agent_view(&self.board, seen, focus);
        let did = std::mem::take(&mut self.did);
        if self.state.turn.as_ref().is_none_or(|t| t.id != turn) {
            self.early.insert(turn, did.clone());
        }
        let memory = self.state.memory.view(&self.state.touched);
        let request = build(brief, &view, &did, &self.sources, &self.state.plan, &memory);
        let targets = Targets {
            answer: brief.answer_record.clone(),
            work: did.added.iter().chain(&did.changed).cloned().collect(),
            ids: view
                .ids
                .iter()
                .map(|(short, id)| (short.clone(), id.0.clone()))
                .collect(),
            slide: self.state.tape.slide(),
            packs: self
                .canvas
                .as_ref()
                .map(Canvas::pack_ids)
                .unwrap_or_default(),
            open: self.state.memory.open_slide(&self.state.touched),
            copy: self.state.memory.copy_slide(&self.state.touched),
            last: self.state.memory.last_slide(),
        };
        let chat = match self.chat(&request) {
            Ok(chat) => chat,
            Err(message) => {
                self.handle(Event::StreamError { turn, message }, now, out);
                return;
            }
        };
        self.streams.insert(
            turn,
            Stream {
                kind: self.reader,
                targets,
                reader: None,
            },
        );
        out.push(Out::Call {
            turn,
            brief: brief.clone(),
            request,
            chat,
        });
    }

    fn chat(&self, request: &ModelRequest) -> Result<Option<Chat>, String> {
        let Some(canvas) = &self.canvas else {
            return Ok(None);
        };
        let gates = Gates {
            webgl: self.webgl,
            ink: request.ink,
        };
        let chat = canvas.chat(gates, request)?;
        Ok(Some(Chat {
            role: "tutor".into(),
            system: chat.system,
            user: chat.user,
        }))
    }
}
