import type { Size } from "../host/messages";

export const BOARD_SIZE: Size = { w: 1280, h: 720 };

export const SLOT_GAP = 80;

export const SLOT_W = BOARD_SIZE.w + SLOT_GAP;

export const ROW_GAP = 160;

export const ROW_H = BOARD_SIZE.h + ROW_GAP;
