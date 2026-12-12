/** Scenario file format. Scenarios are plain JSON so instructors can write their own. */
import { z } from "zod";

const profile = z.object({
  duration: z.number().positive(),
  steps: z.array(z.object({ t: z.number().min(0), value: z.number() })).min(1),
});

export const criterion = z
  .object({
    metric: z.string(),
    max: z.number().optional(),
    min: z.number().optional(),
  })
  .refine((c) => c.max !== undefined || c.min !== undefined, "A criterion needs max or min");

const base = {
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string(),
  industry: z.string(),
  difficulty: z.enum(["intro", "intermediate", "advanced"]),
  estimatedMinutes: z.number().int().positive(),
  workOrder: z.string(),
  objectives: z.array(z.string()).min(1),
  hints: z.array(z.string()),
  criteria: z.array(criterion).min(1),
  /** Physical repairs the trainee can order. Each patches the plant/network by path. */
  repairs: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        description: z.string(),
        /** Downtime the repair costs, minutes. */
        downtimeMin: z.number().min(0),
        /** Whether the fault actually needs it (answer key; hidden from trainees). */
        needed: z.boolean(),
        patch: z.array(z.object({ path: z.string(), value: z.unknown() })).min(1),
      })
    )
    .default([]),
};

const range = z.tuple([z.number(), z.number()]);

export const servoScenario = z.object({
  ...base,
  module: z.literal("servo"),
  plant: z.object({
    inertia: z.number().positive(),
    viscous: z.number().min(0),
    coulomb: z.number().min(0),
    torqueLimit: z.number().positive(),
    sampleRate: z.number().positive(),
    encoderCounts: z.number().int().min(0),
    disturbance: z.object({
      constantLoad: z.number(),
      vibrationAmplitude: z.number().min(0),
      vibrationFreqHz: z.number().positive(),
    }),
  }),
  initial: z.object({ kp: z.number(), ki: z.number(), kd: z.number(), derivFilterHz: z.number().positive() }),
  limits: z.object({ kp: range, ki: range, kd: range }),
  profile,
  settlingBandDeg: z.number().positive(),
  solution: z.object({ settings: z.object({ kp: z.number(), ki: z.number(), kd: z.number() }), repairs: z.array(z.string()) }),
});

export const hydraulicScenario = z.object({
  ...base,
  module: z.literal("hydraulic"),
  plant: z.object({
    pump: z.object({
      maxFlowLpm: z.number().positive(),
      compensatorBandBar: z.number().positive(),
      filterFlowFactor: z.number().min(0).max(1),
      supplyVolumeL: z.number().positive(),
      externalLeakLpm100: z.number().min(0),
      reliefGradientLpmPerBar: z.number().positive(),
    }),
    valve: z.object({ ratedFlowLpm: z.number().positive(), ratedDropBar: z.number().positive(), bandwidthHz: z.number().positive() }),
    cylinder: z.object({
      areaCm2: z.number().positive(),
      strokeMm: z.number().positive(),
      volumeL: z.number().positive(),
      internalLeakLpm100: z.number().min(0),
    }),
    load: z.object({
      massKg: z.number().positive(),
      viscousNsPerM: z.number().min(0),
      coulombN: z.number().min(0),
      externalForceN: z.number(),
    }),
    bulkModulusBar: z.number().positive(),
    sampleRate: z.number().positive(),
  }),
  initial: z.object({
    compensatorBar: z.number(),
    reliefBar: z.number(),
    positionGain: z.number(),
    velocityGain: z.number(),
  }),
  limits: z.object({ compensatorBar: range, reliefBar: range, positionGain: range, velocityGain: range }),
  profile,
  settlingBandMm: z.number().positive(),
  /** Pressure rating of the weakest component, bar; shown on the gauge. */
  ratedPressureBar: z.number().positive(),
  solution: z.object({
    settings: z.object({ compensatorBar: z.number(), reliefBar: z.number(), positionGain: z.number(), velocityGain: z.number() }),
    repairs: z.array(z.string()),
  }),
});

const canMessage = z.object({
  pgn: z.number().int().min(0).max(0x3ffff),
  label: z.string(),
  periodMs: z.number().positive(),
  priority: z.number().int().min(0).max(7),
  dlc: z.number().int().min(0).max(8),
});

export const nodeSettings = z.object({
  sourceAddress: z.number().int().optional(),
  bitrate: z.number().int().optional(),
  internalTermination: z.boolean().optional(),
});
export type CanNodeSettings = z.infer<typeof nodeSettings>;

export const canScenario = z.object({
  ...base,
  module: z.literal("can"),
  network: z.object({
    bitrate: z.number().int().positive(),
    trunkLengthM: z.number().positive(),
    terminators: z.array(
      z.object({ id: z.string(), label: z.string(), positionM: z.number().min(0), ohms: z.number().positive(), fitted: z.boolean() })
    ),
    nodes: z
      .array(
        z.object({
          id: z.string(),
          label: z.string(),
          sourceAddress: z.number().int(),
          bitrate: z.number().int().positive(),
          internalTermination: z.boolean(),
          wiringSwapped: z.boolean(),
          positionM: z.number().min(0),
          stubM: z.number().min(0),
          name: z.number().int().min(0),
          messages: z.array(canMessage),
        })
      )
      .min(2),
  }),
  /** Which node settings the trainee may change from the service tool. */
  editable: z.object({ sourceAddress: z.boolean(), bitrate: z.boolean(), internalTermination: z.boolean() }),
  bitrateOptions: z.array(z.number().int().positive()),
  seed: z.number().int(),
  solution: z.object({ settings: z.record(z.string(), nodeSettings), repairs: z.array(z.string()) }),
  durationS: z.number().positive(),
});

export const scenarioSchema = z.discriminatedUnion("module", [servoScenario, hydraulicScenario, canScenario]);

export type Scenario = z.infer<typeof scenarioSchema>;
export type ServoScenario = z.infer<typeof servoScenario>;
export type HydraulicScenario = z.infer<typeof hydraulicScenario>;
export type CanScenario = z.infer<typeof canScenario>;
export type Criterion = z.infer<typeof criterion>;

export const courseSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  scenarios: z.array(z.string()).min(1),
});
export type Course = z.infer<typeof courseSchema>;

export function parseScenario(json: unknown): Scenario {
  return scenarioSchema.parse(json);
}
