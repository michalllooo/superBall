import type { PlayerInput } from '@shared/game/types';
import type { CameraMode } from '../renderer/Camera';

const UP = ['KeyW', 'ArrowUp'];
const DOWN = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const KICK = ['Space', 'KeyX', 'ShiftLeft', 'ShiftRight'];
const POWER = ['KeyE', 'KeyC'];
const CAM_KEYS: Record<string, CameraMode> = {
  Digit1: 1,
  Digit2: 2,
  Digit3: 3,
};
const PREVENT = new Set([...UP, ...DOWN, ...LEFT, ...RIGHT, 'Space', 'Tab']);

function isEditableElement(el: Element | EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/**
 * Keyboard + Right-Mouse state sampler. Short taps shorter than one tick are
 * latched so they are never lost between 60 Hz steps. Ignores hotkeys while
 * typing in chat or any form field.
 */
export class Keyboard {
  private down = new Set<string>();
  private kickLatch = false;
  private powerLatch = false;
  private rmbDown = false;
  onEscape: (() => void) | null = null;
  onCameraMode: ((mode: CameraMode) => void) | null = null;
  onChatToggle: (() => void) | null = null;
  enabled = true;

  constructor() {
    window.addEventListener('keydown', this.kd);
    window.addEventListener('keyup', this.ku);
    window.addEventListener('mousedown', this.md);
    window.addEventListener('mouseup', this.mu);
    window.addEventListener('contextmenu', this.ctxMenu);
    window.addEventListener('blur', this.blur);
  }

  destroy(): void {
    window.removeEventListener('keydown', this.kd);
    window.removeEventListener('keyup', this.ku);
    window.removeEventListener('mousedown', this.md);
    window.removeEventListener('mouseup', this.mu);
    window.removeEventListener('contextmenu', this.ctxMenu);
    window.removeEventListener('blur', this.blur);
  }

  private isTyping(target?: EventTarget | null): boolean {
    return isEditableElement(target ?? null) || isEditableElement(document.activeElement);
  }

  private kd = (e: KeyboardEvent): void => {
    if (this.isTyping(e.target)) return;

    if (e.code === 'Escape') {
      e.preventDefault();
      this.onEscape?.();
      return;
    }

    const camMode = CAM_KEYS[e.code];
    if (camMode !== undefined && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
      this.onCameraMode?.(camMode);
      return;
    }

    if ((e.code === 'Tab' || e.code === 'Enter') && this.onChatToggle && this.enabled) {
      e.preventDefault();
      this.onChatToggle();
      return;
    }

    if (!this.enabled) return;
    if (PREVENT.has(e.code)) e.preventDefault();
    if (!this.down.has(e.code) && KICK.includes(e.code)) this.kickLatch = true;
    if (!this.down.has(e.code) && POWER.includes(e.code)) this.powerLatch = true;
    this.down.add(e.code);
  };

  private ku = (e: KeyboardEvent): void => {
    this.down.delete(e.code);
  };

  private md = (e: MouseEvent): void => {
    if (!this.enabled || this.isTyping(e.target)) return;
    if (e.button === 2) {
      this.rmbDown = true;
      this.powerLatch = true;
    }
  };

  private mu = (e: MouseEvent): void => {
    if (e.button === 2) this.rmbDown = false;
  };

  private ctxMenu = (e: MouseEvent): void => {
    if (!this.enabled || this.isTyping(e.target)) return;
    e.preventDefault();
  };

  private blur = (): void => {
    this.down.clear();
    this.rmbDown = false;
    this.kickLatch = false;
    this.powerLatch = false;
  };

  private any(codes: string[]): boolean {
    for (const c of codes) if (this.down.has(c)) return true;
    return false;
  }

  sample(): PlayerInput {
    if (!this.enabled) return { x: 0, y: 0, kick: false, power: false };
    const x = (this.any(RIGHT) ? 1 : 0) - (this.any(LEFT) ? 1 : 0);
    const y = (this.any(DOWN) ? 1 : 0) - (this.any(UP) ? 1 : 0);
    const kick = this.any(KICK) || this.kickLatch;
    const power = this.any(POWER) || this.rmbDown || this.powerLatch;
    this.kickLatch = false;
    this.powerLatch = false;
    return { x, y, kick, power };
  }
}
