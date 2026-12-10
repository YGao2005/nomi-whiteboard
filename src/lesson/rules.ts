import { facade } from "./brain";
import type { Camera, CameraMode, Hit, PersonState, Report, Signals } from "./types";

export const camera = (signals: Signals, person: PersonState, mode: CameraMode): Camera =>
  JSON.parse(facade().camera(JSON.stringify(signals), person, mode)) as Camera;

export const hit = (circle: [number, number][], report: Report | string): Hit | null =>
  JSON.parse(
    facade().hit(JSON.stringify(circle), typeof report === "string" ? report : JSON.stringify(report)),
  ) as Hit | null;

export const cameraTune = (): Record<string, unknown> =>
  JSON.parse(facade().camera_tune()) as Record<string, unknown>;

export const speeds = (): number[] => JSON.parse(facade().speeds()) as number[];

export const defaultMode = (session: string, stage: string): CameraMode =>
  JSON.parse(facade().default_mode(session, stage)) as CameraMode;
