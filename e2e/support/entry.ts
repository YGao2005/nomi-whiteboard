import { expect, type Page } from "@playwright/test";
import { TURN } from "../faults/kit";
import { frame } from "./sse";

export const TEST_CODE = "test-code-0000000000";

export const openInvite = async (page: Page, query: string, code = TEST_CODE): Promise<void> => {
  await page.goto(`/lesson.html?${query}#code=${code}`);
  await expect(page.getByRole("heading", { name: "What do you want to learn?" })).toBeVisible();
};

export const pickFirst = async (page: Page): Promise<void> => {
  await page.locator(".start-chip").first().click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 60_000 });
};

export const enterOwnKeys = async (
  page: Page,
  query: string,
  keys: { anthropic: string; tavus: string },
): Promise<void> => {
  await page.goto(`/lesson.html?${query}`);
  await page.getByRole("button", { name: "Developer? Use your own keys" }).click();
  await page.getByLabel("Anthropic API key").fill(keys.anthropic);
  await page.getByLabel("Tavus API key").fill(keys.tavus);
  await page.getByRole("button", { name: "Continue" }).click();
};

const GW = "https://gw.test/demo";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

export type Mic = "allow" | "wait" | "NotAllowedError" | "NotFoundError";

interface Rig {
  asked: number;
  allow: () => void;
  next: Mic;
  camera: boolean;
  joined: { audio: string; video: boolean }[];
  echoes: string[];
  emit: (data: unknown) => void;
}

declare global {
  interface Window {
    __mic: Rig;
  }
}

export const rig = async (
  page: Page,
  first: Mic,
  permission: PermissionState = "prompt",
  cameraPermission: PermissionState = permission,
  reply: (role: string, system: string, user: string) => string = () => TURN,
) => {
  const calls: { path: string; at: number; body: string }[] = [];
  await page.route(`${GW}/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const path = request.url().replace(GW, "");
    calls.push({ path, at: Date.now(), body: request.postData() ?? "" });
    if (path === "/status")
      return route.fulfill({
        status: 200,
        headers: cors,
        contentType: "application/json",
        body: '{"ai":true,"tavus":true,"lessons_left":3}',
      });
    if (path === "/tavus/start")
      return route.fulfill({
        status: 200,
        headers: cors,
        contentType: "application/json",
        body: JSON.stringify({
          conversation_id: "c1",
          conversation_url: "https://room.test/r",
          max_seconds: 150,
          call_token: "t1",
          channel: "ch1",
        }),
      });
    if (path === "/ai/chat") {
      const sent = JSON.parse(request.postData() ?? "{}") as {
        role?: string;
        messages?: { content: string }[];
      };
      return route.fulfill({
        status: 200,
        headers: { ...cors, "content-type": "text/event-stream" },
        body: frame(
          reply(sent.role ?? "", sent.messages?.[0]?.content ?? "", sent.messages?.[1]?.content ?? ""),
        ),
      });
    }
    return route.fulfill({ status: 204, headers: cors });
  });
  await page.addInitScript(
    ([mode, state, cameraState]) => {
      const mic: Rig = {
        asked: 0,
        allow: () => undefined,
        next: mode as Mic,
        camera: true,
        joined: [],
        echoes: [],
        emit: () => undefined,
      };
      window.__mic = mic;
      const track = () => {
        const context = new AudioContext();
        return context.createMediaStreamDestination().stream;
      };
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          getUserMedia: (constraints: MediaStreamConstraints) => {
            if (constraints.video && !mic.camera)
              return Promise.reject(new DOMException("no", "NotFoundError"));
            mic.asked += 1;
            const now = mic.next;
            if (now === "allow") return Promise.resolve(track());
            if (now === "wait")
              return new Promise((resolve) => {
                mic.allow = () => {
                  resolve(track());
                };
              });
            return Promise.reject(new DOMException("no", now));
          },
        },
      });
      Object.defineProperty(navigator, "permissions", {
        value: {
          query: (asked: { name: string }) =>
            Promise.resolve({ state: asked.name === "camera" ? cameraState : state }),
        },
      });
      (window as unknown as { __tavusDaily: unknown }).__tavusDaily = (options: {
        audioSource: unknown;
        video: boolean;
      }) => {
        mic.joined.push({
          audio: options.audioSource instanceof MediaStreamTrack ? "track" : String(options.audioSource),
          video: options.video,
        });
        let deliver: (data: unknown) => void = () => undefined;
        mic.emit = (data) => {
          deliver(data);
        };
        return Promise.resolve({
          join: () => {
            setTimeout(() => {
              deliver({ message_type: "system", event_type: "system.replica_present" });
            }, 50);
            return Promise.resolve();
          },
          send: (message: { event_type?: string; properties?: { text?: string } }) => {
            if (message.event_type === "conversation.echo") mic.echoes.push(message.properties?.text ?? "");
          },
          leave: () => Promise.resolve(),
          onMessage: (fn: (data: unknown) => void) => {
            deliver = fn;
          },
          onTrack: (fn: (kind: "audio", track: MediaStreamTrack) => void) => {
            setTimeout(() => {
              const track = new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0];
              if (track) fn("audio", track);
            }, 50);
          },
          onError: () => undefined,
          onLeft: () => undefined,
        });
      };
    },
    [first, permission, cameraPermission],
  );
  return calls;
};

export const open = async (page: Page, query = "") => {
  await page.goto(`/lesson.html?gw=${encodeURIComponent(GW)}${query}#code=test-code-0000000000`);
  await expect(page.getByRole("heading", { name: "What do you want to learn?" })).toBeVisible();
};

export const card = (page: Page) => page.getByRole("dialog", { name: "Camera and microphone" });
