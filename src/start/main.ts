import "../ui/tokens.css";
import "../ui/ui.css";
import "./start.css";
import { mountStart } from "./screen";
import type { Chosen } from "./handoff";
import { GATEWAY_URL } from "../keys/providers";
import { remember } from "./handoff";

const app = document.getElementById("app");
if (!app) throw new Error("the page has no app element");

const params = new URLSearchParams(location.search);
const hash = new URLSearchParams(location.hash.slice(1));
const initialCode = hash.get("code") ?? undefined;
if (hash.has("code")) history.replaceState(null, "", location.pathname + location.search);

const next = params.get("next") ?? "/lesson.html";

mountStart(app, {
  initialCode,
  probes: { gateway: params.get("gw") ?? GATEWAY_URL },
  onReady: (choice: Chosen) => {
    remember(choice);
    location.assign(next);
  },
});
