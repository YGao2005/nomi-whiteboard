import "../ui/tokens.css";
import "../ui/ui.css";
import "../style.css";
import { Viewport } from "../canvas/viewport";
import { createShell } from "../ui/shell/shell";
import { TavusCall } from "./call";
import { realDaily, type DailyFactory } from "./daily";
import { describeStartError } from "./errors";
import { FallbackSpeaker } from "./fallback";
import { BrowserSpeaker } from "./browser-speaker";
import { createFace } from "./face";
import { httpGateway } from "./gateway";
import { TavusRelay, watchPen, type LessonSide } from "./relay";
import { TavusSpeaker } from "./speaker";
import { GatewayTutor } from "./tutor";

const GATEWAY = "https://asyacbakrmlfqchykyki.supabase.co/functions/v1/demo";
const SYSTEM =
  "You are Nomi, a friendly spoken tutor. Teach one idea about why the American colonists wanted independence. " +
  "Speak in at most three short sentences, plain words, no lists, no markdown. " +
  "When the learner answers, say briefly whether it is right and ask one next question. " +
  "If the learner seems confused, explain the same point more simply.";

const params = new URLSearchParams(location.search);
const hash = new URLSearchParams(location.hash.slice(1));
const code = hash.get("code") ?? sessionStorage.getItem("nomi.invite") ?? "";
if (hash.has("code")) {
  sessionStorage.setItem("nomi.invite", code);
  history.replaceState(null, "", location.pathname + location.search);
}
const capSeconds = Number(params.get("cap") ?? "140");
const video = params.get("video") !== "0";
const url = params.get("gw") ?? GATEWAY;

const app = document.getElementById("app");
if (!app) throw new Error("the page has no app element");

const marks: { name: string; at: number; detail?: string }[] = [];
const mark = (name: string, detail?: string) => {
  marks.push({ name, at: Math.round(performance.now()), ...(detail === undefined ? {} : { detail }) });
};

const fakeMic = (() => {
  if (params.get("fakemic") !== "1") return null;
  const ctx = new AudioContext({ sampleRate: 48000 });
  const dest = ctx.createMediaStreamDestination();
  const silence = ctx.createConstantSource();
  silence.offset.value = 0;
  silence.connect(dest);
  silence.start();
  const buffers = new Map<string, AudioBuffer>();
  return {
    track: dest.stream.getAudioTracks()[0] as MediaStreamTrack,
    async play(file: string) {
      await ctx.resume();
      let buffer = buffers.get(file);
      if (!buffer) {
        buffer = await ctx.decodeAudioData(await (await fetch(`/${file}`)).arrayBuffer());
        buffers.set(file, buffer);
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(dest);
      mark("voice:start", file);
      const ended = new Promise<void>((resolve) => {
        source.onended = () => {
          resolve();
        };
      });
      source.start();
      await ended;
      mark("voice:end", file);
    },
  };
})();

const viewport = new Viewport();
const face = createFace();
const state = { phase: "idle", error: "" };

const call = new TavusCall({
  gateway: httpGateway({ url, code }),
  daily: (window as { __tavusDaily?: DailyFactory }).__tavusDaily ?? realDaily,
  capSeconds,
  video,
  audioSource: fakeMic ? fakeMic.track : true,
  onTrack: (kind, track) => {
    face.attach(kind, track);
  },
  onEnd: (reason) => {
    mark("call-ended", reason);
    face.clear();
    speaker.fallBack();
    notice(
      reason === "leave"
        ? "Call ended. Voice from the browser."
        : "The call dropped. Voice from the browser.",
    );
  },
});
const tavusSpeaker = new TavusSpeaker(call, {
  onNote: (name, detail) => {
    mark(name, detail);
  },
});
const speaker = new FallbackSpeaker(tavusSpeaker, new BrowserSpeaker());

const lines: { id: string; who: "nomi" | "person"; text: string }[] = [];
const addLine = (who: "nomi" | "person", text: string) => {
  lines.push({ id: `l${(lines.length + 1).toString()}`, who, text });
  shell.panel.transcript.set(lines);
  shell.panel.chat.set(lines.map((l) => ({ id: l.id, who: l.who, text: l.text })));
};

const queue: string[] = [];
let speaking = false;
const pump = () => {
  if (speaking) return;
  const text = queue.shift();
  if (text === undefined) return;
  speaking = true;
  speaker.say(text, {
    word: () => {
      addLine("nomi", text);
    },
    done: () => {
      speaking = false;
      pump();
    },
    cut: () => {
      speaking = false;
      queue.length = 0;
    },
  });
};

const tutor = new GatewayTutor({
  url,
  code,
  system: SYSTEM,
  onSentence: (text) => {
    queue.push(text);
    pump();
  },
  onFirstWord: () => {
    mark("tutor:first-words");
  },
  onEnd: (reason) => {
    mark("tutor:end", reason);
  },
});

const interruptTutor = () => {
  tutor.cancel();
  queue.length = 0;
  speaker.stop();
  speaking = false;
};

let heard = "";
const lesson: LessonSide = {
  talk: () => {
    if (heard === "") {
      mark("lesson:interrupt");
      interruptTutor();
      return;
    }
    const said = heard;
    heard = "";
    mark("lesson:turn", said);
    addLine("person", said);
    interruptTutor();
    tutor.turn(said);
  },
  hear: (settled) => {
    heard = settled;
  },
  composing: () => {
    mark("lesson:composing");
  },
  stuck: () => {
    mark("lesson:stuck");
    interruptTutor();
    tutor.turn("(The learner looks confused. Explain the last point more simply, in two short sentences.)");
  },
};
const relay = new TavusRelay(call, tavusSpeaker, lesson, {
  onNote: (name, detail) => {
    mark(name, detail);
  },
});

call.subscribe((event) => {
  if (event.kind === "user_speaking") mark(event.on ? "user:start" : "user:stop");
  if (event.kind === "pal_speaking")
    mark(event.on ? "pal:start" : "pal:stop", event.interrupted ? "interrupted" : "");
  if (event.kind === "present") mark("pal:present");
});

const shell = createShell({
  canvas: viewport.element,
  onFollow: () => undefined,
  onZoom: () => undefined,
  onBack: () => undefined,
  onTyping: (typing) => {
    relay.floor("typing", typing);
  },
  onSend: (text) => {
    mark("typed", text);
    addLine("person", text);
    interruptTutor();
    tutor.turn(text);
  },
});
app.append(shell.element);
shell.slots.top.append(face.element);
watchPen(viewport.element, relay);

const status = document.createElement("span");
status.className = "nomi-pill";
status.setAttribute("role", "status");
const start = document.createElement("button");
start.id = "start";
start.className = "nomi-pill";
start.textContent = "Start the call";
const end = document.createElement("button");
end.id = "end";
end.className = "nomi-pill";
end.textContent = "End";
shell.slots.top.append(start, end, status);

const noticeEl = document.createElement("span");
noticeEl.className = "nomi-pill";
noticeEl.setAttribute("role", "alert");
noticeEl.style.display = "none";
shell.slots.top.append(noticeEl);
function notice(text: string) {
  noticeEl.textContent = text;
  noticeEl.style.display = text === "" ? "none" : "";
  mark("notice", text);
}

const show = (phase: string) => {
  state.phase = phase;
  app.dataset["call"] = phase;
  status.textContent = phase;
};

let begun = false;
const begin = () => {
  if (begun) return;
  begun = true;
  mark("lesson:begin");
  tutor.turn("Begin the lesson.");
};

call.subscribe((event) => {
  if (event.kind === "present") begin();
});

start.addEventListener("click", () => {
  show("starting");
  mark("click:start");
  call
    .start()
    .then(() => {
      show("live");
      window.setTimeout(begin, 6000);
    })
    .catch((error: unknown) => {
      const described = describeStartError(error);
      state.error = described.code;
      show("error");
      speaker.fallBack();
      notice(`${described.message} The lesson goes on with browser voice.`);
      begin();
    });
});
end.addEventListener("click", () => {
  void call.end("leave").then(() => {
    show("ended");
  });
});

const watchEnd = window.setInterval(() => {
  if (call.phase === "ended" && state.phase !== "ended" && state.phase !== "error") {
    show("ended");
    window.clearInterval(watchEnd);
  }
}, 250);

Object.assign(window, {
  __live: {
    state,
    call,
    speaker,
    relay,
    marks: () =>
      [...marks, ...call.marks.map((m) => ({ ...m, name: `call:${m.name}` }))].sort((a, b) => a.at - b.at),
    playVoice: (file: string) => fakeMic?.play(file),
  },
});
