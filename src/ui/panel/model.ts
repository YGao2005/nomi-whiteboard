export type Placement = "beside" | "over";

export interface PanelPolicy {
  width: number;
  keptWidth: number;
  startsClosedWhenOver?: boolean;
}

export const placementOf = (policy: PanelPolicy, available: number): Placement =>
  available - policy.width >= policy.keptWidth ? "beside" : "over";

export const closesAtStart = (policy: PanelPolicy, placement: Placement): boolean =>
  placement === "over" && (policy.startsClosedWhenOver ?? true);

export const coveredBy = (policy: PanelPolicy, placement: Placement, shown: boolean): number =>
  placement === "over" && shown ? policy.width : 0;

export type PanelReason = "person" | "nomi";

export interface OpenOptions {
  reason?: PanelReason;
  focus?: "composer";
}

export class PanelModel {
  private open_: boolean;
  private settled = false;
  private reason: PanelReason | null = null;
  private focusSerial = 0;
  private readonly listeners = new Set<() => void>();
  focusRequest: { target: "composer"; serial: number } | null = null;

  constructor(isOpen = true) {
    this.open_ = isOpen;
  }

  get isOpen(): boolean {
    return this.open_;
  }

  get isSettled(): boolean {
    return this.settled;
  }

  get openReason(): PanelReason | null {
    return this.reason;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  open({ reason = "person", focus }: OpenOptions = {}): void {
    this.settled = true;
    this.open_ = true;
    this.reason = reason;
    if (focus) {
      this.focusSerial += 1;
      this.focusRequest = { target: focus, serial: this.focusSerial };
    }
    this.changed();
  }

  close(): void {
    this.settled = true;
    this.open_ = false;
    this.reason = null;
    this.focusRequest = null;
    this.changed();
  }

  toggle(): void {
    if (this.open_) this.close();
    else this.open();
  }

  settle(placement: Placement, policy: PanelPolicy): void {
    if (this.settled) return;
    this.settled = true;
    if (closesAtStart(policy, placement)) this.open_ = false;
    this.changed();
  }

  isShown(placement: Placement, policy: PanelPolicy): boolean {
    return this.open_ && (this.settled || !closesAtStart(policy, placement));
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}
