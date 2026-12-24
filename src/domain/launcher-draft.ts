import type { Capabilities } from '../../modules/remilo-alarm/src/RemiloAlarm.types';

type Target = { available: () => boolean; open: () => void };
type Access = Pick<Capabilities, 'unlocked' | 'activeSessionId'>;

/** Only the focused dock can offer Add. Never replay a blocked shortcut after a workflow ends. */
export class LauncherDraft {
  private target?: Target;
  private opening?: Target;
  private wake?: () => void;
  private readonly sheets = new Set<symbol>();
  private revision = 0;

  attach(target: Target) {
    this.target = target;
    this.wake?.();
    return () => {
      if (this.target === target) this.target = undefined;
      if (this.opening === target) this.opening = undefined;
    };
  }

  get attached() {
    return !!this.target;
  }

  onAttach(wake: () => void) {
    this.wake = wake;
    return () => {
      if (this.wake === wake) this.wake = undefined;
    };
  }

  holdSheet = () => {
    const key = Symbol();
    this.sheets.add(key);
    this.invalidate();
    return () => {
      this.sheets.delete(key);
    };
  };

  invalidate() {
    this.revision++;
    this.opening = undefined;
  }

  async request(read: () => Promise<Access>, blocked: () => boolean) {
    const target = this.target;
    const revision = this.revision;
    const available = () =>
      target === this.target &&
      revision === this.revision &&
      !this.sheets.size &&
      !blocked() &&
      target?.available();
    if (!target || this.opening || !available()) return;
    this.opening = target;
    let opened = false;
    try {
      const access = await read().catch(() => undefined);
      if (!access?.unlocked || access.activeSessionId || !available()) return;
      target.open();
      // Keep rapid repeated taps out until the dock blurs.
      opened = true;
    } finally {
      if (!opened && revision === this.revision && this.opening === target)
        this.opening = undefined;
    }
  }
}

export const launcherDraft = new LauncherDraft();
