import { courseSchema, parseScenario, type Course, type Scenario } from "../core";

const scenarioFiles = import.meta.glob("../../scenarios/*.json", { eager: true, import: "default" });
const courseFiles = import.meta.glob("../../courses/*.json", { eager: true, import: "default" });

export const SCENARIOS: Map<string, Scenario> = new Map(
  Object.values(scenarioFiles).map((json) => {
    const sc = parseScenario(json);
    return [sc.id, sc];
  })
);

export const COURSES: Course[] = Object.values(courseFiles).map((c) => courseSchema.parse(c));

export const MODULE_LABEL: Record<Scenario["module"], string> = {
  servo: "Servo tuning",
  hydraulic: "Hydraulic axis",
  can: "CAN / J1939",
};
