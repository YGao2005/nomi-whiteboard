import { ProblemError } from "../keys/providers";
import { explain, type Explained } from "../start/errors";
import { GatewayError } from "./gateway";

export type StartFailure = "invite" | "off" | "minutes" | "tavus" | "unavailable" | "offline" | "room";

export interface Described {
  code: StartFailure;
  message: string;
}

const START_CODES: Partial<Record<Explained["kind"], StartFailure>> = {
  key: "tavus",
  credit: "minutes",
  limit: "minutes",
  network: "offline",
  busy: "unavailable",
};

export const NO_FACE = "The video tutor isn't available right now.";

export const describeStartError = (error: unknown): Described => {
  if (error instanceof GatewayError) {
    if (error.status === 401)
      return { code: "invite", message: "This invite code is not valid, or it has ended." };
    if (error.status === 403 || error.status === 503) return { code: "off", message: NO_FACE };
    if (error.status === 429 && error.limit === "tavus_cap") {
      return { code: "minutes", message: "The video minutes for this invite are used up." };
    }
    if (error.status === 502) {
      return { code: "tavus", message: NO_FACE };
    }
    return { code: "unavailable", message: NO_FACE };
  }
  if (error instanceof ProblemError) {
    const said = explain(error.problem);
    return { code: START_CODES[said.kind] ?? "room", message: said.title };
  }
  if (error instanceof TypeError)
    return { code: "offline", message: "No network connection to the video tutor." };
  return { code: "room", message: "The video call could not start." };
};
