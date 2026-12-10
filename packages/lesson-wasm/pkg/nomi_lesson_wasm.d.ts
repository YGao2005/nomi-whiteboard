/* tslint:disable */
/* eslint-disable */

export class Lesson {
    free(): void;
    [Symbol.dispose](): void;
    blank_page(title: string): string;
    board_ink(id: string, pts: string): void;
    event(event: string, now: number): string;
    fail(turn: number, message: string, limit: boolean, now: number): string;
    fast_may_say(text: string): boolean;
    finish(turn: number, now: number): string;
    has_ink(): boolean;
    constructor(start: string);
    person_did(diff: string): void;
    push(turn: number, delta: string, now: number): string;
    repaired(ask: string, reply: string): string;
    report(slide: string, report: string): string;
    set_prompt(assets: string): void;
    set_view(view: string): void;
    slide_report(slide: string, report: string): boolean;
    slides(): string;
    snapshot(): string;
    tape_marks(from: string, to?: string | null): string;
}

export class Replay {
    free(): void;
    [Symbol.dispose](): void;
    constructor(fixtures: string);
    reply(brief: string): string;
}

export function camera(signals: string, person: string, mode: string): string;

export function camera_tune(): string;

export function default_mode(session: string, stage: string): string;

export function hit(circle: string, report: string): string;

export function picture_needs(action: string): string;

export function run_script(script: string, fixtures_json: string): string;

export function speeds(): string;

export function start(): void;

export function start_kind(text: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_lesson_free: (a: number, b: number) => void;
    readonly __wbg_replay_free: (a: number, b: number) => void;
    readonly camera: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly camera_tune: () => [number, number, number, number];
    readonly default_mode: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly hit: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly lesson_blank_page: (a: number, b: number, c: number) => [number, number, number, number];
    readonly lesson_board_ink: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly lesson_event: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly lesson_fail: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly lesson_fast_may_say: (a: number, b: number, c: number) => number;
    readonly lesson_finish: (a: number, b: number, c: number) => [number, number, number, number];
    readonly lesson_has_ink: (a: number) => number;
    readonly lesson_new: (a: number, b: number) => [number, number, number];
    readonly lesson_person_did: (a: number, b: number, c: number) => [number, number];
    readonly lesson_push: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly lesson_repaired: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly lesson_report: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly lesson_set_prompt: (a: number, b: number, c: number) => [number, number];
    readonly lesson_set_view: (a: number, b: number, c: number) => [number, number];
    readonly lesson_slide_report: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly lesson_slides: (a: number) => [number, number, number, number];
    readonly lesson_snapshot: (a: number) => [number, number, number, number];
    readonly lesson_tape_marks: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly picture_needs: (a: number, b: number) => [number, number, number, number];
    readonly replay_new: (a: number, b: number) => [number, number, number];
    readonly replay_reply: (a: number, b: number, c: number) => [number, number, number, number];
    readonly run_script: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly speeds: () => [number, number, number, number];
    readonly start: () => void;
    readonly start_kind: (a: number, b: number) => [number, number, number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
