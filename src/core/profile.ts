/** Piecewise-constant setpoint profiles used for test runs. */

export interface ProfileStep {
  /** Time the step starts, s. */
  t: number;
  /** Setpoint value from that time, in the module's display unit (deg for servo, mm for hydraulics). */
  value: number;
}

export interface Profile {
  duration: number;
  steps: ProfileStep[];
}

export function profileValue(profile: Profile, t: number): number {
  let v = profile.steps[0]?.value ?? 0;
  for (const s of profile.steps) {
    if (t >= s.t) v = s.value;
    else break;
  }
  return v;
}
