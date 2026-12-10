use nomi_lesson::{ModelRequest, Plan};
use serde::Deserialize;

const SYSTEM_MARK: &str = "<!-- system -->";
const USER_MARK: &str = "<!-- user -->";
const NO_PICTURES: &str = "No checked pictures or icons exist for this topic.";

#[derive(Deserialize)]
pub struct Assets {
    template: String,
    api: String,
    #[serde(default)]
    packs: Vec<PackFile>,
}

#[derive(Deserialize)]
struct PackFile {
    id: String,
    #[serde(default)]
    topics: Vec<String>,
    #[serde(default)]
    prompt: String,
}

struct PackPrompt {
    id: String,
    topics: Vec<String>,
    prompt: String,
}

struct Template {
    system: String,
    user_template: String,
}

pub struct Chat {
    pub system: String,
    pub user: String,
}

pub struct Canvas {
    template: Template,
    api: String,
    packs: Vec<PackPrompt>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Gates {
    pub webgl: bool,
    pub ink: bool,
    pub free: bool,
}

impl Canvas {
    pub fn for_lesson(assets: Assets, topic: &str, version: u32) -> Result<Canvas, String> {
        let words = words(topic);
        let mut files = assets.packs;
        files.sort_by(|a, b| a.id.cmp(&b.id));
        let packs = files
            .into_iter()
            .map(|p| PackPrompt {
                id: p.id,
                topics: p.topics,
                prompt: without_signatures(&p.prompt),
            })
            .filter(|p| p.topics.iter().any(|t| about(&words, t)))
            .collect();
        Ok(Canvas {
            template: parse(&assets.template, version)?,
            api: assets.api,
            packs,
        })
    }

    pub fn pack_ids(&self) -> Vec<String> {
        self.packs.iter().map(|p| p.id.clone()).collect()
    }

    pub fn chat(&self, gates: Gates, request: &ModelRequest) -> Result<Chat, String> {
        Ok(Chat {
            system: self.system(&self.template.system, gates),
            user: fill(&self.template.user_template, &request.vars())?,
        })
    }

    fn system(&self, template: &str, gates: Gates) -> String {
        let api = api_text(&self.api, gates);
        let packs = match self.packs.is_empty() {
            true => NO_PICTURES.to_string(),
            false => self
                .packs
                .iter()
                .map(|p| p.prompt.trim_end())
                .collect::<Vec<_>>()
                .join("\n\n"),
        };
        let text = template
            .replace("<!-- canvas: api -->", api.trim_end())
            .replace("<!-- canvas: packs -->", &packs);
        let text = with_block(&text, THREE_D_BLOCK, gates.webgl);
        let text = with_block(&text, INK_BLOCK, gates.ink);
        let text = with_block(&text, FREE_BLOCK, gates.free);
        with_block(&text, HELP_BLOCK, true)
    }
}

pub fn topic_of(concept: &str, plan: &Plan) -> String {
    let mut text = vec![concept.to_string()];
    text.extend(plan.goal.iter().map(|g| g.title.clone()));
    if let Some(module) = &plan.module {
        text.push(module.title.clone());
        text.extend(module.concepts.iter().cloned());
        text.extend(module.ideas.iter().map(|i| i.title.clone()));
    }
    text.join(" ")
}

fn parse(text: &str, expected_version: u32) -> Result<Template, String> {
    let text = text.replace("\r\n", "\n");
    let rest = text
        .strip_prefix("---\n")
        .ok_or("must start with a `---` front-matter header")?;
    let (header, body) = rest
        .split_once("\n---\n")
        .ok_or("front matter is not closed with `---`")?;
    let (role, version) = header_of(header)?;
    if role != "tutor" {
        return Err(format!("header says role {role}, the lesson needs tutor"));
    }
    if version != expected_version {
        return Err(format!(
            "header says version {version}, the lesson needs {expected_version}"
        ));
    }
    let (system, user_template) = split_sections(body)?;
    Ok(Template {
        system,
        user_template,
    })
}

fn header_of(header: &str) -> Result<(String, u32), String> {
    let (mut role, mut version) = (None, None);
    for line in header.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (k, v) = line
            .split_once(':')
            .ok_or_else(|| format!("header line {line:?} is not `key: value`"))?;
        let v = v.trim().to_owned();
        match k.trim() {
            "role" => role = Some(v),
            "version" => {
                version = Some(
                    v.parse::<u32>()
                        .map_err(|e| format!("version {v:?}: {e}"))?,
                )
            }
            "description" | "output_schema" => {}
            other => return Err(format!("unknown header key {other:?}")),
        }
    }
    Ok((
        role.ok_or("missing `role`")?,
        version.ok_or("missing `version`")?,
    ))
}

fn split_sections(body: &str) -> Result<(String, String), String> {
    let after_system = body
        .split_once(SYSTEM_MARK)
        .map(|(_, s)| s)
        .ok_or_else(|| format!("missing {SYSTEM_MARK}"))?;
    let (system, user) = after_system
        .split_once(USER_MARK)
        .ok_or_else(|| format!("missing {USER_MARK} after {SYSTEM_MARK}"))?;
    let (system, user) = (system.trim(), user.trim());
    if system.contains("{{") {
        return Err("the system section must be static (no {{placeholders}})".into());
    }
    if user.is_empty() {
        return Err("empty user section".into());
    }
    Ok((system.to_owned(), user.to_owned()))
}

fn fill(template: &str, vars: &[(&str, &str)]) -> Result<String, String> {
    let mut out = String::with_capacity(template.len() + 256);
    let mut rest = template;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        let end = after.find("}}").ok_or("unclosed {{")?;
        let name = after[..end].trim();
        let value = vars
            .iter()
            .find(|(k, _)| *k == name)
            .map(|(_, v)| *v)
            .ok_or_else(|| format!("no value for placeholder {{{{{name}}}}}"))?;
        out.push_str(value);
        rest = &after[end + 2..];
    }
    out.push_str(rest);
    Ok(out)
}

struct Cut {
    declarations: &'static [&'static str],
    owner: &'static str,
    members: &'static [&'static str],
}

const THREE_D: Cut = Cut {
    declarations: &[
        "type Vec3",
        "type Shot",
        "type Look",
        "interface Place",
        "interface Mesh3",
        "interface Rod3",
        "declare const THREE",
    ],
    owner: "declare const K",
    members: &[
        "scene", "light", "ambient", "ball", "rod", "path", "arrow", "box", "group", "fly",
        "view3d",
    ],
};
const INK: Cut = Cut {
    declarations: &["interface Stroke"],
    owner: "declare const K",
    members: &["ink"],
};
const THREE_D_BLOCK: (&str, &str) = ("<!-- 3d -->", "<!-- /3d -->");
const INK_BLOCK: (&str, &str) = ("<!-- ink -->", "<!-- /ink -->");
const FREE_BLOCK: (&str, &str) = ("<!-- free -->", "<!-- /free -->");
const HELP_BLOCK: (&str, &str) = ("<!-- help -->", "<!-- /help -->");

fn is_member(line: &str, names: &[&str]) -> bool {
    let Some(member) = line.strip_prefix("  ").filter(|m| !m.starts_with(' ')) else {
        return false;
    };
    let member = member.strip_prefix("readonly ").unwrap_or(member);
    let name = member
        .split(|c: char| !c.is_alphanumeric())
        .next()
        .unwrap_or_default();
    names.contains(&name) && member[name.len()..].starts_with(['(', ':'])
}

fn without(api: &str, cut: &Cut) -> String {
    let mut kept: Vec<&str> = Vec::new();
    let mut inside = "";
    for line in api.lines() {
        if !line.starts_with([' ', '}']) && line.ends_with('{') {
            inside = line;
        }
        let dropped = cut
            .declarations
            .iter()
            .any(|d| line.starts_with(d) || inside.starts_with(d))
            || (inside.starts_with(cut.owner) && is_member(line, cut.members));
        if line.starts_with('}') {
            inside = "";
        }
        if dropped || (line.is_empty() && kept.last().is_some_and(|l| l.is_empty())) {
            continue;
        }
        kept.push(line);
    }
    kept.join("\n")
}

fn api_text(api: &str, gates: Gates) -> String {
    let mut api = api.to_string();
    if !gates.webgl {
        api = without(&api, &THREE_D);
    }
    if !gates.ink {
        api = without(&api, &INK);
    }
    api
}

fn with_block(text: &str, (open_tag, close_tag): (&str, &str), keep: bool) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(open) = rest.find(open_tag) {
        out.push_str(&rest[..open]);
        let body = &rest[open + open_tag.len()..];
        let close = body.find(close_tag).unwrap_or(body.len());
        if keep {
            out.push_str(body[..close].trim_matches('\n'));
            out.push('\n');
        }
        rest = body
            .get(close + close_tag.len()..)
            .unwrap_or("")
            .trim_start_matches('\n');
    }
    out.push_str(rest);
    out
}

fn words(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_string)
        .collect()
}

fn same(a: &str, b: &str) -> bool {
    a.trim_end_matches('s') == b.trim_end_matches('s')
}

fn about(words: &[String], topic: &str) -> bool {
    let topic = self::words(topic);
    !topic.is_empty() && topic.iter().all(|t| words.iter().any(|w| same(w, t)))
}

const PACK_SIGNATURES: [&str; 2] = ["Icons, K.icon(", "Pictures, K.image("];

fn without_signatures(page: &str) -> String {
    page.lines()
        .filter(|line| !PACK_SIGNATURES.iter().any(|s| line.starts_with(s)))
        .collect::<Vec<_>>()
        .join("\n")
}
