import { facade } from "./brain";
import type { Camera, CameraMode, Circle, PersonState, Report, Signals } from "./types";

export const camera = (signals: Signals, person: PersonState, mode: CameraMode): Camera =>
  JSON.parse(facade().camera(JSON.stringify(signals), person, mode)) as Camera;

export const circle = (ring: [number, number][], report: Report | string | null): Circle =>
  JSON.parse(
    facade().circle(
      JSON.stringify(ring),
      report === null || typeof report === "string" ? report : JSON.stringify(report),
    ),
  ) as Circle;

export const cameraTune = (): Record<string, unknown> =>
  JSON.parse(facade().camera_tune()) as Record<string, unknown>;

export const speeds = (): number[] => JSON.parse(facade().speeds()) as number[];

export const defaultMode = (session: string, stage: string): CameraMode =>
  JSON.parse(facade().default_mode(session, stage)) as CameraMode;
